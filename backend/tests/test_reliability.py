import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app.main import app
from app.config import get_settings
from app.services.retry import compute_backoff_delay, execute_with_retry
from app.services.ingestion import recover_stale_documents, STALE_RETRY_MARKER


class ReliabilityTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.secret = get_settings().INTERNAL_API_SECRET

    def test_exponential_backoff_with_jitter(self):
        d0 = compute_backoff_delay(0, base_delay=1.0, max_delay=10.0, jitter_ratio=0.5, rng=lambda: 0.5)
        d1 = compute_backoff_delay(1, base_delay=1.0, max_delay=10.0, jitter_ratio=0.5, rng=lambda: 0.5)
        d2 = compute_backoff_delay(2, base_delay=1.0, max_delay=10.0, jitter_ratio=0.5, rng=lambda: 0.5)
        self.assertGreater(d1, d0)
        self.assertGreater(d2, d1)
        self.assertLessEqual(d2, 10.0)

    def test_execute_with_retry_succeeds_on_third_attempt(self):
        calls = {"n": 0}
        sleeps = []

        def flaky():
            calls["n"] += 1
            if calls["n"] < 3:
                raise RuntimeError("429 Rate limit")
            return "ok"

        result = execute_with_retry(flaky, max_attempts=3, sleep_fn=sleeps.append)
        self.assertEqual(result, "ok")
        self.assertEqual(calls["n"], 3)
        self.assertEqual(len(sleeps), 2)

    def test_execute_with_retry_raises_after_exhaustion(self):
        sleeps = []

        def always_fail():
            raise ValueError("503 Service unavailable")

        with self.assertRaises(ValueError):
            execute_with_retry(always_fail, max_attempts=3, sleep_fn=sleeps.append)
        self.assertEqual(len(sleeps), 2)

    @patch("app.services.ingestion.mark_document_failed")
    @patch("app.services.ingestion.mark_document_stale_retry")
    @patch("app.services.ingestion.find_stale_processing_documents")
    def test_recover_stale_documents_retries_once_then_fails(
        self, mock_find, mock_mark_retry, mock_mark_failed
    ):
        mock_find.return_value = [
            {"id": "doc-first-timeout", "error_message": None},
            {"id": "doc-second-timeout", "error_message": STALE_RETRY_MARKER},
        ]
        scheduled = []
        result = recover_stale_documents(threshold_seconds=90, scheduler=scheduled.append)

        self.assertEqual(result["retried"], ["doc-first-timeout"])
        self.assertEqual(result["failed"], ["doc-second-timeout"])
        self.assertEqual(scheduled, ["doc-first-timeout"])
        mock_mark_retry.assert_called_once_with("doc-first-timeout", STALE_RETRY_MARKER)
        mock_mark_failed.assert_called_once()

    def test_recover_stale_endpoint_requires_secret(self):
        resp = self.client.post("/internal/documents/recover-stale")
        self.assertEqual(resp.status_code, 403)


if __name__ == "__main__":
    unittest.main()
