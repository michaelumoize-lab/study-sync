import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PLAN_LIMITS,
  TEN_MINUTES_MS,
  normalizePlan,
  evaluateCountLimit,
  evaluateCounterWindow,
} from "../lib/quota-rules.ts";

describe("Quota Rules & Entitlement Math", () => {
  it("normalizes unknown or null plans to FREE", () => {
    assert.equal(normalizePlan(undefined), "FREE");
    assert.equal(normalizePlan(null), "FREE");
    assert.equal(normalizePlan("free"), "FREE");
    assert.equal(normalizePlan("PRO"), "PRO");
    assert.equal(normalizePlan("pro"), "PRO");
  });

  it("enforces v1 FREE tier hard limits", () => {
    assert.equal(PLAN_LIMITS.FREE.maxCourses, 5);
    assert.equal(PLAN_LIMITS.FREE.maxDocumentsPerCourse, 10);
    assert.equal(PLAN_LIMITS.FREE.maxDocumentsTotal, 25);
    assert.equal(PLAN_LIMITS.FREE.maxChatMessagesPer10Min, 30);
    assert.equal(PLAN_LIMITS.FREE.maxFlashcardDecksPerDay, 5);
    assert.equal(PLAN_LIMITS.FREE.maxQuizzesPerDay, 5);
  });

  it("blocks when count reaches or exceeds limit", () => {
    const ok = evaluateCountLimit(4, 5, "Limit reached");
    assert.equal(ok.allowed, true);
    assert.equal(ok.remaining, 1);

    const blocked = evaluateCountLimit(5, 5, "Limit reached");
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.equal(blocked.reason, "Limit reached");
  });

  it("evaluates counter window creation, increment, block, and reset", () => {
    const start = new Date("2026-01-01T12:00:00Z");

    // 1. First message creates a fresh window
    const first = evaluateCounterWindow({
      existingCount: 0,
      existingWindowResetAt: null,
      limit: 30,
      windowMs: TEN_MINUTES_MS,
      now: start,
    });
    assert.equal(first.allowed, true);
    assert.equal(first.nextCount, 1);
    assert.equal(first.remaining, 29);

    // 2. 30th message allowed, 0 remaining
    const thirtieth = evaluateCounterWindow({
      existingCount: 29,
      existingWindowResetAt: first.nextWindowResetAt,
      limit: 30,
      windowMs: TEN_MINUTES_MS,
      now: new Date(start.getTime() + 60_000),
    });
    assert.equal(thirtieth.allowed, true);
    assert.equal(thirtieth.nextCount, 30);
    assert.equal(thirtieth.remaining, 0);

    // 3. 31st message inside window is blocked with retryAfterSeconds
    const blocked = evaluateCounterWindow({
      existingCount: 30,
      existingWindowResetAt: first.nextWindowResetAt,
      limit: 30,
      windowMs: TEN_MINUTES_MS,
      now: new Date(start.getTime() + 120_000),
    });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 480);

    // 4. After window expiry, counter resets cleanly
    const afterReset = evaluateCounterWindow({
      existingCount: 30,
      existingWindowResetAt: first.nextWindowResetAt,
      limit: 30,
      windowMs: TEN_MINUTES_MS,
      now: new Date(start.getTime() + TEN_MINUTES_MS + 1_000),
    });
    assert.equal(afterReset.allowed, true);
    assert.equal(afterReset.nextCount, 1);
    assert.equal(afterReset.remaining, 29);
  });
});
