import { db } from "@/db";
import {
  users,
  courses,
  documents,
  flashcardDecks,
  quizzes,
  usageCounters,
} from "@/db/schema";
import { and, count, eq, gte } from "drizzle-orm";
import {
  PLAN_LIMITS,
  TEN_MINUTES_MS,
  ONE_DAY_MS,
  normalizePlan,
  evaluateCountLimit,
  evaluateCounterWindow,
  type UserPlan,
  type QuotaCheckResult,
} from "@/lib/quota-rules";

export interface EntitlementService {
  getUserPlan(userId: string): Promise<UserPlan>;
  canCreateCourse(userId: string): Promise<QuotaCheckResult>;
  canUploadDocument(userId: string, courseId: string): Promise<QuotaCheckResult>;
  canSendChatMessage(userId: string): Promise<QuotaCheckResult>;
  canGenerateFlashcards(userId: string): Promise<QuotaCheckResult>;
  canGenerateQuiz(userId: string): Promise<QuotaCheckResult>;
}

async function consumeUsageCounter(
  userId: string,
  counterType: "chat_10min" | "flashcard_day" | "quiz_day",
  limit: number,
  windowMs: number,
  deniedMessage: string
): Promise<QuotaCheckResult> {
  const existing = await db.query.usageCounters.findFirst({
    where: and(
      eq(usageCounters.userId, userId),
      eq(usageCounters.counterType, counterType)
    ),
  });

  const evaluation = evaluateCounterWindow({
    existingCount: existing?.count ?? 0,
    existingWindowResetAt: existing?.windowResetAt ?? null,
    limit,
    windowMs,
  });

  if (!evaluation.allowed) {
    return {
      allowed: false,
      reason: deniedMessage,
      remaining: 0,
      limit,
      retryAfterSeconds: evaluation.retryAfterSeconds,
    };
  }

  if (existing) {
    await db
      .update(usageCounters)
      .set({
        count: evaluation.nextCount,
        windowResetAt: evaluation.nextWindowResetAt,
      })
      .where(eq(usageCounters.id, existing.id));
  } else {
    await db.insert(usageCounters).values({
      userId,
      counterType,
      count: evaluation.nextCount,
      windowResetAt: evaluation.nextWindowResetAt,
    });
  }

  return {
    allowed: true,
    remaining: evaluation.remaining,
    limit,
  };
}

class DatabaseEntitlementService implements EntitlementService {
  async getUserPlan(userId: string): Promise<UserPlan> {
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { plan: true },
    });
    return normalizePlan(user?.plan);
  }

  async canCreateCourse(userId: string): Promise<QuotaCheckResult> {
    const plan = await this.getUserPlan(userId);
    const limit = PLAN_LIMITS[plan].maxCourses;

    const [{ value }] = await db
      .select({ value: count() })
      .from(courses)
      .where(eq(courses.userId, userId));

    return evaluateCountLimit(
      value ?? 0,
      limit,
      `You have reached the ${plan === "FREE" ? "Free Tier" : "Pro"} limit of ${limit} active courses. Delete an unused course to add another.`
    );
  }

  async canUploadDocument(
    userId: string,
    courseId: string
  ): Promise<QuotaCheckResult> {
    const plan = await this.getUserPlan(userId);
    const { maxDocumentsPerCourse, maxDocumentsTotal } = PLAN_LIMITS[plan];

    const [[courseCountRow], [totalCountRow]] = await Promise.all([
      db
        .select({ value: count() })
        .from(documents)
        .where(
          and(eq(documents.userId, userId), eq(documents.courseId, courseId))
        ),
      db
        .select({ value: count() })
        .from(documents)
        .where(eq(documents.userId, userId)),
    ]);

    const perCourseCheck = evaluateCountLimit(
      courseCountRow?.value ?? 0,
      maxDocumentsPerCourse,
      `This course has reached the limit of ${maxDocumentsPerCourse} documents. Delete an existing document to upload a new one.`
    );
    if (!perCourseCheck.allowed) return perCourseCheck;

    return evaluateCountLimit(
      totalCountRow?.value ?? 0,
      maxDocumentsTotal,
      `You have reached the account limit of ${maxDocumentsTotal} total documents. Remove older PDFs to upload more.`
    );
  }

  async canSendChatMessage(userId: string): Promise<QuotaCheckResult> {
    const plan = await this.getUserPlan(userId);
    const limit = PLAN_LIMITS[plan].maxChatMessagesPer10Min;

    return consumeUsageCounter(
      userId,
      "chat_10min",
      limit,
      TEN_MINUTES_MS,
      `Study pace limit reached (${limit} messages per 10 minutes). Please wait a few minutes before sending more questions.`
    );
  }

  async canGenerateFlashcards(userId: string): Promise<QuotaCheckResult> {
    const plan = await this.getUserPlan(userId);
    const limit = PLAN_LIMITS[plan].maxFlashcardDecksPerDay;

    // Cross-check actual decks created in last 24h for accuracy even if counter table was empty
    const since = new Date(Date.now() - ONE_DAY_MS);
    const [{ value }] = await db
      .select({ value: count() })
      .from(flashcardDecks)
      .where(
        and(
          eq(flashcardDecks.userId, userId),
          gte(flashcardDecks.createdAt, since)
        )
      );

    return evaluateCountLimit(
      value ?? 0,
      limit,
      `You've reached your daily flashcard generation limit (${limit}/day). Resets 24 hours after your earliest deck today.`
    );
  }

  async canGenerateQuiz(userId: string): Promise<QuotaCheckResult> {
    const plan = await this.getUserPlan(userId);
    const limit = PLAN_LIMITS[plan].maxQuizzesPerDay;

    const since = new Date(Date.now() - ONE_DAY_MS);
    const [{ value }] = await db
      .select({ value: count() })
      .from(quizzes)
      .where(and(eq(quizzes.userId, userId), gte(quizzes.createdAt, since)));

    return evaluateCountLimit(
      value ?? 0,
      limit,
      `You've reached your daily quiz generation limit (${limit}/day). Resets 24 hours after your earliest quiz today.`
    );
  }
}

export const entitlementService: EntitlementService =
  new DatabaseEntitlementService();
