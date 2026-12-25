import asyncio
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from google.genai import types

from app.services.chat import _build_chat_config, _open_chat_stream_with_fallback


class _AsyncChunkStream:
    def __init__(self, chunks, error_on_first=None):
        self._chunks = list(chunks)
        self._error_on_first = error_on_first
        self._index = 0

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self._error_on_first is not None and self._index == 0:
            raise self._error_on_first
        if self._index >= len(self._chunks):
            raise StopAsyncIteration
        item = self._chunks[self._index]
        self._index += 1
        return item


class ChatLatencyOptimizationTests(unittest.TestCase):
    def test_build_chat_config_uses_native_system_instruction_and_low_thinking(self):
        cfg = _build_chat_config("Be a tutor.", use_low_thinking=True)
        self.assertEqual(cfg.system_instruction, "Be a tutor.")
        self.assertIsNotNone(cfg.thinking_config)
        self.assertEqual(cfg.thinking_config.thinking_level, types.ThinkingLevel.LOW)

    def test_build_chat_config_omits_thinking_for_fallback(self):
        cfg = _build_chat_config("Be a tutor.", use_low_thinking=False)
        self.assertEqual(cfg.system_instruction, "Be a tutor.")
        self.assertIsNone(cfg.thinking_config)

    def test_open_chat_stream_falls_back_when_first_chunk_raises(self):
        primary_stream = _AsyncChunkStream([], error_on_first=RuntimeError("model unavailable"))
        fallback_stream = _AsyncChunkStream([SimpleNamespace(text="Hello from fallback")])

        mock_generate = AsyncMock(side_effect=[primary_stream, fallback_stream])
        fake_client = SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content_stream=mock_generate)
            )
        )

        model, _, first_chunk = asyncio.run(
            _open_chat_stream_with_fallback(
                client=fake_client,
                contents=[],
                system_instruction="Tutor prompt",
            )
        )
        self.assertEqual(mock_generate.await_count, 2)
        self.assertEqual(first_chunk.text, "Hello from fallback")
        self.assertTrue(model)

    def test_extractor_and_storage_do_not_eagerly_import_heavy_libs(self):
        # Verify importing chat service does not require boto3 or pdfplumber at import time
        import app.services.extractor as extractor
        import app.services.storage as storage

        self.assertTrue(callable(extractor.extract_pdf_pages))
        self.assertTrue(callable(storage.get_s3_client))
        self.assertNotIn("pdfplumber", extractor.__dict__)
        self.assertNotIn("boto3", storage.__dict__)


if __name__ == "__main__":
    unittest.main()
