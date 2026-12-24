import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FRONTEND_ROOT = resolve(import.meta.dirname, "..");

const PROTECTED_SERVER_ACTIONS = [
  "actions/courses.ts",
  "actions/documents.ts",
  "actions/chat.ts",
  "actions/flashcards.ts",
  "actions/quizzes.ts",
];

const PROTECTED_API_ROUTES = [
  "app/api/courses/[id]/chat/route.ts",
  "app/api/documents/[id]/preview/route.ts",
  "app/api/documents/[id]/status/route.ts",
];

describe("Security & Tenant Isolation Contracts", () => {
  for (const relPath of PROTECTED_SERVER_ACTIONS) {
    it(`${relPath} enforces session authentication and userId scoping`, () => {
      const source = readFileSync(resolve(FRONTEND_ROOT, relPath), "utf8");
      assert.match(source, /"use server"/, `${relPath} must declare "use server"`);
      assert.match(
        source,
        /getServerSession\s*\(/,
        `${relPath} must call getServerSession()`
      );
      assert.match(
        source,
        /session\.user\.id/,
        `${relPath} must scope queries/mutations to session.user.id`
      );
    });
  }

  for (const relPath of PROTECTED_API_ROUTES) {
    it(`${relPath} enforces session authentication and returns 401/404 on unauthorized access`, () => {
      const source = readFileSync(resolve(FRONTEND_ROOT, relPath), "utf8");
      assert.match(
        source,
        /getServerSession\s*\(/,
        `${relPath} must verify session`
      );
      assert.match(
        source,
        /status:\s*401/,
        `${relPath} must return HTTP 401 for unauthenticated requests`
      );
      assert.match(
        source,
        /session\.user\.id/,
        `${relPath} must check resource ownership against session.user.id`
      );
    });
  }
});
