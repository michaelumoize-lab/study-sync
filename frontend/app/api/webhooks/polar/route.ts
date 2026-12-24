import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  verifyPolarWebhookSignature,
  resolvePlanFromPolarEvent,
  type PolarWebhookEvent,
} from "@/lib/polar-webhook";

/**
 * v2-Ready Polar Monetization Webhook Endpoint.
 * Synchronizes Polar subscription lifecycle events to `users.plan` ("FREE" | "PRO"),
 * which automatically unlocks elevated limits through `EntitlementService`.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.POLAR_WEBHOOK_SECRET || "";
  if (!secret) {
    return NextResponse.json(
      { error: "Polar webhook is not configured in this environment." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  const signature =
    request.headers.get("webhook-signature") ||
    request.headers.get("x-polar-signature");

  if (!verifyPolarWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { error: "Invalid webhook signature." },
      { status: 401 }
    );
  }

  let event: PolarWebhookEvent;
  try {
    event = JSON.parse(rawBody) as PolarWebhookEvent;
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload." }, { status: 400 });
  }

  const targetPlan = resolvePlanFromPolarEvent(event);
  if (!targetPlan) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const userId =
    event.data?.metadata?.userId ||
    event.data?.metadata?.user_id ||
    event.data?.customer?.external_id;
  const email = event.data?.customer?.email || event.data?.customer_email;

  if (!userId && !email) {
    return NextResponse.json(
      { error: "No user identifier found in Polar event payload." },
      { status: 400 }
    );
  }

  const condition = userId ? eq(users.id, userId) : eq(users.email, email!);
  await db
    .update(users)
    .set({ plan: targetPlan, updatedAt: new Date() })
    .where(condition);

  return NextResponse.json({
    received: true,
    plan: targetPlan,
  });
}
