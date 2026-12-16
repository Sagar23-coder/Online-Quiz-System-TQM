"""
Security utilities: Password hashing, verification, and JWT operations.
"""
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt

from .config import settings

# Attempt Argon2 hashing, with PBKDF2-SHA256 fallback for portability
try:
    from argon2 import PasswordHasher
    from argon2.exceptions import VerificationError, VerifyMismatchError
    _hasher = PasswordHasher()
    _USE_ARGON2 = True
except ImportError:
    _hasher = None
    _USE_ARGON2 = False


def validate_password_complexity(password: str) -> tuple[bool, str]:
    """
    Validate password complexity requirements:
    - Minimum 8 characters
    - At least one letter
    - At least one digit or special character
    """
    if not password or len(password) < 8:
        return False, "Password must be at least 8 characters long."
    import re
    if not re.search(r"[A-Za-z]", password):
        return False, "Password must contain at least one letter."
    if not re.search(r"[0-9!@#$%^&*(),.?\":{}|<>]", password):
        return False, "Password must contain at least one digit or special character."
    return True, ""


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plain password against the stored hash."""
    if not plain_password or not hashed_password:
        return False

    if hashed_password.startswith("$argon2"):
        if _USE_ARGON2:
            try:
                return _hasher.verify(hashed_password, plain_password)
            except (VerifyMismatchError, VerificationError):
                return False
            except Exception:
                return False
        return False

    # PBKDF2 fallback format: pbkdf2_sha256$iterations$salt$hash
    if hashed_password.startswith("pbkdf2_sha256$"):
        import hashlib
        try:
            _, iter_str, salt, target_hash = hashed_password.split("$", 3)
            iterations = int(iter_str)
            computed = hashlib.pbkdf2_hmac(
                "sha256",
                plain_password.encode("utf-8"),
                salt.encode("utf-8"),
                iterations,
            ).hex()
            import hmac
            return hmac.compare_digest(computed, target_hash)
        except Exception:
            return False

    return False


def get_password_hash(password: str) -> str:
    """Generate a secure cryptographic hash for the given password."""
    if _USE_ARGON2:
        return _hasher.hash(password)

    import hashlib
    import secrets
    salt = secrets.token_hex(16)
    iterations = 100_000
    hashed = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        iterations,
    ).hex()
    return f"pbkdf2_sha256${iterations}${salt}${hashed}"


def create_access_token(
    subject: str,
    role: str,
    email: str,
    name: str,
    expires_delta: Optional[timedelta] = None,
    password_hash: Optional[str] = None,
) -> str:
    """Create a signed JWT access token containing subject and user claims."""
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)

    to_encode: Dict[str, Any] = {
        "sub": str(subject),
        "role": role,
        "email": email,
        "name": name,
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    if password_hash is not None:
        to_encode["av"] = password_auth_version(password_hash)
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def password_auth_version(password_hash: str) -> str:
    """Bind each token to current password hash, revoking old tokens on password change."""
    import hashlib
    import hmac
    return hmac.new(
        settings.SECRET_KEY.encode('utf-8'), password_hash.encode('utf-8'), hashlib.sha256
    ).hexdigest()


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    """Decode and validate a JWT access token."""
    try:
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=[settings.ALGORITHM],
            options={"require": ["sub", "exp", "iat"]},
        )
        return payload
    except (jwt.PyJWTError, Exception):
        return None
