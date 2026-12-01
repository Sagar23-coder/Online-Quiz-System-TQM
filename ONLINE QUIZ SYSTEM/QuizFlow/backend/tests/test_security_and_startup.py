"""
Tests for startup typing imports, health endpoint error masking,
token log redaction, and PostgreSQL compatibility helpers.
"""
import logging

from app.api.deps import get_db
from app.core.config import Settings
from app.database.session import SessionLocal
from app.main import _RedactTokenAccessFilter, _redact_token_paths, app
from app.services import auth_service, public_quiz_service, quiz_service
from app.services.audit_service import AuditService


def test_service_typing_imports():
    """Verify services declare Any/Dict in module namespace for Python 3.10-3.13 compatibility."""
    assert hasattr(auth_service, "Any")
    assert hasattr(public_quiz_service, "Any")
    assert hasattr(quiz_service, "Any")
    assert hasattr(quiz_service, "Dict")


def test_health_endpoints_do_not_expose_db_exceptions(client, monkeypatch):
    """Health and readiness endpoints must never leak internal database exceptions."""
    secret_db_err = "psycopg2.OperationalError: password authentication failed for user secret_user"

    class FailingSession:
        def execute(self, *args, **kwargs):
            raise RuntimeError(secret_db_err)

        def close(self):
            pass

    def failing_get_db():
        yield FailingSession()

    monkeypatch.setattr("app.database.session.SessionLocal", lambda: FailingSession())
    app.dependency_overrides[get_db] = failing_get_db

    res_direct = client.get("/health")
    assert res_direct.status_code == 200
    body_direct = res_direct.json()
    assert body_direct["status"] == "degraded"
    assert body_direct["database"] == "unhealthy"
    assert secret_db_err not in str(body_direct)

    res_ready = client.get("/health/ready")
    assert res_ready.status_code == 503
    body_ready = res_ready.json()
    assert body_ready["status"] == "not_ready"
    assert body_ready["database"] == "unavailable"
    assert secret_db_err not in str(body_ready)

    res_v1 = client.get("/api/v1/health")
    assert res_v1.status_code == 200
    body_v1 = res_v1.json()
    assert body_v1["status"] == "degraded"
    assert body_v1["database"] == "unhealthy"
    assert secret_db_err not in str(body_v1)


def test_public_and_attempt_tokens_not_logged(client, caplog, db_session):
    """Ensure share_token and attempt_token are redacted from request, access, and audit logs."""
    fake_share_token = "SECRET_SHARE_TOKEN_98765"
    fake_attempt_token = "SECRET_ATTEMPT_TOKEN_12345"

    assert _redact_token_paths(f"/quiz/{fake_share_token}") == "/quiz/[REDACTED]"
    assert _redact_token_paths(f"/api/v1/public/quiz/{fake_share_token}/start") == "/api/v1/public/quiz/[REDACTED]/start"
    assert _redact_token_paths(f"/api/v1/public/attempt/{fake_attempt_token}/submit") == "/api/v1/public/attempt/[REDACTED]/submit"

    # Verify Uvicorn access log filter redacts tuple args
    flt = _RedactTokenAccessFilter()
    record = logging.LogRecord(
        name="uvicorn.access",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg='%s - "%s %s HTTP/%s" %d',
        args=("127.0.0.1:5000", "GET", f"/api/v1/public/attempt/{fake_attempt_token}/result", "1.1", 200),
        exc_info=None,
    )
    assert flt.filter(record) is True
    formatted = record.getMessage()
    assert fake_attempt_token not in formatted
    assert "/attempt/[REDACTED]/result" in formatted

    # Verify backend request middleware logs do not contain token
    with caplog.at_level(logging.INFO, logger="quizflow"):
        client.get(f"/api/v1/public/quiz/{fake_share_token}")
        client.get(f"/api/v1/public/attempt/{fake_attempt_token}/result")

    quizflow_records = [rec for rec in caplog.records if rec.name.startswith("quizflow")]
    assert len(quizflow_records) >= 2
    for rec in quizflow_records:
        msg = rec.getMessage()
        assert fake_share_token not in msg
        assert fake_attempt_token not in msg

    # Verify AuditService redacts token fields
    entry = AuditService.log(
        db_session,
        action="TEST_TOKEN_REDACTION",
        details={
            "share_token": fake_share_token,
            "attempt_token": fake_attempt_token,
            "old_token": "OLD_TOK",
            "new_token": "NEW_TOK",
            "safe": "visible",
        },
    )
    assert fake_share_token not in entry.details
    assert fake_attempt_token not in entry.details
    assert "OLD_TOK" not in entry.details
    assert "NEW_TOK" not in entry.details
    assert "[REDACTED]" in entry.details
    assert "visible" in entry.details


def test_postgres_database_url_normalization(monkeypatch):
    """Verify postgres:// and postgresql:// URLs normalize to postgresql+psycopg2://."""
    s = Settings()
    s.DATABASE_URL = "postgres://user:placeholder@host.example/quizflow?sslmode=require"
    assert s.SQLALCHEMY_DATABASE_URL.startswith("postgresql+psycopg2://")

    s.DATABASE_URL = "postgresql://user:placeholder@host.example/quizflow?sslmode=require"
    assert s.SQLALCHEMY_DATABASE_URL.startswith("postgresql+psycopg2://")
