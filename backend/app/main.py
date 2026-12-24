import hmac

from fastapi import FastAPI, Depends, HTTPException, Security
from fastapi.security.api_key import APIKeyHeader
from fastapi.middleware.cors import CORSMiddleware
from app.config import get_settings
from app.services.telemetry import init_telemetry

settings = get_settings()
init_telemetry(settings.SENTRY_DSN, settings.ENVIRONMENT)

app = FastAPI(
    title="StudySync AI & Ingestion Service",
    description="Dedicated Python backend for PDF ingestion, pgvector embeddings, and Gemini RAG generation.",
    version="1.0.0",
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Internal security dependency
api_key_header = APIKeyHeader(name="X-Internal-Secret", auto_error=False)

def verify_internal_secret(api_key: str = Security(api_key_header)):
    # Fail closed: an unset secret must never leave internal routes open.
    expected = settings.INTERNAL_API_SECRET
    if not expected:
        raise HTTPException(status_code=503, detail="Internal API secret is not configured")
    if not api_key or not hmac.compare_digest(api_key, expected):
        raise HTTPException(status_code=403, detail="Unauthorized internal request")
    return True

# Include routers
from app.api.routes.ingestion import router as ingestion_router
from app.api.routes.chat import router as chat_router
from app.api.routes.flashcards import router as flashcards_router
from app.api.routes.quizzes import router as quizzes_router

app.include_router(ingestion_router)
app.include_router(chat_router)
app.include_router(flashcards_router)
app.include_router(quizzes_router)

@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "StudySync AI Service",
        "environment": settings.ENVIRONMENT,
    }

@app.get("/")
def root():
    return {"message": "StudySync AI & Ingestion Engine active."}
