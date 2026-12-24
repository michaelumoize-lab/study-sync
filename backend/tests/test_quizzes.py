import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app.main import app
from app.config import get_settings
from app.services.quizzes import GeneratedQuizSchema, GeneratedQuizQuestionSchema


class QuizzesEndpointTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.secret = get_settings().INTERNAL_API_SECRET

    def test_requires_internal_secret(self):
        resp = self.client.post(
            "/internal/courses/00000000-0000-0000-0000-000000000001/quizzes/generate",
            json={"user_id": "user-1", "question_count": 5},
        )
        self.assertEqual(resp.status_code, 403)

    def test_rejects_invalid_question_count(self):
        resp = self.client.post(
            "/internal/courses/00000000-0000-0000-0000-000000000001/quizzes/generate",
            headers={"X-Internal-Secret": self.secret},
            json={"user_id": "user-1", "question_count": 9},
        )
        self.assertEqual(resp.status_code, 422)

    @patch("app.api.routes.quizzes.generate_practice_quiz")
    def test_generate_quiz_success(self, mock_generate):
        mock_generate.return_value = {
            "quizId": "22222222-2222-2222-2222-222222222222",
            "title": "Database Indexing Midterm Prep",
            "questionCount": 5,
            "model": "gemini-3.5-flash",
        }
        resp = self.client.post(
            "/internal/courses/00000000-0000-0000-0000-000000000001/quizzes/generate",
            headers={"X-Internal-Secret": self.secret},
            json={
                "user_id": "user-1",
                "question_count": 5,
                "course_title": "Database Systems",
            },
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["questionCount"], 5)
        self.assertEqual(body["title"], "Database Indexing Midterm Prep")

    def test_quiz_schema_enforces_four_options(self):
        quiz = GeneratedQuizSchema(
            quiz_title="B-Tree Fundamentals",
            questions=[
                GeneratedQuizQuestionSchema(
                    question="What is the time complexity of B-Tree lookup?",
                    options=["O(1)", "O(log n)", "O(n)", "O(n^2)"],
                    correct_option_index=1,
                    explanation="Balanced B-Trees have height O(log n).",
                    source_chunk_index=1,
                )
            ],
        )
        self.assertEqual(len(quiz.questions[0].options), 4)
        self.assertEqual(quiz.questions[0].correct_option_index, 1)


if __name__ == "__main__":
    unittest.main()
