import unittest
from app.services.telemetry import scrub_pii, scrub_event_payload


class TelemetryScrubbingTests(unittest.TestCase):
    def test_scrub_pii_removes_emails_tokens_and_keys(self):
        raw = "User alice@uni.edu failed with Bearer abc123xyz and key AIzaSyA1234567890123456789012345"
        cleaned = scrub_pii(raw)
        self.assertNotIn("alice@uni.edu", cleaned)
        self.assertNotIn("abc123xyz", cleaned)
        self.assertNotIn("AIzaSyA", cleaned)
        self.assertIn("[REDACTED_EMAIL]", cleaned)
        self.assertIn("[REDACTED_TOKEN]", cleaned)
        self.assertIn("[REDACTED_KEY]", cleaned)

    def test_scrub_event_payload_redacts_pdf_and_headers(self):
        payload = {
            "message": "Error for bob@college.edu",
            "extra": {
                "content": "Full lecture PDF paragraph",
                "x-internal-secret": "super-secret",
                "course_id": "c-1",
            },
        }
        cleaned = scrub_event_payload(payload)
        self.assertEqual(cleaned["message"], "Error for [REDACTED_EMAIL]")
        self.assertEqual(cleaned["extra"]["content"], "[REDACTED]")
        self.assertEqual(cleaned["extra"]["x-internal-secret"], "[REDACTED]")
        self.assertEqual(cleaned["extra"]["course_id"], "c-1")


if __name__ == "__main__":
    unittest.main()
