from typing import Literal, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status
from app.main import verify_internal_secret
from app.services.quizzes import generate_practice_quiz

router = APIRouter(prefix="/internal/courses", tags=["quizzes"])


class QuizGenerateRequest(BaseModel):
    user_id: str
    question_count: Literal[5, 10, 15] = 5
    document_id: Optional[str] = None
    topic_focus: Optional[str] = None
    title: Optional[str] = None
    course_title: str = "your course"


@router.post(
    "/{course_id}/quizzes/generate",
    dependencies=[Depends(verify_internal_secret)],
)
def generate_quiz_endpoint(
    course_id: str,
    payload: QuizGenerateRequest,
):
    """
    Internal endpoint called by Next.js Server Action to generate a grounded
    4-option multiple-choice quiz from a course's READY documents.
    """
    try:
        return generate_practice_quiz(
            course_id=course_id,
            user_id=payload.user_id,
            question_count=payload.question_count,
            document_id=payload.document_id,
            topic_focus=payload.topic_focus,
            custom_title=payload.title,
            course_title=payload.course_title,
        )
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )
    except Exception as err:
        print(f"[Quizzes] Generation error for course {course_id}: {err}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to generate practice quiz from AI service. Please try again shortly.",
        )
