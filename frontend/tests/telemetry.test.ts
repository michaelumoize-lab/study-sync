import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  scrubSensitiveText,
  scrubTelemetryObject,
} from "../lib/telemetry.ts";

describe("Frontend Telemetry PII Scrubbing", () => {
  it("redacts emails, bearer tokens, and API keys", () => {
    const raw =
      "Failed for student@university.edu with Bearer eyJhbGciOi.abc.def and key AIzaSyD1234567890123456789012345";
    const scrubbed = scrubSensitiveText(raw);
    assert.ok(!scrubbed.includes("student@university.edu"));
    assert.ok(!scrubbed.includes("eyJhbGciOi"));
    assert.ok(!scrubbed.includes("AIzaSyD"));
    assert.ok(scrubbed.includes("[REDACTED_EMAIL]"));
    assert.ok(scrubbed.includes("[REDACTED_TOKEN]"));
    assert.ok(scrubbed.includes("[REDACTED_KEY]"));
  });

  it("redacts sensitive object keys including PDF excerpts and content", () => {
    const cleaned = scrubTelemetryObject({
      courseId: "course-123",
      excerpt: "Confidential lecture slide paragraph",
      authorization: "Bearer secret-token",
      nested: {
        emailNote: "contact admin@studysync.app",
        pdf_text: "raw page bytes",
      },
    });

    assert.equal(cleaned.courseId, "course-123");
    assert.equal(cleaned.excerpt, "[REDACTED]");
    assert.equal(cleaned.authorization, "[REDACTED]");
    assert.deepEqual(cleaned.nested, {
      emailNote: "contact [REDACTED_EMAIL]",
      pdf_text: "[REDACTED]",
    });
  });
});
