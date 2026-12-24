"use server";

import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { courses, documents, flashcardDecks, flashcards } from "@/db/schema";
import { getServerSession } from "@/lib/get-session";
import { fetchBackend } from "@/lib/backend";
import { entitlementService } from "@/lib/entitlements";
import { trackServerEvent } from "@/lib/telemetry";
import { getFlashcardDeckWithCards } from "@/data/flashcards";
import type { ActionResult } from "@/types/action-result";
import type { FlashcardDeckDetail, FlashcardRating } from "@/types/flashcard";

const generateDeckSchema = z.object({
  courseId: z.string().uuid("Invalid course ID"),
  courseSlug: z.string().min(1),
  cardCount: z.union([z.literal(5), z.literal(10), z.literal(20)]).default(10),
  documentId: z.string().uuid().nullable().optional(),
  topicFocus: z.string().max(200, "Topic focus must be 200 characters or fewer").optional(),
  title: z.string().max(120, "Deck title must be 120 characters or fewer").optional(),
});

const rateCardSchema = z.object({
  cardId: z.string().uuid("Invalid card ID"),
  rating: z.enum(["NEW", "HARD", "MEDIUM", "EASY"]),
  courseSlug: z.string().min(1),
});

export interface GenerateDeckResult {
  deckId: string;
  title: string;
  description: string | null;
  cardCount: number;
}

/**
 * Server Action: Generate a grounded flashcard deck via FastAPI + Gemini.
 * Enforces ownership, READY document availability, and 5 decks/day quota.
 */
