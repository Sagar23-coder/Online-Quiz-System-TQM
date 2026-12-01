"""
Health Check and System Diagnostics Endpoint.
"""
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.core.config import settings

logger = logging.getLogger("quizflow.health")
router = APIRouter()


@router.get("/health", summary="Perform system health check")
def health_check(db: Session = Depends(get_db)):
    """
    Checks backend API status and verifies database connectivity.
    """
    db_status = "healthy"
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        logger.warning("API v1 health check database probe failed.")
        db_status = "unhealthy"

    return {
        "status": "online" if db_status == "healthy" else "degraded",
        "app_name": settings.PROJECT_NAME,
        "environment": settings.ENVIRONMENT,
        "database": db_status,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "version": "1.0.0",
    }
