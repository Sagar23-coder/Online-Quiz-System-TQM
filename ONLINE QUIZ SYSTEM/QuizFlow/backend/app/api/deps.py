"""
API Dependencies for Database Sessions, Authentication, and Multi-Role Authorization.
"""
from typing import Generator, Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.security import decode_access_token, password_auth_version
from app.database.session import SessionLocal
from app.models.user import User, UserRole

security_scheme = HTTPBearer(auto_error=False)


def get_db() -> Generator[Session, None, None]:
    """Yield a database session and safely close it."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_current_user(
    token_auth: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Validate bearer token and return authenticated user."""
    if not token_auth:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_access_token(token_auth.credentials)
    if not payload or "sub" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        user_id = int(payload["sub"])
        if user_id <= 0:
            raise ValueError("Non-positive subject")
    except (ValueError, TypeError, OverflowError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid access token subject.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User associated with this token no longer exists.",
        )
    import hmac
    if not hmac.compare_digest(str(payload.get('av', '')), password_auth_version(user.hashed_password)):
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been suspended or deactivated. Please contact an administrator.",
        )

    return user


def get_optional_current_user(
    token_auth: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """Safely return the current user if a valid bearer token is present, or None if anonymous."""
    if not token_auth:
        return None
    try:
        payload = decode_access_token(token_auth.credentials)
        if not payload or "sub" not in payload:
            return None
        user_id = int(payload["sub"])
        user = db.query(User).filter(User.id == user_id, User.is_active == True).first()  # noqa: E712
        if not user:
            return None
        import hmac
        if not hmac.compare_digest(str(payload.get('av', '')), password_auth_version(user.hashed_password)):
            return None
        return user
    except Exception:
        return None


def get_current_admin(
    current_user: User = Depends(get_current_user),
) -> User:
    """Ensure that the authenticated user possesses administrative privileges."""
    if current_user.role != UserRole.ADMIN.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrative privileges required to access this resource.",
        )
    return current_user


def get_current_organizer(
    current_user: User = Depends(get_current_user),
) -> User:
    """Ensure that the authenticated user is an Organizer or Admin."""
    if current_user.role not in (UserRole.ORGANIZER.value, UserRole.ADMIN.value):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organizer privileges required to access this resource.",
        )
    return current_user


def get_current_participant(
    current_user: User = Depends(get_current_user),
) -> User:
    """Ensure that the authenticated user is a Participant (or legacy Student)."""
    if current_user.role not in (UserRole.PARTICIPANT.value, UserRole.STUDENT.value):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Participant privileges required to access this resource.",
        )
    return current_user


# Backward compatibility alias
get_current_student = get_current_participant