export async function generateFlashcardDeckAction(
  input: z.input<typeof generateDeckSchema>
): Promise<ActionResult<GenerateDeckResult>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "You must be signed in to generate flashcards." };
  }

  const parsed = generateDeckSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || "Invalid generation options.",
    };
  }

  const { courseId, courseSlug, cardCount, documentId, topicFocus, title } = parsed.data;

  // Verify course ownership
  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, courseId), eq(courses.userId, session.user.id)),
    columns: { id: true, title: true, slug: true },
  });

  if (!course) {
    return { success: false, error: "Course not found." };
  }

  // If scoped to a specific document, verify it belongs to this course and is READY
  if (documentId) {
    const doc = await db.query.documents.findFirst({
      where: and(
        eq(documents.id, documentId),
        eq(documents.courseId, courseId),
        eq(documents.userId, session.user.id)
      ),
      columns: { id: true, status: true },
    });

    if (!doc) {
      return { success: false, error: "Selected document was not found." };
    }
    if (doc.status !== "READY") {
      return {
        success: false,
        error: "The selected document is still processing. Please wait until it is Ready.",
      };
    }
  } else {
    // Ensure at least one READY document exists in the course
    const readyDoc = await db.query.documents.findFirst({
      where: and(
        eq(documents.courseId, courseId),
        eq(documents.userId, session.user.id),
        eq(documents.status, "READY")
      ),
      columns: { id: true },
    });

    if (!readyDoc) {
      return {
        success: false,
        error: "Upload and process at least one PDF document before generating flashcards.",
      };
    }
  }

  // Enforce centralized daily flashcard quota
  const quota = await entitlementService.canGenerateFlashcards(session.user.id);
  if (!quota.allowed) {
    return {
      success: false,
      error: quota.reason || "Daily flashcard generation limit reached.",
    };
  }

  try {
    const response = await fetchBackend(
      `/internal/courses/${courseId}/flashcards/generate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: session.user.id,
          card_count: cardCount,
          document_id: documentId ?? null,
          topic_focus: topicFocus?.trim() || null,
          title: title?.trim() || null,
          course_title: course.title,
        }),
      }
    );

    if (!response.ok) {
      const errBody = await response.json().catch(() => null);
      const detail =
        (errBody && typeof errBody.detail === "string" && errBody.detail) ||
        "Could not generate flashcards right now. Please try again.";
      return { success: false, error: detail };
    }

    const data = (await response.json()) as GenerateDeckResult;

    revalidatePath(`/courses/${courseSlug}`);
    revalidatePath(`/dashboard`);
    void trackServerEvent(session.user.id, "flashcard_deck_created", {
      courseId,
      deckId: data.deckId,
      cardCount: data.cardCount,
    });

    return {
      success: true,
      data: {
        deckId: data.deckId,
        title: data.title,
        description: data.description ?? null,
        cardCount: data.cardCount,
      },
    };
  } catch (err) {
    console.error("[Flashcards] generateFlashcardDeckAction error:", err);
    return {
      success: false,
      error: "Unable to reach the AI study service. Please try again in a moment.",
    };
  }
}

/**
 * Server Action: Rate a flashcard during review (HARD | MEDIUM | EASY | NEW).
 */
export async function rateFlashcardAction(input: {
  cardId: string;
  rating: FlashcardRating;
  courseSlug: string;
}): Promise<ActionResult<{ cardId: string; rating: FlashcardRating }>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "Unauthorized" };
  }

  const parsed = rateCardSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid rating input." };
  }

  const { cardId, rating, courseSlug } = parsed.data;

  // Verify card belongs to a deck owned by the current user
  const card = await db.query.flashcards.findFirst({
    where: eq(flashcards.id, cardId),
    with: {
      deck: {
        columns: { id: true, userId: true },
      },
    },
  });

  if (!card || card.deck.userId !== session.user.id) {
    return { success: false, error: "Flashcard not found." };
  }

  const now = new Date();
  await db
    .update(flashcards)
    .set({
      rating,
      lastReviewedAt: rating === "NEW" ? null : now,
    })
    .where(eq(flashcards.id, cardId));

  await db
    .update(flashcardDecks)
    .set({ updatedAt: now })
    .where(eq(flashcardDecks.id, card.deck.id));

  revalidatePath(`/courses/${courseSlug}`);
  revalidatePath(`/courses/${courseSlug}/flashcards/${card.deck.id}`);
  void trackServerEvent(session.user.id, "flashcard_reviewed", {
    deckId: card.deck.id,
    rating,
  });

  return { success: true, data: { cardId, rating } };
}

/**
 * Server Action: Reset all cards in a deck back to NEW status.
 */
export async function resetDeckProgressAction(
  deckId: string,
  courseSlug: string
): Promise<ActionResult<void>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "Unauthorized" };
  }

  const deck = await db.query.flashcardDecks.findFirst({
    where: and(
      eq(flashcardDecks.id, deckId),
      eq(flashcardDecks.userId, session.user.id)
    ),
    columns: { id: true },
  });

  if (!deck) {
    return { success: false, error: "Deck not found." };
  }

  await db
    .update(flashcards)
    .set({ rating: "NEW", lastReviewedAt: null })
    .where(eq(flashcards.deckId, deckId));

  await db
    .update(flashcardDecks)
    .set({ updatedAt: new Date() })
    .where(eq(flashcardDecks.id, deckId));

  revalidatePath(`/courses/${courseSlug}`);
  revalidatePath(`/courses/${courseSlug}/flashcards/${deckId}`);

  return { success: true, data: undefined };
}

/**
 * Server Action: Delete a flashcard deck and its cards.
 */
export async function deleteFlashcardDeckAction(
  deckId: string,
  courseSlug: string
): Promise<ActionResult<void>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "Unauthorized" };
  }

  const deck = await db.query.flashcardDecks.findFirst({
    where: and(
      eq(flashcardDecks.id, deckId),
      eq(flashcardDecks.userId, session.user.id)
    ),
    columns: { id: true },
  });

  if (!deck) {
    return { success: false, error: "Deck not found." };
  }

  await db.delete(flashcardDecks).where(eq(flashcardDecks.id, deckId));

  revalidatePath(`/courses/${courseSlug}`);
  revalidatePath(`/dashboard`);

  return { success: true, data: undefined };
}

/**
 * Server Action: Fetch a single deck with its cards.
 */
export async function getFlashcardDeckAction(
  deckId: string
): Promise<ActionResult<FlashcardDeckDetail>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "Unauthorized" };
  }

  const deck = await getFlashcardDeckWithCards(deckId, session.user.id);
  if (!deck) {
    return { success: false, error: "Deck not found." };
  }

  return { success: true, data: deck };
}
