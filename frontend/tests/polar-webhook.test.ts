import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  verifyPolarWebhookSignature,
  resolvePlanFromPolarEvent,
} from "../lib/polar-webhook.ts";

describe("Phase 17 Polar Webhook Verification & Plan Resolution", () => {
  const secret = "polar_whsec_test_secret_123";

  it("verifies valid HMAC-SHA256 signatures and rejects tampered payloads", () => {
    const payload = JSON.stringify({
      type: "subscription.active",
      data: { metadata: { userId: "user-1" } },
    });
    const validSig = createHmac("sha256", secret).update(payload).digest("hex");

    assert.equal(verifyPolarWebhookSignature(payload, validSig, secret), true);
    assert.equal(
      verifyPolarWebhookSignature(payload, `sha256=${validSig}`, secret),
      true
    );
    assert.equal(
      verifyPolarWebhookSignature(payload + " ", validSig, secret),
      false
    );
    assert.equal(verifyPolarWebhookSignature(payload, "invalid", secret), false);
    assert.equal(verifyPolarWebhookSignature(payload, null, secret), false);
  });

  it("maps subscription lifecycle events to PRO and FREE tiers", () => {
    assert.equal(
      resolvePlanFromPolarEvent({ type: "subscription.active" }),
      "PRO"
    );
    assert.equal(
      resolvePlanFromPolarEvent({
        type: "subscription.updated",
        data: { status: "active" },
      }),
      "PRO"
    );
    assert.equal(
      resolvePlanFromPolarEvent({ type: "subscription.revoked" }),
      "FREE"
    );
    assert.equal(
      resolvePlanFromPolarEvent({ type: "subscription.canceled" }),
      "FREE"
    );
    assert.equal(
      resolvePlanFromPolarEvent({ type: "order.created" }),
      null
    );
  });
});
