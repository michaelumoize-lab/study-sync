"use server";

import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { courses, documents, quizzes, quizQuestions, quizAttempts } from "@/db/schema";
import { getServerSession } from "@/lib/get-session";
import { fetchBackend } from "@/lib/backend";
import { entitlementService } from "@/lib/entitlements";
import { trackServerEvent } from "@/lib/telemetry";
import type { ActionResult } from "@/types/action-result";
import type { QuizAttemptItem } from "@/types/quiz";

const generateQuizSchema = z.object({
  courseId: z.string().uuid("Invalid course ID"),
  courseSlug: z.string().min(1),
  questionCount: z.union([z.literal(5), z.literal(10), z.literal(15)]).default(5),
  documentId: z.string().uuid().nullable().optional(),
  topicFocus: z.string().max(200, "Topic focus must be 200 characters or fewer").optional(),
  title: z.string().max(120, "Quiz title must be 120 characters or fewer").optional(),
});

const submitAttemptSchema = z.object({
  quizId: z.string().uuid("Invalid quiz ID"),
  courseSlug: z.string().min(1),
  userAnswers: z.record(z.string(), z.number().int().min(0).max(3)),
});

export interface GenerateQuizResult {
  quizId: string;
  title: string;
  questionCount: number;
}

/**
 * Server Action: Generate a grounded 4-option MCQ quiz via FastAPI + Gemini.
 */
export async function generateQuizAction(
  input: z.input<typeof generateQuizSchema>
): Promise<ActionResult<GenerateQuizResult>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "You must be signed in to generate quizzes." };
  }

  const parsed = generateQuizSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || "Invalid quiz generation options.",
    };
  }

  const { courseId, courseSlug, questionCount, documentId, topicFocus, title } =
    parsed.data;

  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, courseId), eq(courses.userId, session.user.id)),
    columns: { id: true, title: true, slug: true },
  });

  if (!course) {
    return { success: false, error: "Course not found." };
  }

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
        error: "Upload and process at least one PDF document before generating quizzes.",
      };
    }
  }

  const quota = await entitlementService.canGenerateQuiz(session.user.id);
  if (!quota.allowed) {
    return {
      success: false,
      error: quota.reason || "Daily quiz generation limit reached.",
    };
  }

  try {
    const response = await fetchBackend(
      `/internal/courses/${courseId}/quizzes/generate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: session.user.id,
          question_count: questionCount,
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
        "Could not generate quiz right now. Please try again.";
      return { success: false, error: detail };
    }

    const data = (await response.json()) as GenerateQuizResult;

    revalidatePath(`/courses/${courseSlug}`);
    revalidatePath(`/dashboard`);

    return {
      success: true,
      data: {
        quizId: data.quizId,
        title: data.title,
        questionCount: data.questionCount,
      },
    };
  } catch (err) {
    console.error("[Quizzes] generateQuizAction error:", err);
    return {
      success: false,
      error: "Unable to reach the AI study service. Please try again in a moment.",
    };
  }
}

/**
 * Server Action: Submit a completed quiz attempt and compute authoritative score server-side.
 */
export async function submitQuizAttemptAction(input: {
  quizId: string;
  courseSlug: string;
  userAnswers: Record<string, number>;
}): Promise<ActionResult<QuizAttemptItem>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "Unauthorized" };
  }

  const parsed = submitAttemptSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Invalid quiz submission." };
  }

  const { quizId, courseSlug, userAnswers } = parsed.data;

  const quiz = await db.query.quizzes.findFirst({
    where: and(eq(quizzes.id, quizId), eq(quizzes.userId, session.user.id)),
    columns: { id: true },
  });

  if (!quiz) {
    return { success: false, error: "Quiz not found." };
  }

  const questions = await db.query.quizQuestions.findMany({
    where: eq(quizQuestions.quizId, quizId),
    columns: { id: true, correctOptionIndex: true },
  });

  if (questions.length === 0) {
    return { success: false, error: "This quiz has no questions." };
  }

  let correctCount = 0;
  for (const q of questions) {
    if (userAnswers[q.id] === q.correctOptionIndex) {
      correctCount++;
    }
  }
  const scorePercent = Math.round((correctCount / questions.length) * 100);

  const [inserted] = await db
    .insert(quizAttempts)
    .values({
      quizId,
      userId: session.user.id,
      scorePercent,
      userAnswers,
    })
    .returning();

  revalidatePath(`/courses/${courseSlug}`);
  revalidatePath(`/courses/${courseSlug}/quizzes/${quizId}`);
  void trackServerEvent(session.user.id, "quiz_completed", {
    quizId,
    scorePercent: inserted.scorePercent,
    questionCount: questions.length,
  });

  return {
    success: true,
    data: {
      id: inserted.id,
      quizId: inserted.quizId,
      scorePercent: inserted.scorePercent,
      userAnswers: inserted.userAnswers,
      completedAt: inserted.completedAt,
    },
  };
}

/**
 * Server Action: Delete a quiz along with its questions and attempt history.
 */
export async function deleteQuizAction(
  quizId: string,
  courseSlug: string
): Promise<ActionResult<void>> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { success: false, error: "Unauthorized" };
  }

  const quiz = await db.query.quizzes.findFirst({
    where: and(eq(quizzes.id, quizId), eq(quizzes.userId, session.user.id)),
    columns: { id: true },
  });

  if (!quiz) {
    return { success: false, error: "Quiz not found." };
  }

  await db.delete(quizzes).where(eq(quizzes.id, quizId));

  revalidatePath(`/courses/${courseSlug}`);
  revalidatePath(`/dashboard`);

  return { success: true, data: undefined };
}
