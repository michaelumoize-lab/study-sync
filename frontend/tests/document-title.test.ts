import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanDocumentTitle } from "../lib/document-title.ts";

describe("cleanDocumentTitle", () => {
  it("strips .pdf extension and trims whitespace", () => {
    assert.equal(cleanDocumentTitle("  Lecture 01.pdf  "), "Lecture 01");
    assert.equal(cleanDocumentTitle("Syllabus.PDF"), "Syllabus");
  });

  it("strips trailing hex hash suffixes", () => {
    assert.equal(cleanDocumentTitle("Lecture_01_a3f9c2b1.pdf"), "Lecture_01");
    assert.equal(
      cleanDocumentTitle("Algorithms-Notes-9f8e7d6c5b4a.pdf"),
      "Algorithms-Notes"
    );
    assert.equal(
      cleanDocumentTitle("chapter-3-d41d8cd98f00b204e9800998ecf8427e.pdf"),
      "chapter-3"
    );
  });

  it("strips trailing UUID and random storage suffixes", () => {
    assert.equal(
      cleanDocumentTitle(
        "syllabus-550e8400-e29b-41d4-a716-446655440000.pdf"
      ),
      "syllabus"
    );
    assert.equal(
      cleanDocumentTitle("Calculus-Midterm-8fK2mN9pQ1.pdf"),
      "Calculus-Midterm"
    );
  });

  it("preserves years, chapter numbers, course codes, and regular words", () => {
    assert.equal(cleanDocumentTitle("Syllabus-2026.pdf"), "Syllabus-2026");
    assert.equal(cleanDocumentTitle("Chapter-04.pdf"), "Chapter-04");
    assert.equal(cleanDocumentTitle("Intro-CS101.pdf"), "Intro-CS101");
    assert.equal(cleanDocumentTitle("Lecture-Notes.pdf"), "Lecture-Notes");
    assert.equal(cleanDocumentTitle("Design-Facade.pdf"), "Design-Facade");
  });

  it("falls back safely on empty or hash-only names", () => {
    assert.equal(cleanDocumentTitle("   .pdf "), "document");
    assert.equal(cleanDocumentTitle("a3f9c2b1.pdf"), "a3f9c2b1");
  });
});
