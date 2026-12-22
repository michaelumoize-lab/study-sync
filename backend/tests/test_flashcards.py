import unittest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from app.main import app
from app.config import get_settings
from app.services.flashcards import GeneratedDeckSchema, GeneratedCardSchema


class FlashcardsEndpointTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.secret = get_settings().INTERNAL_API_SECRET

    def test_requires_internal_secret(self):
        resp = self.client.post(
            "/internal/courses/00000000-0000-0000-0000-000000000001/flashcards/generate",
            json={"user_id": "user-1", "card_count": 5},
        )
        self.assertEqual(resp.status_code, 403)

    def test_rejects_invalid_card_count(self):
        resp = self.client.post(
            "/internal/courses/00000000-0000-0000-0000-000000000001/flashcards/generate",
            headers={"X-Internal-Secret": self.secret},
            json={"user_id": "user-1", "card_count": 7},
        )
        self.assertEqual(resp.status_code, 422)

    @patch("app.api.routes.flashcards.generate_flashcard_deck")
    def test_generate_flashcards_success(self, mock_generate):
        mock_generate.return_value = {
            "deckId": "11111111-1111-1111-1111-111111111111",
            "title": "TCP Congestion Control",
            "description": "Core concepts from Lecture 4.",
            "cardCount": 5,
            "model": "gemini-3.5-flash",
        }
        resp = self.client.post(
            "/internal/courses/00000000-0000-0000-0000-000000000001/flashcards/generate",
            headers={"X-Internal-Secret": self.secret},
            json={
                "user_id": "user-1",
                "card_count": 5,
                "course_title": "Computer Networks",
            },
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["cardCount"], 5)
        self.assertEqual(body["title"], "TCP Congestion Control")

    def test_generated_schema_validation(self):
        deck = GeneratedDeckSchema(
            deck_title="OS Scheduling",
            deck_description="CPU scheduling algorithms.",
            cards=[
                GeneratedCardSchema(
                    front="What is Round Robin?",
                    back="A preemptive scheduling algorithm using fixed time quanta.",
                    source_chunk_index=1,
                )
            ],
        )
        self.assertEqual(len(deck.cards), 1)
        self.assertEqual(deck.cards[0].source_chunk_index, 1)


if __name__ == "__main__":
    unittest.main()
