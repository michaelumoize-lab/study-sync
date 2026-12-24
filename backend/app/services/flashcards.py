import json
import time
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field
from google.genai import types
from app.config import get_settings
from app.services.db import get_db_connection
from app.services.embeddings import embed_single_text, get_genai_client
from app.services.retrieval import search_course_chunks
from app.services.retry import execute_with_retry

settings = get_settings()

MAX_CONTEXT_CHUNKS = 12


class GeneratedCardSchema(BaseModel):
    front: str = Field(
        description="Concise question, concept prompt, or term on the front of the flashcard."
    )
    back: str = Field(
        description="Clear, accurate, study-ready answer or definition grounded in the source excerpt. Supports Markdown and LaTeX math."
    )
    source_chunk_index: int = Field(
        description="1-based index of the source excerpt [1..N] that directly supports this flashcard."
    )


class GeneratedDeckSchema(BaseModel):
    deck_title: str = Field(
        description="Clear, descriptive 3 to 7 word title for this flashcard deck."
    )
    deck_description: str = Field(
        description="Brief 1-sentence summary of the concepts covered in this deck."
    )
    cards: List[GeneratedCardSchema] = Field(
        description="List of generated study flashcards."
    )


def fetch_representative_course_chunks(
    course_id: str,
    limit: int = MAX_CONTEXT_CHUNKS,
    document_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Fetches up to `limit` evenly distributed chunks from READY documents
    in the given course (or specific document) so flashcards span the breadth
    of the material rather than only the first few pages.
    """
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            if document_id:
                cur.execute(
                    """
                    SELECT
                        c.id AS chunk_id,
                        c.document_id,
                        c.chunk_index,
                        c.content,
                        c.page_start,
                        c.page_end,
                        d.title AS document_title
                    FROM document_chunks c
                    JOIN documents d ON c.document_id = d.id
                    WHERE c.course_id = %s
                      AND c.document_id = %s
                      AND d.status = 'READY'
                    ORDER BY c.page_start ASC, c.chunk_index ASC;
                    """,
                    (course_id, document_id),
                )
            else:
                cur.execute(
                    """
                    SELECT
                        c.id AS chunk_id,
                        c.document_id,
                        c.chunk_index,
                        c.content,
                        c.page_start,
                        c.page_end,
                        d.title AS document_title
                    FROM document_chunks c
                    JOIN documents d ON c.document_id = d.id
                    WHERE c.course_id = %s
                      AND d.status = 'READY'
                    ORDER BY d.created_at ASC, c.page_start ASC, c.chunk_index ASC;
                    """,
                    (course_id,),
                )
            rows = cur.fetchall()

    if not rows:
        return []

    total = len(rows)
    if total <= limit:
        selected = rows
    else:
        # Evenly stride across all chunks to maximize coverage
        step = (total - 1) / (limit - 1)
        indices = sorted({round(i * step) for i in range(limit)})
        selected = [rows[i] for i in indices]

    return [
        {
            "chunk_id": str(r["chunk_id"]),
            "document_id": str(r["document_id"]),
            "chunk_index": r["chunk_index"],
            "content": r["content"],
            "page_start": r["page_start"],
            "page_end": r["page_end"],
            "document_title": r["document_title"],
        }
        for r in selected
    ]


def _call_gemini_structured_flashcards(
    prompt: str,
    system_instruction: str,
) -> tuple[GeneratedDeckSchema, str]:
    """
    Calls Gemini with structured JSON schema output, with retry and fallback model support.
    """
    client = get_genai_client()
    models_to_try = [settings.GEMINI_MODEL, settings.GEMINI_FALLBACK_MODEL]
    last_error: Optional[Exception] = None

    for model_name in models_to_try:
        try:
            def _invoke() -> GeneratedDeckSchema:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        response_mime_type="application/json",
                        response_schema=GeneratedDeckSchema,
                        temperature=0.35,
                    ),
                )
                raw_text = (response.text or "").strip()
                if not raw_text:
                    raise ValueError("Empty response from Gemini model")

                parsed = GeneratedDeckSchema.model_validate_json(raw_text)
                if not parsed.cards:
                    raise ValueError("Gemini returned zero flashcards")
                return parsed

            parsed = execute_with_retry(_invoke, max_attempts=3)
            return parsed, model_name
        except Exception as err:
            last_error = err
            print(f"[Flashcards] Model {model_name} failed after retries: {err}")

    raise RuntimeError(f"Failed to generate flashcards: {last_error}")


def generate_flashcard_deck(
    course_id: str,
    user_id: str,
    card_count: int = 10,
    document_id: Optional[str] = None,
    topic_focus: Optional[str] = None,
    custom_title: Optional[str] = None,
    course_title: str = "your course",
) -> Dict[str, Any]:
    """
    Retrieves grounded course chunks, generates a structured flashcard deck via Gemini,
    maps backend-verified citations, and persists the deck and cards in PostgreSQL.
    """
    cleaned_focus = (topic_focus or "").strip()

    # Step 1: Retrieve context chunks (capped at MAX_CONTEXT_CHUNKS)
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

    # Step 2: Assemble numbered context blocks
    context_blocks = []
    for idx, c in enumerate(chunks, start=1):
        context_blocks.append(
            f"[CHUNK {idx} | Document: \"{c['document_title']}\" | Page: {c['page_start']}]\n{c['content']}"
        )
    context_string = "\n\n".join(context_blocks)

    focus_instruction = (
        f"\nPrioritize concepts closely related to this student focus topic: \"{cleaned_focus}\"."
        if cleaned_focus
        else ""
    )

    system_instruction = (
        f"You are StudySync's academic flashcard generator for the course '{course_title}'.\n"
        f"RULES:\n"
        f"1. Generate EXACTLY {card_count} high-yield active-recall flashcards derived STRICTLY from the provided course excerpts.\n"
        f"2. Each card front must be a focused question, term, or concept prompt (1-2 sentences max).\n"
        f"3. Each card back must be a crisp, accurate explanation or definition directly supported by the excerpts (2-4 sentences max; use LaTeX math like $O(n)$ when appropriate).\n"
        f"4. Avoid duplicate cards and cover distinct concepts across the excerpts.\n"
        f"5. Set source_chunk_index to the exact 1-based integer [1..{len(chunks)}] of the chunk that best supports each card.\n"
        f"6. Do NOT invent facts outside the supplied excerpts.{focus_instruction}"
    )

    user_prompt = (
        f"Create {card_count} grounded study flashcards from the following {len(chunks)} course excerpts:\n\n"
        f"{context_string}"
    )

    # Step 3: Generate structured JSON deck with Gemini
    generated, model_used = _call_gemini_structured_flashcards(
        prompt=user_prompt,
        system_instruction=system_instruction,
    )

    final_title = (custom_title or "").strip() or generated.deck_title.strip()
    if not final_title:
        final_title = f"{course_title} Study Deck"
    final_title = final_title[:120]

    final_description = (generated.deck_description or "").strip()[:300] or None

    # Step 4: Map backend-verified citations & persist transactionally
    cards_to_insert = []
    for card in generated.cards[:card_count]:
        front_text = card.front.strip()
        back_text = card.back.strip()
        if not front_text or not back_text:
            continue

        chunk_idx = card.source_chunk_index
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
        cards_to_insert.append((front_text, back_text, citation))

    if not cards_to_insert:
        raise RuntimeError("No valid flashcards were produced by the AI model.")

    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO flashcard_decks (
                    id, course_id, user_id, source_document_id, title, description, created_at, updated_at
                )
                VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, NOW(), NOW())
                RETURNING id;
                """,
                (
                    course_id,
                    user_id,
                    document_id,
                    final_title,
                    final_description,
                ),
            )
            deck_id = str(cur.fetchone()["id"])

            for front_text, back_text, citation in cards_to_insert:
                cur.execute(
                    """
                    INSERT INTO flashcards (
                        id, deck_id, front, back, citation, rating, created_at
                    )
                    VALUES (gen_random_uuid(), %s, %s, %s, %s, 'NEW', NOW());
                    """,
                    (
                        deck_id,
                        front_text,
                        back_text,
                        json.dumps(citation),
                    ),
                )
        conn.commit()

    return {
        "deckId": deck_id,
        "title": final_title,
        "description": final_description,
        "cardCount": len(cards_to_insert),
        "model": model_used,
    }
