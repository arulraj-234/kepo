import hashlib
import hmac
import time
from datetime import datetime, timedelta, timezone
from typing import Any
import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.core.config import get_settings

bearer_scheme = HTTPBearer(auto_error=False)

# Short TTL cache so authenticated requests don't pay a cross-region Postgres roundtrip on every click.
# Invalidated immediately on logout-all, password change/reset, and account deletion.
_TV_CACHE: dict[str, tuple[int, float]] = {}
_TV_CACHE_TTL_SEC = 30.0


def invalidate_token_version(user_id: str) -> None:
    _TV_CACHE.pop(str(user_id), None)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _verify_werkzeug_hash(password: str, pwhash: str) -> bool:
    """Verify legacy Flask/Werkzeug scrypt or pbkdf2:sha256 hashes from v1 TiDB."""
    try:
        method, salt, digest = pwhash.split("$", 2)
    except ValueError:
        return False

    if method.startswith("scrypt:"):
        try:
            _, n_s, r_s, p_s = method.split(":")
            derived = hashlib.scrypt(
                password.encode("utf-8"),
                salt=salt.encode("utf-8"),
                n=int(n_s),
                r=int(r_s),
                p=int(p_s),
                dklen=len(bytes.fromhex(digest)),
            )
            return hmac.compare_digest(derived.hex(), digest)
        except Exception:
            return False

    if method.startswith("pbkdf2:sha256:"):
        try:
            iters = int(method.split(":")[2])
            derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iters)
            return hmac.compare_digest(derived.hex(), digest)
        except Exception:
            return False

    return False


def verify_password(password: str, password_hash: str) -> bool:
    if password_hash.startswith(("scrypt:", "pbkdf2:")):
        return _verify_werkzeug_hash(password, password_hash)
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user_id: str, email: str, role: str, token_version: int = 0) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "email": email,
        "role": role,
        "tv": int(token_version or 0),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=settings.jwt_expire_days)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )


async def _verify_token_version(payload: dict[str, Any]) -> None:
    """Reject revoked tokens when `users.token_version` exists (cached 30s for snappy navigation)."""
    uid = str(payload.get("sub") or "")
    if not uid:
        return
    now = time.monotonic()
    cached = _TV_CACHE.get(uid)
    if cached and (now - cached[1]) < _TV_CACHE_TTL_SEC:
        db_tv = cached[0]
    else:
        from app.core.db import get_pool
        pool = get_pool()
        if not pool:
            return
        try:
            async with pool.acquire() as conn:
                raw_tv = await conn.fetchval(
                    "SELECT token_version FROM users WHERE id = $1::uuid",
                    uid,
                )
        except Exception:
            return
        if raw_tv is None:
            return
        db_tv = int(raw_tv)
        if len(_TV_CACHE) > 2000:
            _TV_CACHE.clear()
        _TV_CACHE[uid] = (db_tv, now)

    if int(payload.get("tv", 0)) < db_tv:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired — please sign in again",
        )


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, Any]:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    payload = decode_token(credentials.credentials)
    await _verify_token_version(payload)
    return payload


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, Any] | None:
    if not credentials or not credentials.credentials:
        return None
    try:
        return decode_token(credentials.credentials)
    except HTTPException:
        return None
