export type StudySyncAnalyticsEvent =
  | "course_created"
  | "document_uploaded"
  | "document_ready"
  | "document_failed"
  | "chat_message_sent"
  | "flashcard_deck_created"
  | "flashcard_reviewed"
  | "quiz_completed";

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const API_KEY_RE =
  /\b(?:AIza[0-9A-Za-z\-_]{20,}|sk_[a-zA-Z0-9_]{16,}|phc_[a-zA-Z0-9_]{16,}|polar_[a-zA-Z0-9_]{16,})\b/g;

const REDACTED_KEYS = new Set([
  "authorization",
  "cookie",
  "token",
  "password",
  "apikey",
  "api_key",
  "pdf_text",
  "excerpt",
  "rawtext",
  "content",
]);

/**
 * Scrubs emails, bearer tokens, and API keys from strings before telemetry/error dispatch.
 */
export function scrubSensitiveText(input: string): string {
  if (!input) return input;
  return input
    .replace(EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(BEARER_RE, "Bearer [REDACTED_TOKEN]")
    .replace(API_KEY_RE, "[REDACTED_KEY]");
}

/**
 * Recursively scrubs sensitive fields and strings from telemetry/error metadata.
 */
export function scrubTelemetryObject(
  data: Record<string, unknown>
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      cleaned[key] = "[REDACTED]";
    } else if (typeof value === "string") {
      cleaned[key] = scrubSensitiveText(value);
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      cleaned[key] = scrubTelemetryObject(value as Record<string, unknown>);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

/**
 * Dispatches a scrubbed product analytics event to PostHog when configured.
 * Gracefully no-ops in local/test environments without a PostHog key.
 */
export async function trackServerEvent(
  distinctId: string,
  event: StudySyncAnalyticsEvent,
  properties: Record<string, unknown> = {}
): Promise<void> {
  const apiKey =
    process.env.POSTHOG_API_KEY || process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!apiKey) return;

  const host = (
    process.env.POSTHOG_HOST ||
    process.env.NEXT_PUBLIC_POSTHOG_HOST ||
    "https://us.i.posthog.com"
  ).replace(/\/+$/, "");

  try {
    await fetch(`${host}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        event,
        distinct_id: distinctId,
        properties: scrubTelemetryObject({
          ...properties,
          $lib: "studysync-server",
        }),
      }),
    });
  } catch {
    // Telemetry must never break user-facing workflows
  }
}

/**
 * Logs a scrubbed server error with structured metadata (Sentry-ready).
 */
export function reportServerError(
  scope: string,
  error: unknown,
  context: Record<string, unknown> = {}
): void {
  const rawMessage =
    error instanceof Error ? error.message : String(error ?? "Unknown error");
  console.error(`[${scope}]`, scrubSensitiveText(rawMessage), scrubTelemetryObject(context));
}
