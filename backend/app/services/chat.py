import json
import time
import asyncio
from typing import AsyncGenerator, List, Dict, Any, Optional, Tuple
from google import genai
from google.genai import types
from app.config import get_settings
from app.services.embeddings import embed_single_text, get_genai_client
from app.services.retrieval import search_course_chunks
from app.services.db import get_db_connection

settings = get_settings()

GROUNDED_SIMILARITY_THRESHOLD = 0.52


def _build_chat_config(
    system_instruction: str,
    *,
    use_low_thinking: bool = True,
) -> types.GenerateContentConfig:
    """Builds GenerateContentConfig with native system_instruction and low thinking latency."""
    kwargs: Dict[str, Any] = {
        "system_instruction": system_instruction,
    }
    if use_low_thinking:
        kwargs["thinking_config"] = types.ThinkingConfig(
            thinking_level=types.ThinkingLevel.LOW,
        )
    return types.GenerateContentConfig(**kwargs)


def save_assistant_message_and_count(
    thread_id: str,
    content: str,
    status: str = "complete",
    model: Optional[str] = None,
    citations: Optional[List[Dict[str, Any]]] = None,
) -> Tuple[str, int]:
    """Inserts the assistant message and returns (message_id, total_messages_in_thread) in one DB round-trip."""
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO chat_messages (id, thread_id, role, content, status, model, citations, created_at)
                VALUES (gen_random_uuid(), %s, 'assistant', %s, %s, %s, %s, NOW())
                RETURNING id;
                """,
                (
                    thread_id,
                    content,
                    status,
                    model,
                    json.dumps(citations) if citations else None,
                ),
            )
            msg_id = str(cur.fetchone()["id"])
            cur.execute(
                "UPDATE chat_threads SET updated_at = NOW() WHERE id = %s;",
                (thread_id,),
            )
            cur.execute(
                "SELECT COUNT(*) as cnt FROM chat_messages WHERE thread_id = %s;",
                (thread_id,),
            )
            msg_count = int(cur.fetchone()["cnt"])
        conn.commit()
    return msg_id, msg_count

def save_chat_message(
    thread_id: str,
    role: str,
    content: str,
    status: str = "complete",
    model: Optional[str] = None,
    citations: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """Inserts a chat message and returns its generated UUID."""
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO chat_messages (id, thread_id, role, content, status, model, citations, created_at)
                VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, NOW())
                RETURNING id;
                """,
                (
                    thread_id,
                    role,
                    content,
                    status,
                    model,
                    json.dumps(citations) if citations else None,
                ),
            )
            msg_id = str(cur.fetchone()["id"])
            # Update thread's updated_at
            cur.execute(
                "UPDATE chat_threads SET updated_at = NOW() WHERE id = %s;",
                (thread_id,),
            )
        conn.commit()
    return msg_id

