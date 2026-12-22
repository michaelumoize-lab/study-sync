export type UserPlan = "FREE" | "PRO";

export interface PlanQuotaLimits {
  maxCourses: number;
  maxDocumentsPerCourse: number;
  maxDocumentsTotal: number;
  maxChatMessagesPer10Min: number;
  maxFlashcardDecksPerDay: number;
  maxQuizzesPerDay: number;
}

export const PLAN_LIMITS: Record<UserPlan, PlanQuotaLimits> = {
  FREE: {
    maxCourses: 5,
    maxDocumentsPerCourse: 10,
    maxDocumentsTotal: 25,
    maxChatMessagesPer10Min: 30,
    maxFlashcardDecksPerDay: 5,
    maxQuizzesPerDay: 5,
  },
  PRO: {
    maxCourses: 50,
    maxDocumentsPerCourse: 50,
    maxDocumentsTotal: 250,
    maxChatMessagesPer10Min: 150,
    maxFlashcardDecksPerDay: 50,
    maxQuizzesPerDay: 50,
  },
};

export const TEN_MINUTES_MS = 10 * 60 * 1000;
export const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: string;
  remaining: number;
  limit: number;
  retryAfterSeconds?: number;
}

export interface CounterWindowEvaluation {
  allowed: boolean;
  nextCount: number;
  nextWindowResetAt: Date;
  remaining: number;
  retryAfterSeconds?: number;
}

export function normalizePlan(rawPlan: string | null | undefined): UserPlan {
  return rawPlan?.toUpperCase() === "PRO" ? "PRO" : "FREE";
}

export function evaluateCountLimit(
  currentCount: number,
  limit: number,
  deniedMessage: string
): QuotaCheckResult {
  if (currentCount >= limit) {
    return {
      allowed: false,
      reason: deniedMessage,
      remaining: 0,
      limit,
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, limit - currentCount),
    limit,
  };
}

/**
 * Pure sliding/fixed window counter evaluator for `usage_counters`.
 * Resets count to 1 when `now >= existingWindowResetAt` or no counter exists.
 */
export function evaluateCounterWindow(params: {
  existingCount: number;
  existingWindowResetAt: Date | null;
  limit: number;
  windowMs: number;
  now?: Date;
}): CounterWindowEvaluation {
  const now = params.now ?? new Date();
  const isExpired =
    !params.existingWindowResetAt ||
    now.getTime() >= params.existingWindowResetAt.getTime();

  if (isExpired) {
    const nextReset = new Date(now.getTime() + params.windowMs);
    return {
      allowed: true,
      nextCount: 1,
      nextWindowResetAt: nextReset,
      remaining: Math.max(0, params.limit - 1),
    };
  }

  if (params.existingCount >= params.limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((params.existingWindowResetAt.getTime() - now.getTime()) / 1000)
    );
    return {
      allowed: false,
      nextCount: params.existingCount,
      nextWindowResetAt: params.existingWindowResetAt,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  const nextCount = params.existingCount + 1;
  return {
    allowed: true,
    nextCount,
    nextWindowResetAt: params.existingWindowResetAt,
    remaining: Math.max(0, params.limit - nextCount),
  };
}
