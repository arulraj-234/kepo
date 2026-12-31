import asyncio
import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone
import asyncpg
import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.core.config import get_settings
from app.core.cache import HOME_CACHE_PREFIX, catalog_cache
from app.core.db import get_pool
from app.core.security import create_access_token, get_current_user, hash_password, invalidate_token_version, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])
_oauth_client: httpx.AsyncClient | None = None


def _get_oauth_client() -> httpx.AsyncClient:
    global _oauth_client
    if _oauth_client is None or _oauth_client.is_closed:
        _oauth_client = httpx.AsyncClient(timeout=10.0)
    return _oauth_client


async def close_oauth_client() -> None:
    global _oauth_client
    if _oauth_client is not None and not _oauth_client.is_closed:
        await _oauth_client.aclose()
    _oauth_client = None


class RegisterBody(BaseModel):
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_]+$")
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=6, max_length=128)
    first_name: str = ""
    last_name: str = ""
    role: str = Field(default="listener", pattern=r"^(listener|artist)$")


class LoginBody(BaseModel):
    login_id: str
    password: str


class OnboardingBody(BaseModel):
    genres: list[str] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=list)
    artists: list[str] = Field(default_factory=list)


class SupabaseOAuthBody(BaseModel):
    access_token: str = Field(min_length=10)


class GoogleOAuthBody(BaseModel):
    code: str = Field(min_length=4)
    redirect_uri: str = Field(min_length=10)


class UpdateProfileBody(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_]+$")
    first_name: str = Field(default="", max_length=60)
    last_name: str = Field(default="", max_length=60)
    avatar_url: str | None = Field(default=None, max_length=210000)
    streaming_quality: str = Field(default="high", pattern=r"^(auto|low|medium|high)$")


