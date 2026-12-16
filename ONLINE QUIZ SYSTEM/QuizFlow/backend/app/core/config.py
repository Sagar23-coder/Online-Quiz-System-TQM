"""
QuizFlow Core Application Settings.
Supports loading from environment variables, .env file, and defaults.
"""
import json
import os
import secrets
from pathlib import Path
from typing import List, Optional

from dotenv import load_dotenv

# Find .env relative to this file or working directory
BASE_DIR = Path(__file__).resolve().parent.parent.parent
env_path = BASE_DIR / ".env"
if env_path.exists():
    load_dotenv(dotenv_path=env_path)
else:
    load_dotenv()


def get_network_ip() -> str:
    """Get the machine's primary local network IP address."""
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 1))
        ip = s.getsockname()[0]
    except Exception:
        try:
            import socket
            ip = socket.gethostbyname(socket.gethostname())
        except Exception:
            ip = "127.0.0.1"
    finally:
        s.close()
    return ip


class Settings:
    PROJECT_NAME: str = os.getenv("PROJECT_NAME", "QuizFlow")
    API_V1_STR: str = os.getenv("API_V1_STR", "/api/v1")
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")
    DEBUG: bool = os.getenv("DEBUG", "False").lower() in ("true", "1", "yes")

    # Public Quiz Web Base URL for Shareable Student Links (Accessible on Any System)
    _public_base_url_env: str = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")

    @property
    def PUBLIC_BASE_URL(self) -> str:
        if self._public_base_url_env and "localhost" not in self._public_base_url_env and "127.0.0.1" not in self._public_base_url_env:
            return self._public_base_url_env
        render_url = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
        if render_url:
            return render_url
        port = os.getenv("PORT", "8000")
        return f"http://{get_network_ip()}:{port}"

    def get_public_base_url(self, request_base_url: Optional[str] = None) -> str:
        """Resolve share URL without trusting an arbitrary unvalidated Host header."""
        if self._public_base_url_env and "localhost" not in self._public_base_url_env and "127.0.0.1" not in self._public_base_url_env:
            return self._public_base_url_env
        render_url = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
        if render_url:
            return render_url
        if request_base_url:
            # The local launcher chooses an available port (8765-8794). Use the
            # actual request origin, including 127.0.0.1 and its real port;
            # falling back to PUBLIC_BASE_URL otherwise produced dead :8000 links.
            from urllib.parse import urlsplit
            import ipaddress
            clean = request_base_url.strip().rstrip("/")
            try:
                parsed = urlsplit(clean)
                host = (parsed.hostname or "").lower()
                if parsed.scheme not in ("http", "https") or parsed.username or parsed.password:
                    raise ValueError("Invalid request origin")
                ip = None
                try:
                    ip = ipaddress.ip_address(host)
                except ValueError:
                    pass
                is_local_host = host in {"localhost", "testserver"} or (ip is not None and not ip.is_global)
                allowed_hosts = {h.strip().lower() for h in os.getenv("TRUSTED_HOSTS", "").split(",") if h.strip()}
                # Public production origins must be explicitly configured.
                if (self.ENVIRONMENT.lower() in {"production", "prod"} and not host in allowed_hosts):
                    raise ValueError("Set PUBLIC_BASE_URL or TRUSTED_HOSTS in production")
                if not is_local_host and host not in allowed_hosts:
                    raise ValueError("Untrusted request host")
                if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
                    raise ValueError("Unexpected origin path")
                if parsed.scheme == 'http' and (host.endswith('.onrender.com') or self.ENVIRONMENT.lower() in {'production', 'prod'}):
                    clean = 'https://' + parsed.netloc
                return clean
            except (ValueError, TypeError):
                from fastapi import HTTPException
                raise HTTPException(status_code=400, detail="Invalid request host. Configure PUBLIC_BASE_URL.")
        return self.PUBLIC_BASE_URL

    # Security
    SECRET_KEY: str = os.getenv("SECRET_KEY") or secrets.token_urlsafe(32)
    ALGORITHM: str = "HS256"  # Don't permit accidental algorithm weakening via environment
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "480"))

    # Database
    DATABASE_URL: str = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'quizflow.db'}")

    @property
    def SQLALCHEMY_DATABASE_URL(self) -> str:
        """
        Normalize DATABASE_URL for SQLAlchemy 2.0.
        Converts 'postgres://' or 'postgresql://' prefixes to 'postgresql+psycopg2://'
        for PostgreSQL connections from Render/Neon/Supabase.
        """
        url = self.DATABASE_URL
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+psycopg2://", 1)
        elif url.startswith("postgresql://") and not url.startswith("postgresql+"):
            url = url.replace("postgresql://", "postgresql+psycopg2://", 1)
        return url

    # Bootstrap Admin
    FIRST_SUPERUSER_EMAIL: str = os.getenv("FIRST_SUPERUSER_EMAIL", "")
    FIRST_SUPERUSER_PASSWORD: str = os.getenv("FIRST_SUPERUSER_PASSWORD", "")
    FIRST_SUPERUSER_NAME: str = os.getenv("FIRST_SUPERUSER_NAME", "QuizFlow Administrator")

    # CORS
    _cors_raw: str = os.getenv(
        "BACKEND_CORS_ORIGINS",
        '["http://localhost:3000","http://localhost:8081","http://localhost:19006","http://localhost:8000"]',
    )

    @property
    def BACKEND_CORS_ORIGINS(self) -> List[str]:
        try:
            origins = json.loads(self._cors_raw)
            if isinstance(origins, list):
                return origins
            return [str(origins)]
        except Exception:
            return []


settings = Settings()
