import { createHmac, timingSafeEqual } from "node:crypto";
import type { UserPlan } from "./quota-rules.ts";

export interface PolarWebhookEvent {
  type?: string;
  data?: {
    status?: string;
    customer_email?: string;
    customer?: {
      email?: string;
      external_id?: string;
    };
    metadata?: {
      userId?: string;
      user_id?: string;
    };
  };
}

/**
 * Verifies an HMAC-SHA256 webhook signature in constant time.
 */
export function verifyPolarWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;

  const providedHex = signatureHeader.replace(/^sha256=/i, "").trim();
  const expectedHex = createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const providedBuf = Buffer.from(providedHex, "utf8");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Maps a Polar subscription lifecycle event to a StudySync plan tier.
 * Returns null if the event does not alter subscription entitlements.
 */
export function resolvePlanFromPolarEvent(
  event: PolarWebhookEvent
): UserPlan | null {
  const type = (event.type || "").toLowerCase();
  const status = (event.data?.status || "").toLowerCase();

  if (
    type === "subscription.active" ||
    (type === "subscription.updated" && status === "active")
  ) {
    return "PRO";
  }

  if (
    type === "subscription.revoked" ||
    type === "subscription.canceled" ||
    (type === "subscription.updated" &&
      (status === "canceled" || status === "revoked" || status === "unpaid"))
  ) {
    return "FREE";
  }

  return null;
}