class ForgotPasswordBody(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class ResetPasswordBody(BaseModel):
    token: str = Field(min_length=16, max_length=200)
    new_password: str = Field(min_length=6, max_length=128)


class ChangePasswordBody(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


_MONOGRAM_RE = re.compile(r"^monogram:#[0-9a-fA-F]{6}$")
_DATA_IMAGE_RE = re.compile(r"^data:image/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$")


def _validate_avatar_url(val: str) -> str:
    cleaned = val.strip()
    if not cleaned:
        return ""
    if _MONOGRAM_RE.match(cleaned):
        return cleaned
    if _DATA_IMAGE_RE.match(cleaned):
        if len(cleaned) > 205000:
            raise HTTPException(status_code=413, detail="Avatar image is too large (max ~150 KB after compression)")
        return cleaned
    if cleaned.startswith("https://") or cleaned.startswith("http://"):
        return cleaned
    raise HTTPException(status_code=400, detail="Avatar must be a valid image upload, URL, or monogram badge")


def _user_dict(row) -> dict:
    return {
        "id": str(row["id"]),
        "username": row["username"],
        "email": row["email"],
        "role": row["role"],
        "first_name": row["first_name"],
        "last_name": row["last_name"],
        "avatar_url": row["avatar_url"],
        "streaming_quality": row["streaming_quality"],
        "onboarding_completed": bool(row["onboarding_completed"]),
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(body: RegisterBody):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    pw_hash = await asyncio.to_thread(hash_password, body.password)
    is_onboarded = body.role == "artist"
    async with pool.acquire() as conn:
        exists = await conn.fetchrow(
            "SELECT username, email FROM users WHERE username = $1 OR email = $2",
            body.username,
            body.email.lower(),
        )
        if exists:
            msg = "Username is already taken" if exists["username"] == body.username else "Email is already registered"
            raise HTTPException(status_code=409, detail=msg)
        try:
            row = await conn.fetchrow(
                """
                INSERT INTO users (username, email, password_hash, role, first_name, last_name, onboarding_completed)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                RETURNING id, username, email, role, first_name, last_name, avatar_url, streaming_quality, onboarding_completed
                """,
                body.username,
                body.email.lower(),
                pw_hash,
                body.role,
                body.first_name.strip(),
                body.last_name.strip(),
                is_onboarded,
            )
        except asyncpg.UniqueViolationError:
            raise HTTPException(status_code=409, detail="Username or email is already registered")
    token = create_access_token(str(row["id"]), row["email"], row["role"])
    return {"token": token, "user": _user_dict(row)}


@router.post("/login")
async def login(body: LoginBody):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, username, email, password_hash, role, first_name, last_name,
                   avatar_url, streaming_quality, onboarding_completed
            FROM users
            WHERE email = $1 OR username = $2
            """,
            body.login_id.lower(),
            body.login_id,
        )
    if not row:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not await asyncio.to_thread(verify_password, body.password, row["password_hash"]):
        # Helpful message when an OAuth-only account tries password login
        try:
            async with pool.acquire() as conn:
                provider = await conn.fetchval(
                    "SELECT auth_provider FROM users WHERE id = $1::uuid",
                    row["id"],
                )
            if provider == "google":
                raise HTTPException(
                    status_code=401,
                    detail="This account uses Google Sign-In. Continue with Google to log in.",
                )
        except HTTPException:
            raise
        except Exception:
            pass
        raise HTTPException(status_code=401, detail="Invalid credentials")
    tv = 0
    try:
        async with pool.acquire() as conn:
            tv = int(await conn.fetchval("SELECT token_version FROM users WHERE id = $1::uuid", row["id"]) or 0)
    except Exception:
        tv = 0
    token = create_access_token(str(row["id"]), row["email"], row["role"], tv)
    return {"token": token, "user": _user_dict(row)}


async def _find_or_create_oauth_user(
    email: str,
    first_name: str = "",
    last_name: str = "",
    avatar_url: str = "",
):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, username, email, role, first_name, last_name,
                   avatar_url, streaming_quality, onboarding_completed
            FROM users WHERE email = $1
            """,
            email,
        )
        if not row:
            raw_base = re.sub(r"[^A-Za-z0-9_]", "", email.split("@")[0])[:20] or "listener"
            if len(raw_base) < 3:
                raw_base = f"user_{raw_base}"
            username = raw_base
            taken = await conn.fetchval("SELECT 1 FROM users WHERE username = $1", username)
            if taken:
                username = f"{raw_base[:22]}_{secrets.token_hex(3)}"

            pw_hash = await asyncio.to_thread(hash_password, secrets.token_urlsafe(32))
            row = await conn.fetchrow(
                """
                INSERT INTO users (username, email, password_hash, role, first_name, last_name, avatar_url, onboarding_completed)
                VALUES ($1, $2, $3, 'listener', $4, $5, $6, FALSE)
                RETURNING id, username, email, role, first_name, last_name, avatar_url, streaming_quality, onboarding_completed
                """,
                username,
                email,
                pw_hash,
                first_name,
                last_name,
                avatar_url,
            )
            try:
                await conn.execute(
                    "UPDATE users SET auth_provider = 'google' WHERE id = $1::uuid",
                    row["id"],
                )
            except Exception:
                pass
    return row


@router.post("/oauth/google")
async def oauth_google(body: GoogleOAuthBody):
    """Exchange a Google OAuth authorization code directly and issue a Kepo JWT."""
    settings = get_settings()
    if not settings.google_client_id or not settings.google_client_secret:
        raise HTTPException(status_code=503, detail="Direct Google OAuth is not configured on this server")

    try:
        client = _get_oauth_client()
        token_resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": body.code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": body.redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Google sign-in code is invalid or expired")
        access_token = token_resp.json().get("access_token")
        if not access_token:
            raise HTTPException(status_code=401, detail="Google did not return an access token")

        info_resp = await client.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if info_resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Failed to fetch Google user profile")
        info = info_resp.json()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Could not communicate with Google OAuth")

    email = (info.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="Google account did not provide an email")

    row = await _find_or_create_oauth_user(
        email=email,
        first_name=str(info.get("given_name") or "").strip(),
        last_name=str(info.get("family_name") or "").strip(),
        avatar_url=str(info.get("picture") or ""),
    )
    token = create_access_token(str(row["id"]), row["email"], row["role"])
    return {"token": token, "user": _user_dict(row)}


@router.post("/oauth/supabase")
async def oauth_supabase(body: SupabaseOAuthBody):
    """Verify a Supabase Auth access token and issue a Kepo JWT."""
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_publishable_key:
        raise HTTPException(status_code=503, detail="OAuth is not configured on this server")

    try:
        client = _get_oauth_client()
        resp = await client.get(
            f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {body.access_token}",
                "apikey": settings.supabase_publishable_key,
            },
        )
    except Exception:
        raise HTTPException(status_code=502, detail="Could not verify sign-in with Supabase")

    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired OAuth token")

    supa_user = resp.json()
    email = (supa_user.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="OAuth provider did not return an email address")

    meta = supa_user.get("user_metadata") or {}
    full_name = str(meta.get("full_name") or meta.get("name") or "").strip()
    parts = full_name.split(" ", 1) if full_name else ["", ""]
    row = await _find_or_create_oauth_user(
        email=email,
        first_name=parts[0],
        last_name=parts[1] if len(parts) > 1 else "",
        avatar_url=str(meta.get("avatar_url") or meta.get("picture") or ""),
    )
    token = create_access_token(str(row["id"]), row["email"], row["role"])
    return {"token": token, "user": _user_dict(row)}


@router.get("/me")
async def me(current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, username, email, role, first_name, last_name,
                   avatar_url, streaming_quality, onboarding_completed
            FROM users WHERE id = $1::uuid
            """,
            current_user["sub"],
        )
    if not row:
        raise HTTPException(status_code=404, detail="User not found")
    return {"user": _user_dict(row)}


@router.patch("/me")
async def update_profile(body: UpdateProfileBody, current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    uid = current_user["sub"]
    avatar_val = _validate_avatar_url(body.avatar_url) if body.avatar_url is not None else None
    async with pool.acquire() as conn:
        if body.username is not None:
            taken = await conn.fetchval(
                "SELECT 1 FROM users WHERE username = $1 AND id <> $2::uuid",
                body.username,
                uid,
            )
            if taken:
                raise HTTPException(status_code=409, detail="Username is already taken")
        row = await conn.fetchrow(
            """
            UPDATE users
            SET username = COALESCE($1, username),
                first_name = $2,
                last_name = $3,
                avatar_url = COALESCE($4, avatar_url),
                streaming_quality = $5,
                updated_at = now()
            WHERE id = $6::uuid
            RETURNING id, username, email, role, first_name, last_name,
                      avatar_url, streaming_quality, onboarding_completed
            """,
            body.username,
            body.first_name.strip(),
            body.last_name.strip(),
            avatar_val,
            body.streaming_quality,
            uid,
        )
        if not row:
            raise HTTPException(status_code=404, detail="User not found")
        await conn.execute("DELETE FROM catalog_cache WHERE cache_key LIKE $1", f"{HOME_CACHE_PREFIX}:{uid}:%")
    catalog_cache.delete_prefix(f"{HOME_CACHE_PREFIX}:{uid}:")
    catalog_cache.delete(f"tastes:{uid}")
    return {"user": _user_dict(row)}


@router.post("/logout-all")
async def logout_all_devices(current_user: dict = Depends(get_current_user)):
    """Increment `token_version` to revoke every older JWT and issue a fresh token for this device."""
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    uid = current_user["sub"]
    try:
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                UPDATE users
                SET token_version = COALESCE(token_version, 0) + 1, updated_at = now()
                WHERE id = $1::uuid
                RETURNING id, email, role, token_version
                """,
                uid,
            )
    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Run v2/api/sql/004_auth_profile.sql on Supabase to enable multi-device sign-out.",
        )
    if not row:
        raise HTTPException(status_code=404, detail="User not found")
    invalidate_token_version(uid)
    fresh = create_access_token(str(row["id"]), row["email"], row["role"], int(row["token_version"]))
    return {"success": True, "token": fresh}


