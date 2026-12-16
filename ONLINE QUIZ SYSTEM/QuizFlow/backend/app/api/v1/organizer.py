"""
Organizer (Teacher) Workspace Endpoints.
Provides personal dashboard statistics, quiz management, participant grading, and CSV export.
"""
import os
import shutil
import tempfile
from typing import List, Optional

from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_organizer, get_db
from app.core.config import settings
from app.core.upload_security import save_bounded_upload
from app.core.request_guard import MAX_EXTRACTED_TEXT_CHARS
from app.models.user import User, UserRole
from app.schemas.admin import ResultListItem
from app.schemas.quiz import (
    AIGeneratedQuizResponse,
    AIGenerateQuizRequest,
    AIImportFileQuizRequest,
    OrganizerDashboardStats,
    QuizAdminResponse,
    QuizReportResponse,
    ShareQuizLinkResponse,
)
from app.services.ai_generator_service import AIGeneratorService, QuestionGenerationUnavailable
from app.services.document_extractor import DocumentExtractor
from app.services.quiz_service import QuizService

router = APIRouter()


@router.get(
    "/dashboard-stats",
    response_model=OrganizerDashboardStats,
    summary="Get statistics for the logged-in organizer",
)
def get_organizer_stats(
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Returns real statistics for the teacher: quizzes created, drafts, published,
    total unique participants, attempt counts, and average score.
    """
    return QuizService.get_organizer_dashboard_stats(db, organizer_id=current_organizer.id)


@router.get(
    "/quizzes",
    response_model=List[QuizAdminResponse],
    summary="List all quizzes owned by the logged-in organizer",
)
def get_my_quizzes(
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Returns quizzes created by this teacher with participant count and draft/published status.
    """
    return QuizService.get_organizer_quizzes(db, organizer_id=current_organizer.id)


@router.get(
    "/results",
    response_model=List[ResultListItem],
    summary="List all student submissions for quizzes owned by the logged-in organizer",
)
def get_organizer_results(
    quiz_id: Optional[int] = Query(None, description="Optional quiz ID to filter submissions"),
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Returns student submissions strictly for quizzes created by this teacher.
    Teacher data isolation is strictly enforced.
    """
    return QuizService.get_organizer_results(db, organizer_id=current_organizer.id, quiz_id=quiz_id)


@router.get(
    "/quizzes/{quiz_id}/report",
    response_model=QuizReportResponse,
    summary="Get comprehensive attempt report for an owned quiz",
)
def get_quiz_report(
    quiz_id: int,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Returns participant roster, scores, pass/fail status, and question-level accuracy breakdown.
    """
    is_admin = current_organizer.role == UserRole.ADMIN.value
    return QuizService.get_quiz_report(db, quiz_id, user_id=current_organizer.id, is_admin=is_admin)


@router.get(
    "/quizzes/{quiz_id}/export-csv",
    summary="Export quiz attempt results as CSV",
)
def export_quiz_results_csv(
    quiz_id: int,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Streams CSV spreadsheet of all student attempts and grades for the quiz.
    """
    is_admin = current_organizer.role == UserRole.ADMIN.value
    csv_data = QuizService.export_quiz_csv(db, quiz_id, user_id=current_organizer.id, is_admin=is_admin)
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=quizflow_results_quiz_{quiz_id}.csv"},
    )


@router.post(
    "/quizzes/{quiz_id}/release-results",
    response_model=QuizAdminResponse,
    summary="Release quiz results to participants",
)
def release_quiz_results(
    quiz_id: int,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Authorizes students to view their detailed score breakdowns and solutions.
    """
    is_admin = current_organizer.role == UserRole.ADMIN.value
    return QuizService.release_results(db, quiz_id, user_id=current_organizer.id, is_admin=is_admin)


@router.post(
    "/quizzes/{quiz_id}/share-link",
    response_model=ShareQuizLinkResponse,
    summary="Get or create public shareable quiz link",
)
def get_quiz_share_link(
    quiz_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Generates or retrieves the secure shareable URL for student quiz participation.
    """
    is_admin = current_organizer.role == UserRole.ADMIN.value
    base_url = settings.get_public_base_url(str(request.base_url))
    return QuizService.get_or_create_share_link(
        db, quiz_id, user_id=current_organizer.id, is_admin=is_admin, base_url=base_url
    )


@router.post(
    "/quizzes/{quiz_id}/regenerate-share-link",
    response_model=ShareQuizLinkResponse,
    summary="Regenerate public shareable quiz link token",
)
def regenerate_quiz_share_link(
    quiz_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Revokes the current shareable token and issues a new one without affecting existing submissions.
    """
    is_admin = current_organizer.role == UserRole.ADMIN.value
    base_url = settings.get_public_base_url(str(request.base_url))
    return QuizService.regenerate_share_link(
        db, quiz_id, user_id=current_organizer.id, is_admin=is_admin, base_url=base_url
    )


@router.post(
    "/quizzes/{quiz_id}/toggle-share-link",
    response_model=ShareQuizLinkResponse,
    summary="Activate or deactivate public shareable quiz link",
)
def toggle_quiz_share_link(
    quiz_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Enables or disables public access via the shareable link.
    """
    is_admin = current_organizer.role == UserRole.ADMIN.value
    base_url = settings.get_public_base_url(str(request.base_url))
    return QuizService.toggle_share_link(
        db, quiz_id, user_id=current_organizer.id, is_admin=is_admin, base_url=base_url
    )


@router.post(
    "/ai/generate-quiz",
    response_model=AIGeneratedQuizResponse,
    summary="Generate assessment quiz using AI prompt",
)
def generate_quiz_with_ai(
    req: AIGenerateQuizRequest,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Generates a full quiz and questions using AI (Cloud or Local engine).
    If save_directly is True, creates the quiz and questions in the database.
    """
    try:
        generated = AIGeneratorService.generate_quiz_from_prompt(
            prompt=req.prompt,
            num_questions=req.num_questions,
            difficulty=req.difficulty,
            topic=req.topic,
            subject=req.subject,
        )
    except QuestionGenerationUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    quiz_id = None
    join_code = None
    if req.save_directly:
        saved_quiz = AIGeneratorService.save_quiz_to_database(
            db=db,
            quiz_data=generated,
            creator_id=current_organizer.id,
            is_public=True,
        )
        quiz_id = saved_quiz.id
        join_code = saved_quiz.join_code

    return AIGeneratedQuizResponse(
        title=generated["title"],
        description=generated.get("description"),
        subject=generated.get("subject", "General"),
        duration_minutes=generated.get("duration_minutes", 30),
        passing_percentage=generated.get("passing_percentage", 50),
        questions=generated["questions"],
        quiz_id=quiz_id,
        join_code=join_code,
        source=generated.get("source", "ai_generated"),
    )


@router.post(
    "/ai/import-file-quiz",
    response_model=AIGeneratedQuizResponse,
    summary="Create quiz automatically from an uploaded file (CSV, JSON, TXT, MD)",
)
def import_quiz_from_file(
    req: AIImportFileQuizRequest,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Parses questions or notes from an uploaded file and synthesizes a quiz.
    If save_directly is True, saves to database immediately.
    """
    parsed = AIGeneratorService.parse_and_generate_from_file(
        file_content=req.file_content,
        filename=req.filename,
        num_questions=req.num_questions,
        difficulty=req.difficulty,
    )

    quiz_id = None
    join_code = None
    if req.save_directly:
        if any(q.get("correct_option") not in {"A", "B", "C", "D"} for q in parsed["questions"]):
            raise HTTPException(status_code=422, detail="Some imported questions have no answer key. Review and confirm them before saving.")
        saved_quiz = AIGeneratorService.save_quiz_to_database(
            db=db,
            quiz_data=parsed,
            creator_id=current_organizer.id,
            is_public=True,
        )
        quiz_id = saved_quiz.id
        join_code = saved_quiz.join_code

    return AIGeneratedQuizResponse(
        title=parsed["title"],
        description=parsed.get("description"),
        subject=parsed.get("subject", "Imported"),
        duration_minutes=parsed.get("duration_minutes", 30),
        passing_percentage=parsed.get("passing_percentage", 50),
        questions=parsed["questions"],
        quiz_id=quiz_id,
        join_code=join_code,
        source=parsed.get("source", "file_imported"),
    )




class ReviewedImportQuestion(BaseModel):
    question_text: str = Field(..., min_length=3)
    option_a: str = Field(..., min_length=1)
    option_b: str = Field(..., min_length=1)
    option_c: str = Field(..., min_length=1)
    option_d: str = Field(..., min_length=1)
    correct_option: str = Field(..., pattern="^[ABCD]$")
    marks: int = Field(1, ge=1, le=100)
    explanation: Optional[str] = None
    topic: Optional[str] = "General"
    difficulty: Optional[str] = "medium"
    learning_objective: Optional[str] = ""


class ReviewedImportQuiz(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: Optional[str] = None
    subject: Optional[str] = "General"
    duration_minutes: int = Field(30, ge=1, le=300)
    passing_percentage: int = Field(50, ge=1, le=100)
    questions: List[ReviewedImportQuestion] = Field(..., min_length=1)


@router.post(
    "/ai/save-reviewed-quiz",
    response_model=AIGeneratedQuizResponse,
    summary="Save an imported quiz only after teacher-confirmed answer key review",
)
def save_reviewed_imported_quiz(
    req: ReviewedImportQuiz,
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    payload = req.model_dump()
    payload["source"] = "teacher_reviewed_import"
    saved = AIGeneratorService.save_quiz_to_database(
        db=db, quiz_data=payload, creator_id=current_organizer.id, is_public=True
    )
    return AIGeneratedQuizResponse(
        title=payload["title"],
        description=payload["description"],
        subject=payload["subject"],
        duration_minutes=payload["duration_minutes"],
        passing_percentage=payload["passing_percentage"],
        questions=payload["questions"],
        quiz_id=saved.id,
        join_code=saved.join_code,
        source=payload["source"],
    )

@router.post(
    "/ai/upload-file-quiz",
    response_model=AIGeneratedQuizResponse,
    summary="Upload document (PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, JSON) and generate/extract quiz",
)
async def upload_and_import_quiz_file(
    file: UploadFile = File(...),
    num_questions: int = Form(5),
    difficulty: str = Form("medium"),
    save_directly: bool = Form(False),
    db: Session = Depends(get_db),
    current_organizer: User = Depends(get_current_organizer),
):
    """
    Accepts binary or text educational files uploaded from the web browser,
    extracts readable text using DocumentExtractor, and synthesizes/parses quiz questions.
    """
    filename = file.filename or "uploaded_notes.txt"
    suffix = os.path.splitext(filename)[1].lower() or ".txt"
    allowed_exts = {".pdf", ".docx", ".dotx", ".pptx", ".ppt", ".ppsx", ".xlsx", ".xlsm", ".csv", ".tsv", ".txt", ".md", ".json", ".rtf", ".html", ".htm", ".png", ".jpg", ".jpeg", ".webp"}
    if suffix not in allowed_exts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file format '{suffix}'. Supported: PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, JSON.",
        )

    tmp_path = await save_bounded_upload(file, suffix)
    try:
        if suffix in {".png", ".jpg", ".jpeg", ".webp"}:
            # OCR is only needed for images. Do not treat binary image bytes as text.
            from app.parsers import parse_file
            mime = "image/png" if suffix == ".png" else ("image/webp" if suffix == ".webp" else "image/jpeg")
            try:
                extracted_text = parse_file(tmp_path, mime)
            except Exception as exc:
                raise HTTPException(
                    status_code=422,
                    detail="Cannot read image text. Image import requires Tesseract OCR to be installed and available.",
                ) from exc
        else:
            extracted_text = DocumentExtractor.extract_text_from_file(tmp_path)
    finally:
        await file.close()
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass

    if extracted_text and len(extracted_text) > MAX_EXTRACTED_TEXT_CHARS:
        raise HTTPException(status_code=413, detail="Extracted document text exceeds safety limit.")
    if not extracted_text or len(extracted_text.strip()) < 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not extract readable text from the uploaded file.",
        )

    safe_count = max(1, min(20, num_questions))
    parsed = AIGeneratorService.parse_and_generate_from_file(
        file_content=extracted_text,
        filename=filename,
        num_questions=safe_count,
        difficulty=difficulty,
    )

    quiz_id = None
    join_code = None
    if save_directly:
        if any(q.get("correct_option") not in {"A", "B", "C", "D"} for q in parsed["questions"]):
            raise HTTPException(status_code=422, detail="Some imported questions have no answer key. Use Preview & Review to confirm correct answers before saving.")
        saved_quiz = AIGeneratorService.save_quiz_to_database(
            db=db,
            quiz_data=parsed,
            creator_id=current_organizer.id,
            is_public=True,
        )
        quiz_id = saved_quiz.id
        join_code = saved_quiz.join_code

    return AIGeneratedQuizResponse(
        title=parsed["title"],
        description=parsed.get("description"),
        subject=parsed.get("subject", "Imported"),
        duration_minutes=parsed.get("duration_minutes", 30),
        passing_percentage=parsed.get("passing_percentage", 50),
        questions=parsed["questions"],
        quiz_id=quiz_id,
        join_code=join_code,
        source=parsed.get("source", "file_imported"),
    )
