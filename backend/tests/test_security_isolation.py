import unittest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from app.main import app
from app.services.retrieval import search_course_chunks
from app.services.flashcards import fetch_representative_course_chunks


class SecurityAndTenantIsolationTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_all_internal_endpoints_reject_missing_or_wrong_secret(self):
        endpoints = [
            ("/internal/documents/00000000-0000-0000-0000-000000000001/ingest", {}),
            ("/internal/documents/recover-stale", {}),
            (
                "/internal/courses/00000000-0000-0000-0000-000000000001/chat/stream",
                {"thread_id": "t-1", "user_prompt": "hello"},
            ),
            (
                "/internal/courses/00000000-0000-0000-0000-000000000001/flashcards/generate",
                {"user_id": "u-1", "card_count": 5},
            ),
            (
                "/internal/courses/00000000-0000-0000-0000-000000000001/quizzes/generate",
                {"user_id": "u-1", "question_count": 5},
            ),
        ]

        for path, body in endpoints:
            # Missing header -> 403
            r_missing = self.client.post(path, json=body)
            self.assertEqual(
                r_missing.status_code,
                403,
                f"Expected 403 without secret on {path}, got {r_missing.status_code}",
            )

            # Wrong secret -> 403
            r_wrong = self.client.post(
                path,
                headers={"X-Internal-Secret": "wrong-secret-token"},
                json=body,
            )
            self.assertEqual(
                r_wrong.status_code,
                403,
                f"Expected 403 with wrong secret on {path}, got {r_wrong.status_code}",
            )

    @patch("app.services.retrieval.get_db_connection")
    def test_vector_retrieval_strictly_scopes_to_course_id_and_ready_status(
        self, mock_get_conn
    ):
        mock_cursor = MagicMock()
        mock_cursor.fetchall.return_value = []
        mock_conn = MagicMock()
        mock_conn.__enter__.return_value = mock_conn
        mock_conn.cursor.return_value.__enter__.return_value = mock_cursor
        mock_get_conn.return_value = mock_conn

        course_a = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        search_course_chunks(course_id=course_a, query_embedding=[0.0] * 768, limit=5)

        sql, params = mock_cursor.execute.call_args[0]
        self.assertIn("WHERE c.course_id = %s", sql)
        self.assertIn("d.status = 'READY'", sql)
        self.assertIn(course_a, params)

    @patch("app.services.flashcards.get_db_connection")
    def test_representative_chunks_strictly_scopes_to_course_and_document(
        self, mock_get_conn
    ):
        mock_cursor = MagicMock()
        mock_cursor.fetchall.return_value = []
        mock_conn = MagicMock()
        mock_conn.__enter__.return_value = mock_conn
        mock_conn.cursor.return_value.__enter__.return_value = mock_cursor
        mock_get_conn.return_value = mock_conn

        course_a = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        doc_a = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
        fetch_representative_course_chunks(
            course_id=course_a, limit=12, document_id=doc_a
        )

        sql, params = mock_cursor.execute.call_args[0]
        self.assertIn("WHERE c.course_id = %s", sql)
        self.assertIn("AND c.document_id = %s", sql)
        self.assertIn("d.status = 'READY'", sql)
        self.assertEqual(params, (course_a, doc_a))


if __name__ == "__main__":
    unittest.main()