@router.post("/forgot-password")
async def forgot_password(body: ForgotPasswordBody):
    settings = get_settings()
    if not settings.resend_api_key:
        raise HTTPException(
            status_code=503,
            detail="Password reset emails aren't configured yet (missing RESEND_API_KEY).",
        )
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    email = body.email.strip().lower()
    async with pool.acquire() as conn:
        user = await conn.fetchrow("SELECT id, email FROM users WHERE email = $1", email)
        if user:
            raw_token = secrets.token_urlsafe(32)
            token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
            expires = datetime.now(timezone.utc) + timedelta(hours=1)
            await conn.execute(
                """
                INSERT INTO password_resets (user_id, token_hash, expires_at)
                VALUES ($1::uuid, $2, $3)
                """,
                user["id"],
                token_hash,
                expires,
            )
            reset_url = f"{settings.app_base_url.rstrip('/')}/login?reset={raw_token}"
            try:
                client = _get_oauth_client()
                await client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {settings.resend_api_key}"},
                    json={
                        "from": settings.resend_from_email,
                        "to": [user["email"]],
                        "subject": "Reset your Kepo password",
                        "text": f"Reset your Kepo password (expires in 1 hour): {reset_url}",
                    },
                )
            except Exception:
                raise HTTPException(status_code=502, detail="Could not send reset email right now.")
    return {"success": True, "message": "If an account exists for that email, a reset link has been sent."}


