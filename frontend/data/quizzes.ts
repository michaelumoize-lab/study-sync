import { cache } from "react";
import { db } from "@/db";
import { quizzes, quizAttempts, documents } from "@/db/schema";
import { eq, and, desc, gte, inArray } from "drizzle-orm";
import type { QuizCitation } from "@/db/schema/quizzes";
import type {
  QuizAttemptItem,
  QuizDetail,
  QuizQuestionItem,
  QuizSummary,
} from "@/types/quiz";

/**
 * Fetch all quizzes for a given course, scoped to user, with attempt summaries.
 */
export const getQuizzesForCourse = cache(
  async (courseId: string, userId: string): Promise<QuizSummary[]> => {
    const rows = await db.query.quizzes.findMany({
      where: and(eq(quizzes.courseId, courseId), eq(quizzes.userId, userId)),
      orderBy: [desc(quizzes.createdAt)],
      with: {
        sourceDocument: {
          columns: { id: true, title: true, status: true },
        },
        questions: {
          columns: { id: true },
        },
        attempts: {
          where: eq(quizAttempts.userId, userId),
          orderBy: [desc(quizAttempts.completedAt)],
          columns: {
            id: true,
            scorePercent: true,
            completedAt: true,
          },
        },
      },
    });

    return rows.map((q) => {
      const attemptCount = q.attempts.length;
      const bestScore =
        attemptCount > 0
          ? Math.max(...q.attempts.map((a) => a.scorePercent))
          : null;
      const latestScore = attemptCount > 0 ? q.attempts[0].scorePercent : null;
      const lastAttemptAt =
        attemptCount > 0 ? q.attempts[0].completedAt : null;
      const recentScores = q.attempts
        .slice(0, 5)
        .map((a) => a.scorePercent)
        .reverse();

      return {
        id: q.id,
        courseId: q.courseId,
        title: q.title,
        sourceDocumentId: q.sourceDocumentId,
        sourceDocumentTitle: q.sourceDocument?.title ?? null,
        questionCount: q.questions.length,
        attemptCount,
        bestScore,
        latestScore,
        recentScores,
        lastAttemptAt,
        createdAt: q.createdAt,
      };
    });
  }
);

/**
 * Fetch a single quiz with all questions, attempt history, and resolved citations.
 */
export const getQuizWithQuestionsAndAttempts = cache(
  async (quizId: string, userId: string): Promise<QuizDetail | null> => {
    const quiz = await db.query.quizzes.findFirst({
      where: and(eq(quizzes.id, quizId), eq(quizzes.userId, userId)),
      with: {
        sourceDocument: {
          columns: { id: true, title: true, status: true },
        },
        questions: true,
        attempts: {
          where: eq(quizAttempts.userId, userId),
          orderBy: [desc(quizAttempts.completedAt)],
        },
      },
    });

    if (!quiz) return null;

    const citedDocIds = new Set<string>();
    for (const q of quiz.questions) {
      if (q.citation?.documentId) {
        citedDocIds.add(q.citation.documentId);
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

    const enrichedQuestions: QuizQuestionItem[] = quiz.questions.map((q) => {
      let resolvedCitation: QuizCitation | null = null;
      if (q.citation) {
        const doc = q.citation.documentId
          ? activeDocMap.get(q.citation.documentId)
          : undefined;
        const isDetached = q.citation.documentId
          ? !doc || doc.status !== "READY"
          : Boolean(q.citation.isDetached);
        resolvedCitation = {
          ...q.citation,
          documentTitle: doc ? doc.title : q.citation.documentTitle,
          isDetached,
        };
      }

      return {
        id: q.id,
        quizId: q.quizId,
        question: q.question,
        options: Array.isArray(q.options) ? q.options : [],
        correctOptionIndex: q.correctOptionIndex,
        explanation: q.explanation,
        citation: resolvedCitation,
      };
    });

    const attempts: QuizAttemptItem[] = quiz.attempts.map((a) => ({
      id: a.id,
      quizId: a.quizId,
      scorePercent: a.scorePercent,
      userAnswers: a.userAnswers || {},
      completedAt: a.completedAt,
    }));

    const attemptCount = attempts.length;
    const bestScore =
      attemptCount > 0
        ? Math.max(...attempts.map((a) => a.scorePercent))
        : null;
    const latestScore = attemptCount > 0 ? attempts[0].scorePercent : null;
    const lastAttemptAt = attemptCount > 0 ? attempts[0].completedAt : null;
    const recentScores = attempts
      .slice(0, 5)
      .map((a) => a.scorePercent)
      .reverse();

    return {
      id: quiz.id,
      courseId: quiz.courseId,
      title: quiz.title,
      sourceDocumentId: quiz.sourceDocumentId,
      sourceDocumentTitle: quiz.sourceDocument?.title ?? null,
      questionCount: enrichedQuestions.length,
      attemptCount,
      bestScore,
      latestScore,
      recentScores,
      lastAttemptAt,
      createdAt: quiz.createdAt,
      questions: enrichedQuestions,
      attempts,
    };
  }
);

/**
 * Count how many quizzes the user has generated in the last 24 hours.
 */
export async function countDailyQuizGenerations(
  userId: string
): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentQuizzes = await db.query.quizzes.findMany({
    where: and(eq(quizzes.userId, userId), gte(quizzes.createdAt, since)),
    columns: { id: true },
  });
  return recentQuizzes.length;
}
