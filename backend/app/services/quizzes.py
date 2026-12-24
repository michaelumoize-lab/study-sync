import json
import time
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field
from google.genai import types
from app.config import get_settings
from app.services.db import get_db_connection
from app.services.embeddings import embed_single_text, get_genai_client
from app.services.retrieval import search_course_chunks
from app.services.flashcards import fetch_representative_course_chunks, MAX_CONTEXT_CHUNKS
from app.services.retry import execute_with_retry

settings = get_settings()


class GeneratedQuizQuestionSchema(BaseModel):
    question: str = Field(
        description="Clear, unambiguous multiple-choice question testing comprehension or application."
    )
    options: List[str] = Field(
        min_length=4,
        max_length=4,
        description="Exactly 4 distinct answer choices (no A/B/C/D prefixes).",
    )
    correct_option_index: int = Field(
        ge=0,
        le=3,
        description="Zero-based index (0, 1, 2, or 3) of the single correct option.",
    )
    explanation: str = Field(
        description="Clear, grounded rationale explaining why the correct option is right and key misconceptions."
    )
    source_chunk_index: int = Field(
        description="1-based index of the source excerpt [1..N] that directly supports this question."
    )


class GeneratedQuizSchema(BaseModel):
    quiz_title: str = Field(
        description="Clear, descriptive 3 to 7 word title for this practice quiz."
    )
    questions: List[GeneratedQuizQuestionSchema] = Field(
        description="List of 4-option multiple-choice questions."
    )


def _call_gemini_structured_quiz(
    prompt: str,
    system_instruction: str,
) -> tuple[GeneratedQuizSchema, str]:
    """Calls Gemini with structured JSON schema output, with retry and fallback model."""
    client = get_genai_client()
    models_to_try = [settings.GEMINI_MODEL, settings.GEMINI_FALLBACK_MODEL]
    last_error: Optional[Exception] = None

    for model_name in models_to_try:
        try:
            def _invoke() -> GeneratedQuizSchema:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        response_mime_type="application/json",
                        response_schema=GeneratedQuizSchema,
                        temperature=0.35,
                    ),
                )
                raw_text = (response.text or "").strip()
                if not raw_text:
                    raise ValueError("Empty response from Gemini model")

                parsed = GeneratedQuizSchema.model_validate_json(raw_text)
                if not parsed.questions:
                    raise ValueError("Gemini returned zero quiz questions")
                return parsed

            parsed = execute_with_retry(_invoke, max_attempts=3)
            return parsed, model_name
        except Exception as err:
            last_error = err
            print(f"[Quizzes] Model {model_name} failed after retries: {err}")

    raise RuntimeError(f"Failed to generate quiz: {last_error}")


def generate_practice_quiz(
    course_id: str,
    user_id: str,
    question_count: int = 5,
    document_id: Optional[str] = None,
    topic_focus: Optional[str] = None,
    custom_title: Optional[str] = None,
    course_title: str = "your course",
) -> Dict[str, Any]:
    """
    Retrieves grounded course chunks, generates a 4-option MCQ practice quiz via Gemini,
    maps backend-verified citations, and persists quizzes + quiz_questions transactionally.
    """
    cleaned_focus = (topic_focus or "").strip()

    if cleaned_focus:
        client = get_genai_client()
        query_vector = embed_single_text(client, cleaned_focus)
        chunks = search_course_chunks(
            course_id=course_id,
            query_embedding=query_vector,
            limit=MAX_CONTEXT_CHUNKS,
            document_id=document_id,
        )
    else:
        chunks = fetch_representative_course_chunks(
            course_id=course_id,
            limit=MAX_CONTEXT_CHUNKS,
            document_id=document_id,
        )

    if not chunks:
        raise ValueError(
            "No processed course materials found. Upload and wait for at least one PDF to finish processing."
        )

    context_blocks = []
    for idx, c in enumerate(chunks, start=1):
        context_blocks.append(
            f"[CHUNK {idx} | Document: \"{c['document_title']}\" | Page: {c['page_start']}]\n{c['content']}"
        )
    context_string = "\n\n".join(context_blocks)

    focus_instruction = (
        f"\nPrioritize questions closely related to this student focus topic: \"{cleaned_focus}\"."
        if cleaned_focus
        else ""
    )

    system_instruction = (
        f"You are StudySync's university exam quiz generator for the course '{course_title}'.\n"
        f"RULES:\n"
        f"1. Generate EXACTLY {question_count} rigorous 4-option multiple-choice questions derived STRICTLY from the provided course excerpts.\n"
        f"2. Each question must have exactly 4 plausible, distinct options (do NOT prefix options with 'A.', 'B.', etc.).\n"
        f"3. Set correct_option_index to the exact 0-based index (0, 1, 2, or 3) of the single correct option.\n"
        f"4. Write a concise, helpful explanation citing why the correct answer is right.\n"
        f"5. Set source_chunk_index to the exact 1-based integer [1..{len(chunks)}] of the chunk supporting each question.\n"
        f"6. Do NOT invent facts outside the supplied excerpts.{focus_instruction}"
    )

    user_prompt = (
        f"Create {question_count} grounded 4-option multiple-choice questions from the following {len(chunks)} course excerpts:\n\n"
        f"{context_string}"
    )

    generated, model_used = _call_gemini_structured_quiz(
        prompt=user_prompt,
        system_instruction=system_instruction,
    )

    final_title = (custom_title or "").strip() or generated.quiz_title.strip()
    if not final_title:
        final_title = f"{course_title} Practice Quiz"
    final_title = final_title[:120]

    questions_to_insert = []
    for q in generated.questions[:question_count]:
        q_text = q.question.strip()
        cleaned_options = [opt.strip() for opt in q.options if opt.strip()]
        if not q_text or len(cleaned_options) != 4:
            continue
        if q.correct_option_index < 0 or q.correct_option_index > 3:
            continue

        chunk_idx = q.source_chunk_index
        if chunk_idx < 1 or chunk_idx > len(chunks):
            chunk_idx = 1
        source_chunk = chunks[chunk_idx - 1]

        citation = {
            "documentId": source_chunk["document_id"],
            "documentTitle": source_chunk["document_title"],
            "pageNumber": source_chunk["page_start"],
            "excerpt": source_chunk["content"][:240],
            "isDetached": False,
        }
        questions_to_insert.append(
            (
                q_text,
                cleaned_options,
                q.correct_option_index,
                q.explanation.strip() or "Derived from your course materials.",
                citation,
            )
        )

    if not questions_to_insert:
        raise RuntimeError("No valid quiz questions were produced by the AI model.")

    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO quizzes (
                    id, course_id, user_id, source_document_id, title, created_at
                )
                VALUES (gen_random_uuid(), %s, %s, %s, %s, NOW())
                RETURNING id;
                """,
                (
                    course_id,
                    user_id,
                    document_id,
                    final_title,
                ),
            )
            quiz_id = str(cur.fetchone()["id"])

            for q_text, opts, correct_idx, explanation, citation in questions_to_insert:
                cur.execute(
                    """
                    INSERT INTO quiz_questions (
                        id, quiz_id, question, options, correct_option_index, explanation, citation
                    )
                    VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s);
                    """,
                    (
                        quiz_id,
                        q_text,
                        json.dumps(opts),
                        correct_idx,
                        explanation,
                        json.dumps(citation),
                    ),
                )
        conn.commit()

    return {
        "quizId": quiz_id,
        "title": final_title,
        "questionCount": len(questions_to_insert),
        "model": model_used,
    }
