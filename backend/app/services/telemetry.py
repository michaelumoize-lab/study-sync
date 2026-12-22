import re
from typing import Any, Dict, Optional

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
BEARER_RE = re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
API_KEY_RE = re.compile(
    r"\b(?:AIza[0-9A-Za-z\-_]{20,}|sk_[a-zA-Z0-9_]{16,}|phc_[a-zA-Z0-9_]{16,}|polar_[a-zA-Z0-9_]{16,})\b"
)

SENSITIVE_KEYS = {
    "authorization",
    "cookie",
    "x-internal-secret",
    "api_key",
    "token",
    "password",
    "pdf_text",
    "content",
    "excerpt",
    "raw_text",
}


def scrub_pii(text: str) -> str:
    """Scrubs emails, auth tokens, and API keys from log/error strings."""
    if not text:
        return text
    cleaned = EMAIL_RE.sub("[REDACTED_EMAIL]", text)
    cleaned = BEARER_RE.sub("Bearer [REDACTED_TOKEN]", cleaned)
    cleaned = API_KEY_RE.sub("[REDACTED_KEY]", cleaned)
    return cleaned


def scrub_event_payload(
    event: Dict[str, Any], hint: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Sentry `before_send` hook that recursively removes PII, auth tokens,
    API keys, and raw PDF text before dispatch.
    """
    def _clean(value: Any) -> Any:
        if isinstance(value, str):
            return scrub_pii(value)
        if isinstance(value, list):
            return [_clean(item) for item in value]
        if isinstance(value, dict):
            result: Dict[str, Any] = {}
            for k, v in value.items():
                if str(k).lower() in SENSITIVE_KEYS:
                    result[k] = "[REDACTED]"
                else:
                    result[k] = _clean(v)
            return result
        return value

    return _clean(event)


def init_telemetry(sentry_dsn: str, environment: str = "development") -> bool:
    """
    Initializes Sentry SDK with strict PII scrubbing when SENTRY_DSN is configured.
    Returns True if initialized, False if skipped/unavailable.
    """
    if not sentry_dsn:
        return False
    try:
        import sentry_sdk  # type: ignore

        sentry_sdk.init(
            dsn=sentry_dsn,
            environment=environment,
            traces_sample_rate=0.1,
            send_default_pii=False,
            before_send=scrub_event_payload,
        )
        return True
    except ImportError:
        print("[Telemetry] sentry-sdk not installed; skipping Sentry initialization.")
        return False
