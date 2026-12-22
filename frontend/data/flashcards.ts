import { cache } from "react";
import { db } from "@/db";
import { flashcardDecks, flashcards, documents } from "@/db/schema";
import { eq, and, desc, gte, inArray } from "drizzle-orm";
import type { FlashcardCitation } from "@/db/schema/flashcards";
import type {
  FlashcardDeckDetail,
  FlashcardDeckSummary,
  FlashcardItem,
  FlashcardRating,
} from "@/types/flashcard";

/**
 * Fetch all flashcard decks for a given course, scoped to user, with rating breakdowns.
 */
export const getFlashcardDecksForCourse = cache(
  async (courseId: string, userId: string): Promise<FlashcardDeckSummary[]> => {
    const decks = await db.query.flashcardDecks.findMany({
      where: and(
        eq(flashcardDecks.courseId, courseId),
        eq(flashcardDecks.userId, userId)
      ),
      orderBy: [desc(flashcardDecks.updatedAt)],
      with: {
        sourceDocument: {
          columns: {
            id: true,
            title: true,
            status: true,
          },
        },
        cards: {
          columns: {
            id: true,
            rating: true,
            lastReviewedAt: true,
          },
        },
      },
    });

    return decks.map((deck) => {
      let hardCount = 0;
      let mediumCount = 0;
      let easyCount = 0;
      let newCount = 0;
      let lastReviewedAt: Date | null = null;

      for (const card of deck.cards) {
        if (card.rating === "HARD") hardCount++;
        else if (card.rating === "MEDIUM") mediumCount++;
        else if (card.rating === "EASY") easyCount++;
        else newCount++;

        if (
          card.lastReviewedAt &&
          (!lastReviewedAt || card.lastReviewedAt > lastReviewedAt)
        ) {
          lastReviewedAt = card.lastReviewedAt;
        }
      }

      return {
        id: deck.id,
        courseId: deck.courseId,
        title: deck.title,
        description: deck.description,
        sourceDocumentId: deck.sourceDocumentId,
        sourceDocumentTitle: deck.sourceDocument?.title ?? null,
        totalCards: deck.cards.length,
        masteredCards: easyCount,
        hardCount,
        mediumCount,
        easyCount,
        newCount,
        lastReviewedAt,
        createdAt: deck.createdAt,
        updatedAt: deck.updatedAt,
      };
    });
  }
);

/**
 * Fetch a single flashcard deck with all cards and resolved citation detachment state.
 */
export const getFlashcardDeckWithCards = cache(
  async (
    deckId: string,
    userId: string
  ): Promise<FlashcardDeckDetail | null> => {
    const deck = await db.query.flashcardDecks.findFirst({
      where: and(
        eq(flashcardDecks.id, deckId),
        eq(flashcardDecks.userId, userId)
      ),
      with: {
        sourceDocument: {
          columns: {
            id: true,
            title: true,
            status: true,
          },
        },
        cards: {
          orderBy: [flashcards.createdAt],
        },
      },
    });

    if (!deck) return null;

    // Resolve whether cited documents are still present and READY
    const citedDocIds = new Set<string>();
    for (const card of deck.cards) {
      if (card.citation?.documentId) {
        citedDocIds.add(card.citation.documentId);
      }
    }

    const activeDocs =
      citedDocIds.size > 0
        ? await db.query.documents.findMany({
            where: inArray(documents.id, Array.from(citedDocIds)),
            columns: { id: true, title: true, status: true },
          })
        : [];
    const activeDocMap = new Map(activeDocs.map((d) => [d.id, d]));

    let hardCount = 0;
    let mediumCount = 0;
    let easyCount = 0;
    let newCount = 0;
    let lastReviewedAt: Date | null = null;

    const enrichedCards: FlashcardItem[] = deck.cards.map((card) => {
      const rating = (card.rating as FlashcardRating) || "NEW";
      if (rating === "HARD") hardCount++;
      else if (rating === "MEDIUM") mediumCount++;
      else if (rating === "EASY") easyCount++;
      else newCount++;

      if (
        card.lastReviewedAt &&
        (!lastReviewedAt || card.lastReviewedAt > lastReviewedAt)
      ) {
        lastReviewedAt = card.lastReviewedAt;
      }

      let resolvedCitation: FlashcardCitation | null = null;
      if (card.citation) {
        const doc = card.citation.documentId
          ? activeDocMap.get(card.citation.documentId)
          : undefined;
        const isDetached = card.citation.documentId
          ? !doc || doc.status !== "READY"
          : Boolean(card.citation.isDetached);
        resolvedCitation = {
          ...card.citation,
          documentTitle: doc ? doc.title : card.citation.documentTitle,
          isDetached,
        };
      }

      return {
        id: card.id,
        deckId: card.deckId,
        front: card.front,
        back: card.back,
        citation: resolvedCitation,
        rating,
        lastReviewedAt: card.lastReviewedAt,
        createdAt: card.createdAt,
      };
    });

    return {
      id: deck.id,
      courseId: deck.courseId,
      title: deck.title,
      description: deck.description,
      sourceDocumentId: deck.sourceDocumentId,
      sourceDocumentTitle: deck.sourceDocument?.title ?? null,
      totalCards: enrichedCards.length,
      masteredCards: easyCount,
      hardCount,
      mediumCount,
      easyCount,
      newCount,
      lastReviewedAt,
      createdAt: deck.createdAt,
      updatedAt: deck.updatedAt,
      cards: enrichedCards,
    };
  }
);

/**
 * Count how many flashcard decks the user has generated in the last 24 hours.
 * Enforces the v1 quota of 5 decks / day.
 */
export async function countDailyFlashcardGenerations(
  userId: string
): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentDecks = await db.query.flashcardDecks.findMany({
    where: and(
      eq(flashcardDecks.userId, userId),
      gte(flashcardDecks.createdAt, since)
    ),
    columns: { id: true },
  });
  return recentDecks.length;
}
