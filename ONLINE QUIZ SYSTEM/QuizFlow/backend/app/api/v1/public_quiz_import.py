"""Public import endpoint – receives a multipart file, validates, and launches extraction.
Provides preview and save endpoints for question import workflow.
"""
from fastapi import APIRouter, File, UploadFile, HTTPException, Depends, status, Body
from typing import List, Dict, Any

from app.services.question_import_service import QuestionImportService
from app.api.deps import get_current_organizer
from app.models.user import User
from app.core.upload_security import save_bounded_upload
from app.services.question_import_service import QuestionImportService

router = APIRouter()

# ------------------------------------------------------------------
# 1. Upload + preview – returns extracted question dicts (no DB write)
# ------------------------------------------------------------------
@router.post(
    "/import/{quiz_id}",
    summary="Upload a file to extract MCQs for a quiz",
    response_description="Preview of extracted questions",
    status_code=status.HTTP_200_OK,
)
async def upload_quiz_file(
    quiz_id: int,
    file: UploadFile = File(...),
    user: User = Depends(get_current_organizer),
) -> Dict[str, Any]:
    """Validate file, run extraction, and return a preview payload.
    The payload structure is a list of dicts each containing:
        - question_text
        - options (dict with keys A‑D)
        - correct_option (may be None)
        - marks (optional)
        - explanation (optional)
        - confidence (0‑1 float)
    """
    allowed_mimetypes = {
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "text/plain",
        "text/csv",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "image/png",
        "image/jpeg",
        "image/webp",
    }
    if file.content_type not in allowed_mimetypes:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type: {file.content_type}",
        )

    from pathlib import Path
    import os
    suffix = Path(file.filename or "").suffix.lower()
    # Bound upload size and reject suspicious document archives.
    tmp_path = await save_bounded_upload(file, suffix)
    try:
        # Even preview requires ownership; never let a teacher probe another quiz.
        from app.database.session import SessionLocal
        with SessionLocal() as session:
            QuestionImportService._assert_quiz_owner(session, quiz_id, user.id)
        extracted = QuestionImportService.extract_only(quiz_id, tmp_path, user.id)
        if len(extracted) > 200:
            raise HTTPException(status_code=413, detail="Too many imported questions.")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=422, detail="Could not extract questions from this document.")
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)

    return {"extracted": extracted, "summary": {"count": len(extracted)}}

# ------------------------------------------------------------------
# 2. Save selected questions after teacher review
# ------------------------------------------------------------------
@router.post(
    "/import/{quiz_id}/save",
    summary="Persist selected extracted questions",
    response_description="Import result summary",
    status_code=status.HTTP_201_CREATED,
)
async def save_imported_questions(
    quiz_id: int,
    payload: List[Dict] = Body(...),
    user: User = Depends(get_current_organizer),
) -> Dict[str, Any]:
    """Accept preview payload (list of question dicts) and store them.
    Returns a summary of successes, skips, and errors.
    """
    try:
        summary = QuestionImportService.save_questions(quiz_id, payload, user.id)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=422, detail="Unable to save reviewed questions.")
    return summary