@router.post("/reset-password")
async def reset_password(body: ResetPasswordBody):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    token_hash = hashlib.sha256(body.token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, user_id, expires_at, used_at
            FROM password_resets
            WHERE token_hash = $1
            """,
            token_hash,
        )
        if not row or row["used_at"] is not None or row["expires_at"] < now:
            raise HTTPException(status_code=400, detail="Reset link is invalid or expired")
        new_hash = await asyncio.to_thread(hash_password, body.new_password)
        async with conn.transaction():
            await conn.execute(
                """
                UPDATE users
                SET password_hash = $1, token_version = COALESCE(token_version, 0) + 1, updated_at = now()
                WHERE id = $2::uuid
                """,
                new_hash,
                row["user_id"],
            )
            await conn.execute(
                "UPDATE password_resets SET used_at = now() WHERE id = $1",
                row["id"],
            )
    invalidate_token_version(str(row["user_id"]))
    return {"success": True}


@router.post("/change-password")
async def change_password(body: ChangePasswordBody, current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    uid = current_user["sub"]
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT password_hash FROM users WHERE id = $1::uuid", uid)
        if not row:
            raise HTTPException(status_code=404, detail="User not found")
        if not await asyncio.to_thread(verify_password, body.current_password, row["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect")
        new_hash = await asyncio.to_thread(hash_password, body.new_password)
        await conn.execute(
            "UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2::uuid",
            new_hash,
            uid,
        )
    return {"success": True}


@router.delete("/me")
async def delete_account(current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    uid = current_user["sub"]
    async with pool.acquire() as conn:
        await conn.execute("DELETE FROM catalog_cache WHERE cache_key LIKE $1", f"{HOME_CACHE_PREFIX}:{uid}:%")
        await conn.execute("DELETE FROM users WHERE id = $1::uuid", uid)
    catalog_cache.delete_prefix(f"{HOME_CACHE_PREFIX}:{uid}:")
    catalog_cache.delete(f"tastes:{uid}")
    invalidate_token_version(uid)
    return {"deleted": True}


@router.post("/onboarding")
async def complete_onboarding(body: OnboardingBody, current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    uid = current_user["sub"]
    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("DELETE FROM user_preferences WHERE user_id = $1::uuid", uid)
            rows = (
                [(uid, "genre", g) for g in body.genres if g.strip()]
                + [(uid, "language", lang) for lang in body.languages if lang.strip()]
                + [(uid, "artist", a) for a in body.artists if a.strip()]
            )
            if rows:
                await conn.executemany(
                    """
                    INSERT INTO user_preferences (user_id, pref_type, pref_value)
                    VALUES ($1::uuid, $2, $3)
                    ON CONFLICT DO NOTHING
                    """,
                    rows,
                )
            await conn.execute(
                "UPDATE users SET onboarding_completed = TRUE, updated_at = now() WHERE id = $1::uuid",
                uid,
            )
            await conn.execute("DELETE FROM catalog_cache WHERE cache_key LIKE $1", f"{HOME_CACHE_PREFIX}:{uid}:%")
    catalog_cache.delete_prefix(f"{HOME_CACHE_PREFIX}:{uid}:")
    catalog_cache.delete(f"tastes:{uid}")
    return {"success": True}
