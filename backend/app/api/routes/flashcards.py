from typing import Literal, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status
from app.main import verify_internal_secret
from app.services.flashcards import generate_flashcard_deck

router = APIRouter(prefix="/internal/courses", tags=["flashcards"])


class FlashcardGenerateRequest(BaseModel):
    user_id: str
    card_count: Literal[5, 10, 20] = 10
    document_id: Optional[str] = None
    topic_focus: Optional[str] = None
    title: Optional[str] = None
    course_title: str = "your course"


@router.post(
    "/{course_id}/flashcards/generate",
    dependencies=[Depends(verify_internal_secret)],
)
def generate_flashcards_endpoint(
    course_id: str,
    payload: FlashcardGenerateRequest,
):
    """
    Internal endpoint called by Next.js Server Action to generate a grounded
    flashcard deck from a course's READY documents.
    """
    try:
        result = generate_flashcard_deck(
            course_id=course_id,
            user_id=payload.user_id,
            card_count=payload.card_count,
            document_id=payload.document_id,
            topic_focus=payload.topic_focus,
            custom_title=payload.title,
            course_title=payload.course_title,
        )
        return result
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )
    except Exception as err:
        print(f"[Flashcards] Generation error for course {course_id}: {err}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to generate flashcards from AI service. Please try again shortly.",
        )
