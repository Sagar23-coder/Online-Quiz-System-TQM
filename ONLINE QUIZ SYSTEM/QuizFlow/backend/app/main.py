"""
QuizFlow FastAPI Main Application.
"""
import logging
import re
import time
from contextlib import asynccontextmanager

from pathlib import Path
from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1.api import api_router
from app.core.config import settings
from app.core.request_guard import SecurityRequestGuard
from app.database.init_db import bootstrap_admin, init_db

# Configure logging
logging.basicConfig(
    level=logging.INFO if not settings.DEBUG else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("quizflow.app")

_TOKEN_PATH_RE = re.compile(r"(/(?:quiz|attempt)/)([^/?\s]+)")
_QUERY_TOKEN_RE = re.compile(r"([?&](?:token|share_token|attempt_token|participant_token)=)([^&\s]+)")


def _redact_token_paths(value: str) -> str:
    """Redact public quiz share tokens and student attempt tokens from logged paths."""
    redacted = _TOKEN_PATH_RE.sub(r"\1[REDACTED]", value)
    return _QUERY_TOKEN_RE.sub(r"\1[REDACTED]", redacted)


class _RedactTokenAccessFilter(logging.Filter):
    """Sanitize Uvicorn access log records so public quiz and attempt tokens are never logged."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = _redact_token_paths(record.msg)
        if isinstance(record.args, tuple):
            record.args = tuple(
                _redact_token_paths(arg) if isinstance(arg, str) else arg
                for arg in record.args
            )
        elif isinstance(record.args, dict):
            record.args = {
                k: (_redact_token_paths(v) if isinstance(v, str) else v)
                for k, v in record.args.items()
            }
        return True


def _install_token_log_filter() -> None:
    access_logger = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, _RedactTokenAccessFilter) for f in access_logger.filters):
        access_logger.addFilter(_RedactTokenAccessFilter())


_install_token_log_filter()


@asynccontextmanager
async def lifespan(app: FastAPI):
    _install_token_log_filter()
    import os
    if settings.ENVIRONMENT.lower() in {"prod", "production"} and len(os.getenv("SECRET_KEY", "")) < 32:
        raise RuntimeError("Production SECRET_KEY must be a persistent, random secret of at least 32 characters")
    # Startup: Ensure database tables are created
    logger.info("Initializing database...")
    init_db()
    # Bootstrap default administrator if configured and not present
    bootstrap_admin()
    logger.info("QuizFlow backend initialized successfully.")
    yield
    # Shutdown
    logger.info("QuizFlow backend shutting down.")


app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Professional Online Quiz & Assessment Platform API",
    version="1.0.0",
    docs_url=None if settings.ENVIRONMENT.lower() in {"prod", "production"} else "/docs",
    redoc_url=None if settings.ENVIRONMENT.lower() in {"prod", "production"} else "/redoc",
    openapi_url=None if settings.ENVIRONMENT.lower() in {"prod", "production"} else f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan,
)

# Applied at ASGI level to bound request bodies and costly public endpoints.
app.add_middleware(SecurityRequestGuard)

# CORS Middleware
origins = settings.BACKEND_CORS_ORIGINS
# Browser portals and APIs are served from the same origin. Explicitly configured
# development origins may use CORS; never pair wildcard with credentials.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin for origin in origins if origin != "*"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Request-ID"],
)


# Security Headers and Request Tracing Middleware
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    import secrets
    correlation_id = secrets.token_hex(8)
    response = await call_next(request)
    response.headers["X-Request-ID"] = correlation_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["X-XSS-Protection"] = "0"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
    if request.url.path.startswith(("/api/", "/quiz/", "/live")) or request.url.path in ("/login", "/dashboard", "/app"):
        response.headers["Cache-Control"] = "no-store"
    if request.url.scheme == "https" and settings.ENVIRONMENT.lower() in {"prod", "production"}:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Permissions-Policy"] = "geolocation=(), camera=(), microphone=()"
    return response


# Request Logging Middleware
@app.middleware("http")
async def log_requests(request: Request, call_next):
    start_time = time.time()
    response = await call_next(request)
    duration = time.time() - start_time
    logger.info(
        "%s %s -> %d (%.2fms)",
        request.method,
        _redact_token_paths(request.url.path),
        response.status_code,
        duration * 1000,
    )
    return response


# Validation Error Handler

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    errors = exc.errors()
    first_error = errors[0]["msg"] if errors else "Validation failed"
    # Convert errors to safely serializable list
    safe_errors = []
    for err in errors:
        safe_err = {
            "type": err.get("type", "value_error"),
            "loc": err.get("loc", []),
            "msg": err.get("msg", ""),
        }
        safe_errors.append(safe_err)

    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": first_error, "errors": safe_errors},
    )


# Top-level root & health endpoints
def _serve_template(filename: str, fallback_html: str) -> HTMLResponse:
    from pathlib import Path
    template_path = Path(__file__).resolve().parent / "templates" / filename
    if template_path.exists():
        with open(template_path, "r", encoding="utf-8") as f:
            return HTMLResponse(content=f.read(), headers={"Cache-Control": "no-cache"})
    return HTMLResponse(content=fallback_html)


@app.get("/", tags=["Root"])
def root(request: Request):
    accept = request.headers.get("accept", "")
    # The redesigned local launcher uses a dedicated query parameter so that
    # even clients without an explicit Accept: text/html see the web UI.
    if "text/html" in accept or request.query_params.get("quizflow_design") == "midnight-teal":
        return _serve_template(
            "web_app.html",
            "<h3>QuizFlow 2.0</h3><p>Web application loading...</p>",
        )
    return {
        "app": settings.PROJECT_NAME,
        "version": "1.0.0",
        "status": "online",
        "docs": "/docs",
        "api_v1": settings.API_V1_STR,
    }


@app.get("/app", response_class=HTMLResponse, tags=["Web Portal"])
@app.get("/login", response_class=HTMLResponse, tags=["Web Portal"])
@app.get("/dashboard", response_class=HTMLResponse, tags=["Web Portal"])
def web_portal_page():
    return _serve_template(
        "web_app.html",
        "<h3>QuizFlow 2.0</h3><p>Web application loading...</p>",
    )


@app.get("/live", response_class=HTMLResponse, tags=["Live Quiz Web"])
@app.get("/live/{session_pin}", response_class=HTMLResponse, tags=["Live Quiz Web"])
def live_quiz_web_page(session_pin: str = ""):
    return _serve_template(
        "live_student.html",
        "<h3>QuizFlow Live Classroom</h3><p>Loading live session...</p>",
    )


@app.get("/health", tags=["Health"])
def direct_health():
    from sqlalchemy import text
    from app.database.session import SessionLocal
    db = SessionLocal()
    db_status = "healthy"
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        logger.warning("Health check database probe failed.")
        db_status = "unhealthy"
    finally:
        db.close()

    return {
        "status": "online" if db_status == "healthy" else "degraded",
        "database": db_status,
        "app": settings.PROJECT_NAME,
    }


@app.get("/health/ready", tags=["Health"])
def readiness_probe():
    """Readiness probe for cloud orchestrators (Render, Kubernetes). Checks database pool latency."""
    import time
    from sqlalchemy import text
    from app.database.session import SessionLocal
    start = time.time()
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        latency_ms = round((time.time() - start) * 1000, 2)
        return {
            "status": "ready",
            "database_latency_ms": latency_ms,
            "app": settings.PROJECT_NAME,
        }
    except Exception:
        logger.warning("Readiness probe database check failed.")
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "not_ready", "database": "unavailable"},
        )
    finally:
        db.close()


# Include API Routers & Static Assets
_STATIC_DIR = Path(__file__).resolve().parent / "static"
_STATIC_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=str(_STATIC_DIR)), name="static")

app.include_router(api_router, prefix=settings.API_V1_STR)


# Public Student Quiz Web Interface (Direct link access without login)
@app.get("/quiz/{share_token}", response_class=HTMLResponse, tags=["Public Quiz Web"])
def public_quiz_web_page(share_token: str):
    return _serve_template(
        "public_quiz.html",
        "<h3>QuizFlow Student Assessment Portal</h3><p>Loading assessment...</p>",
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
