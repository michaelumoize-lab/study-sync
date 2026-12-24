from fastapi import APIRouter, BackgroundTasks, Depends, status
from app.main import verify_internal_secret
from app.services.ingestion import (
    run_document_ingestion,
    recover_stale_documents,
    STALE_PROCESSING_THRESHOLD_SECONDS,
)

router = APIRouter(prefix="/internal/documents", tags=["ingestion"])

@router.post(
    "/{document_id}/ingest",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(verify_internal_secret)],
)
async def trigger_document_ingestion(
    document_id: str,
    background_tasks: BackgroundTasks,
):
    """
    Internal endpoint called by Next.js when a client confirms raw PDF upload to R2
    or clicks Retry Ingestion.
    Spawns background extraction, chunking, and vector embedding.
    """
    background_tasks.add_task(run_document_ingestion, document_id)
    return {
        "status": "accepted",
        "document_id": document_id,
        "message": "Ingestion job queued successfully.",
    }


@router.post(
    "/recover-stale",
    dependencies=[Depends(verify_internal_secret)],
)
async def recover_stale_ingestion_jobs(
    background_tasks: BackgroundTasks,
    threshold_seconds: int = STALE_PROCESSING_THRESHOLD_SECONDS,
):
    """
    Detects documents stuck in PROCESSING beyond `threshold_seconds` (default 90s)
    and auto-recovers them once, or marks them FAILED if auto-recovery already ran.
    """
    result = recover_stale_documents(
        threshold_seconds=threshold_seconds,
        scheduler=lambda doc_id: background_tasks.add_task(
            run_document_ingestion, doc_id
        ),
    )
    return {
        "status": "ok",
        "threshold_seconds": threshold_seconds,
        "retried": result["retried"],
        "failed": result["failed"],
    }