def update_assistant_message(
    message_id: str,
    content: str,
    status: str = "complete",
    model: Optional[str] = None,
    citations: Optional[List[Dict[str, Any]]] = None,
) -> None:
    """Updates an existing assistant message when finished or cancelled."""
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE chat_messages
                SET content = %s,
                    status = %s,
                    model = %s,
                    citations = %s
                WHERE id = %s;
                """,
                (
                    content,
                    status,
                    model,
                    json.dumps(citations) if citations else None,
                    message_id,
                ),
            )
        conn.commit()

def count_messages_in_thread(thread_id: str) -> int:
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT COUNT(*) as cnt FROM chat_messages WHERE thread_id = %s;",
                (thread_id,),
            )
            return cur.fetchone()["cnt"]

def generate_thread_title_task(thread_id: str, user_prompt: str, assistant_response: str) -> None:
    """Fast background title summarization after turn 1."""
    try:
        client = get_genai_client()
        prompt = (
            f"Generate a clear, descriptive 3 to 5 word topic title (no quotes, no preamble) "
            f"for a study chat thread that begins with:\n"
            f"Student: {user_prompt[:200]}\n"
            f"Tutor: {assistant_response[:300]}"
        )
        resp = client.models.generate_content(
            model=settings.GEMINI_FALLBACK_MODEL,
            contents=prompt,
        )
        title = resp.text.strip().strip('"\'*#')
        if title:
            with get_db_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE chat_threads SET title = %s, updated_at = NOW() WHERE id = %s;",
                        (title[:80], thread_id),
                    )
                conn.commit()
            print(f"[Chat] Updated thread {thread_id} title to: '{title}'")
    except Exception as e:
        print(f"[Chat] Failed to auto-generate thread title for {thread_id}: {e}")

async def _open_chat_stream_with_fallback(
    client: genai.Client,
    contents: List[types.Content],
    system_instruction: str,
) -> Tuple[str, Any, Optional[Any]]:
    """
    Opens an async Gemini stream with low-thinking config and pulls the first chunk
    inside the fallback handler so lazy model errors cleanly fall back.
    Returns (chosen_model, async_stream_iter, first_chunk).
    """
    primary_model = settings.GEMINI_MODEL
    try:
        primary_stream = await client.aio.models.generate_content_stream(
            model=primary_model,
            contents=contents,
            config=_build_chat_config(system_instruction, use_low_thinking=True),
        )
        stream_iter = primary_stream.__aiter__()
        first_chunk = await anext(stream_iter, None)
        return primary_model, stream_iter, first_chunk
    except Exception as primary_err:
        print(
            f"[Chat] Primary model {primary_model} failed ({primary_err}). "
            f"Falling back to {settings.GEMINI_FALLBACK_MODEL}..."
        )
        fallback_model = settings.GEMINI_FALLBACK_MODEL
        fallback_stream = await client.aio.models.generate_content_stream(
            model=fallback_model,
            contents=contents,
            config=_build_chat_config(system_instruction, use_low_thinking=False),
        )
        stream_iter = fallback_stream.__aiter__()
        first_chunk = await anext(stream_iter, None)
        return fallback_model, stream_iter, first_chunk


async def stream_course_chat(
    course_id: str,
    thread_id: str,
    user_prompt: str,
    history: List[Dict[str, str]],
    document_id: Optional[str] = None,
    course_title: Optional[str] = "your course",
) -> AsyncGenerator[str, None]:
    """
    Orchestrates the full RAG chat pipeline:
    1. Emits status event
    2. Concurrently saves user prompt and embeds query
    3. Retrieves top chunks from pgvector
    4. Constructs sliding window prompt with native system_instruction & low thinking latency
    5. Streams Gemini response asynchronously with fallback
    6. Persists assistant response once on completion (or partial response on cancel)
    7. Schedules title generation on turn 1
    """
    t_start = time.perf_counter()
    client = get_genai_client()
    accumulated_text = ""
    citations_payload: List[Dict[str, Any]] = []
    chosen_model = settings.GEMINI_MODEL
    is_grounded = False

    try:
        # Step 1 & 2: Save user message and embed query concurrently
        yield f"event: status\ndata: {json.dumps({'stage': 'searching'})}\n\n"

        recent_user_context = ""
        for h in reversed(history[-2:]):
            if h.get("role") == "user":
                recent_user_context = h.get("content", "")[:120]
                break

        embed_input = (
            f"{recent_user_context} {user_prompt}".strip()
            if recent_user_context
            else user_prompt
        )

        _, query_vector = await asyncio.gather(
            asyncio.to_thread(
                save_chat_message,
                thread_id=thread_id,
                role="user",
                content=user_prompt,
            ),
            asyncio.to_thread(embed_single_text, client, embed_input),
        )
        t_embed = time.perf_counter()

        chunks = await asyncio.to_thread(
            search_course_chunks,
            course_id=course_id,
            query_embedding=query_vector,
            limit=6,
            document_id=document_id,
        )
        t_retrieve = time.perf_counter()

        max_similarity = max((c["similarity"] for c in chunks), default=0.0)
        is_grounded = max_similarity >= GROUNDED_SIMILARITY_THRESHOLD and len(chunks) > 0

        # Step 3: Build Citations Payload & Context Text
        context_blocks = []
        if is_grounded:
            for idx, c in enumerate(chunks, start=1):
                citation_obj = {
                    "index": idx,
                    "documentId": c["document_id"],
                    "documentTitle": c["document_title"],
                    "pageNumber": c["page_start"],
                    "excerpt": c["content"][:240],
                    "isDetached": False,
                }
                citations_payload.append(citation_obj)
                context_blocks.append(
                    f"[{idx}] Source: {c['document_title']} (Page/Slide {c['page_start']}):\n{c['content']}"
                )

        context_string = "\n\n".join(context_blocks)

        # Step 4: System Prompt Construction
        if is_grounded:
            system_instruction = (
                f"You are StudySync AI Tutor, a master academic companion for '{course_title}'.\n"
                f"Your mission is to provide rigorous, clear, and encouraging study explanations.\n"
                f"RULES:\n"
                f"1. Ground your answer primarily in the provided course excerpts.\n"
                f"2. When stating facts or definitions derived from the excerpts, cite them in brackets with their index number like [1], [2].\n"
                f"3. Use formatted Markdown: bold key terms, use code blocks with language tags for code, and standard LaTeX math (e.g. $O(n)$ or $$\\frac{{a}}{{b}}$$) for equations.\n"
                f"4. If the materials explain a concept, structure your explanation with bullet points and clear examples.\n\n"
                f"--- COURSE EXCERPTS ---\n{context_string}\n--- END EXCERPTS ---"
            )
        else:
            system_instruction = (
                f"You are StudySync AI Tutor for '{course_title}'.\n"
                f"IMPORTANT NOTICE:\n"
                f"The student's question is not directly covered in their uploaded lecture materials or syllabus documents.\n"
                f"RULES:\n"
                f"1. Open your response with a brief, polite disclaimer: '*(Note: This concept is not covered in your uploaded {course_title} materials, but academically speaking:)*'.\n"
                f"2. Provide a rigorous, helpful explanation based on universal academic and scientific principles.\n"
                f"3. Do NOT cite any document numbers [1], [2].\n"
                f"4. Use formatted Markdown with code blocks and LaTeX math where helpful."
            )

        # Step 5: Build Conversation Contents with Sliding Window
        contents: List[types.Content] = []
        window = history[-6:] if len(history) > 6 else history
        for item in window:
            role = "user" if item.get("role") == "user" else "model"
            text_val = item.get("content", "").strip()
            if text_val:
                contents.append(
                    types.Content(role=role, parts=[types.Part.from_text(text=text_val)])
                )

        # Current question
        contents.append(
            types.Content(role="user", parts=[types.Part.from_text(text=user_prompt)])
        )

        # Emit citations metadata immediately before Gemini TTFT
        if citations_payload:
            yield f"event: citations\ndata: {json.dumps({'citations': citations_payload})}\n\n"

        # Step 6: Stream asynchronously from Gemini with Fallback
        chosen_model, stream_iter, first_chunk = await _open_chat_stream_with_fallback(
            client=client,
            contents=contents,
            system_instruction=system_instruction,
        )
        t_first_token = time.perf_counter()

        if first_chunk is not None:
            first_text = getattr(first_chunk, "text", None) or ""
            if first_text:
                accumulated_text += first_text
                yield f"event: token\ndata: {json.dumps({'text': first_text})}\n\n"

        async for chunk in stream_iter:
            chunk_text = getattr(chunk, "text", None) or ""
            if chunk_text:
                accumulated_text += chunk_text
                yield f"event: token\ndata: {json.dumps({'text': chunk_text})}\n\n"

        # Step 7: Persist Assistant Message & Fetch Count in One Round-Trip
        assistant_msg_id, msg_count = await asyncio.to_thread(
            save_assistant_message_and_count,
            thread_id=thread_id,
            content=accumulated_text,
            status="complete",
            model=chosen_model,
            citations=citations_payload if is_grounded else None,
        )
        t_done = time.perf_counter()

        print(
            f"[Chat] Timing thread={thread_id} model={chosen_model} "
            f"embed_save_ms={int((t_embed - t_start) * 1000)} "
            f"retrieval_ms={int((t_retrieve - t_embed) * 1000)} "
            f"ttft_ms={int((t_first_token - t_start) * 1000)} "
            f"total_ms={int((t_done - t_start) * 1000)}"
        )

        yield f"event: done\ndata: {json.dumps({'messageId': assistant_msg_id, 'model': chosen_model})}\n\n"

        # Step 8: Check if Turn 1 and auto-name thread
        if msg_count <= 2:
            asyncio.create_task(
                asyncio.to_thread(
                    generate_thread_title_task,
                    thread_id,
                    user_prompt,
                    accumulated_text,
                )
            )

    except asyncio.CancelledError:
        print(
            f"[Chat] Client disconnected/cancelled. Saving partial response for thread {thread_id} ({len(accumulated_text)} chars)..."
        )
        if accumulated_text:
            try:
                save_chat_message(
                    thread_id=thread_id,
                    role="assistant",
                    content=accumulated_text,
                    status="stopped",
                    model=chosen_model,
                    citations=citations_payload if is_grounded else None,
                )
            except Exception as save_err:
                print(f"[Chat] Failed to persist stopped message: {save_err}")
        raise

    except Exception as err:
        print(f"[Chat] Stream error: {err}")
        try:
            save_chat_message(
                thread_id=thread_id,
                role="assistant",
                content=accumulated_text or f"An error occurred: {str(err)}",
                status="error",
                model=chosen_model,
            )
        except Exception as save_err:
            print(f"[Chat] Failed to persist error message: {save_err}")
        yield f"event: error\ndata: {json.dumps({'error': str(err)})}\n\n"
