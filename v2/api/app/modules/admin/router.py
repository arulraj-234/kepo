"""
General Admin & Platform router for Kepo.
Includes only health, media uploads, issues, originals songs, platform stats,
users management, and product roadmap.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse

from app.core.db import get_pool
from app.core.security import get_current_user, get_optional_user

router = APIRouter(tags=["admin"])

_START_TIME = datetime.now(timezone.utc)
_ADMIN_TABLES_READY = False

_DATA_ROOT = Path(__file__).resolve().parents[3] / "uploads"
_SONGS_DIR = _DATA_ROOT / "songs"
_IMAGES_DIR = _DATA_ROOT / "images"
_AVATARS_DIR = _DATA_ROOT / "avatars"

_ALLOWED_AUDIO_EXTS = {".mp3", ".m4a", ".aac", ".ogg", ".wav", ".flac", ".webm"}
_ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
_ALLOWED_ROADMAP_STATUSES = {"planned", "in_progress", "completed", "shipped", "cancelled"}
_MAX_AUDIO_BYTES = 25 * 1024 * 1024
_MAX_IMAGE_BYTES = 5 * 1024 * 1024

for _d in (_SONGS_DIR, _IMAGES_DIR, _AVATARS_DIR):
    _d.mkdir(parents=True, exist_ok=True)


async def _parse_json_body(request: Request) -> dict:
    try:
        data = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid JSON payload")
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Expected JSON object")
    return data


async def _save_upload_file(upload: UploadFile, target_dir: Path, allowed_exts: set[str], max_bytes: int, fallback: str) -> str:
    safe_name = _safe_filename(upload.filename or fallback, fallback)
    ext = Path(safe_name).suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(status_code=400, detail=f"Unsupported file type: {ext or 'unknown'}")
    filename = f"{uuid.uuid4().hex[:10]}_{safe_name}"
    dest = target_dir / filename
    total = 0
    try:
        with dest.open("wb") as out:
            while True:
                chunk = await upload.read(64 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise HTTPException(status_code=413, detail=f"File exceeds {max_bytes // (1024 * 1024)}MB limit")
                await asyncio.to_thread(out.write, chunk)
    except HTTPException:
        dest.unlink(missing_ok=True)
        raise
    return filename


def _remove_upload_url(url: str | None) -> None:
    if not url:
        return
    if url.startswith("/api/uploads/images/"):
        (_IMAGES_DIR / os.path.basename(url)).unlink(missing_ok=True)
    elif url.startswith("/api/uploads/avatars/"):
        (_AVATARS_DIR / os.path.basename(url)).unlink(missing_ok=True)
    elif url.startswith("/api/uploads/"):
        (_SONGS_DIR / os.path.basename(url)).unlink(missing_ok=True)


def _safe_filename(name: str, fallback: str = "file.bin") -> str:
    base = os.path.basename(name or fallback)
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned[:180] or fallback


def _is_uuid(val: str) -> bool:
    try:
        uuid.UUID(str(val))
        return True
    except (ValueError, TypeError):
        return False


async def _ensure_admin_tables(conn) -> None:
    global _ADMIN_TABLES_READY
    if _ADMIN_TABLES_READY:
        return

    ddl = [
        """
        CREATE TABLE IF NOT EXISTS public.issues (
            issue_id BIGSERIAL PRIMARY KEY,
            user_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
            description TEXT NOT NULL,
            error_log TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS public.roadmap_features (
            feature_id BIGSERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'planned',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """,
        "ALTER TABLE public.issues ENABLE ROW LEVEL SECURITY",
        "ALTER TABLE public.roadmap_features ENABLE ROW LEVEL SECURITY",
    ]
    for stmt in ddl:
        await conn.execute(stmt)
    _ADMIN_TABLES_READY = True


async def _require_pool():
    pool = get_pool()
    if not pool:
        raise HTTPException(status_code=503, detail="Database not configured")
    return pool


async def _require_admin(current_user: dict = Depends(get_current_user)) -> dict:
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user


async def _resolve_user_uuid(conn, user_ref: str | None) -> str | None:
    if not user_ref:
        return None
    s = str(user_ref).strip()
    if not s or s == "0":
        return None
    if _is_uuid(s):
        return s
    if s.isdigit():
        row = await conn.fetchrow("SELECT id FROM users WHERE legacy_user_id = $1", int(s))
        return str(row["id"]) if row else None
    return None

# ── Health ───────────────────────────────────────────────────────────────────

@router.get("/health")
async def legacy_health():
    pool = get_pool()
    db_status = "disconnected"
    if pool:
        try:
            async with pool.acquire() as conn:
                await conn.fetchval("SELECT 1")
                db_status = "connected"
        except Exception:
            db_status = "disconnected"

    uptime_secs = int((datetime.now(timezone.utc) - _START_TIME).total_seconds())
    h, rem = divmod(uptime_secs, 3600)
    m, s = divmod(rem, 60)
    return {
        "status": "healthy" if db_status == "connected" else "degraded",
        "database": db_status,
        "uptime": f"{h}h {m}m {s}s",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }



# ── Static Uploads ───────────────────────────────────────────────────────────

def _serve_dir_file(directory: Path, filename: str):
    target = directory / os.path.basename(filename)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(target)


@router.get("/uploads/avatars/{filename}")
async def serve_avatar(filename: str):
    return _serve_dir_file(_AVATARS_DIR, filename)


@router.get("/uploads/images/{filename}")
async def serve_image(filename: str):
    return _serve_dir_file(_IMAGES_DIR, filename)


@router.get("/uploads/{filename}")
async def serve_song_audio(filename: str):
    return _serve_dir_file(_SONGS_DIR, filename)



# ── Issues ───────────────────────────────────────────────────────────────────

@router.get("/issues")
@router.get("/issues/")
async def list_issues(_admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        rows = await conn.fetch(
            """
            SELECT i.issue_id, i.description, i.error_log, i.status, i.created_at,
                   u.username, u.email
            FROM issues i
            LEFT JOIN users u ON i.user_id = u.id
            ORDER BY i.created_at DESC
            """
        )
    return {
        "issues": [
            {**dict(r), "created_at": str(r["created_at"]) if r["created_at"] else ""}
            for r in rows
        ]
    }


@router.post("/issues")
@router.post("/issues/")
async def create_issue(request: Request, current_user: dict | None = Depends(get_optional_user)):
    body = await _parse_json_body(request)
    desc = str(body.get("description") or "").strip()[:2000]
    if not desc:
        return JSONResponse({"error": "Description is required"}, status_code=400)
    error_log = str(body.get("error_log") or "")[:5000]
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        uid = current_user["sub"] if current_user else None
        iid = await conn.fetchval(
            "INSERT INTO issues (user_id, description, error_log, status) VALUES ($1::uuid, $2, $3, 'open') RETURNING issue_id",
            uid, desc, error_log,
        )
    return JSONResponse({"success": True, "issue_id": iid}, status_code=201)


@router.put("/issues/{issue_id}/resolve")
async def resolve_issue(issue_id: int, request: Request, _admin: dict = Depends(_require_admin)):
    body = await _parse_json_body(request)
    new_status = str(body.get("status") or "resolved").strip()
    if new_status not in ("open", "resolved"):
        new_status = "resolved"
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        await conn.execute("UPDATE issues SET status = $1 WHERE issue_id = $2", new_status, issue_id)
    return {"success": True, "status": new_status}



# ── Songs & Platform Stats ───────────────────────────────────────────────────

@router.get("/songs")
async def legacy_list_songs():
    pool = await _require_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT o.id AS song_id, o.title, o.genre, o.duration_sec AS duration,
                   o.cover_url AS cover_image_url, o.audio_url AS file_url,
                   o.play_count, u.username AS artist_name
            FROM originals_tracks o
            LEFT JOIN users u ON u.id = o.artist_user_id
            ORDER BY o.created_at DESC
            """
        )
    return {"songs": [{**dict(r), "song_id": str(r["song_id"])} for r in rows]}


@router.post("/songs")
async def legacy_upload_song(
    audio_file: UploadFile = File(...),
    title: str = Form(""),
    artist_name: str = Form(""),
    genre: str = Form(""),
    user_id: str = Form(""),
    cover_image_file: UploadFile | None = File(None),
    _admin: dict = Depends(_require_admin),
):
    audio_name = await _save_upload_file(audio_file, _SONGS_DIR, _ALLOWED_AUDIO_EXTS, _MAX_AUDIO_BYTES, "track.mp3")

    cover_url = ""
    if cover_image_file and cover_image_file.filename:
        cov_name = await _save_upload_file(cover_image_file, _IMAGES_DIR, _ALLOWED_IMAGE_EXTS, _MAX_IMAGE_BYTES, "cover.jpg")
        cover_url = f"/api/uploads/images/{cov_name}"

    pool = await _require_pool()
    async with pool.acquire() as conn:
        owner = await _resolve_user_uuid(conn, user_id) or _admin["sub"]
        song_id = await conn.fetchval(
            """
            INSERT INTO originals_tracks (artist_user_id, title, album_name, genre, cover_url, audio_url)
            VALUES ($1::uuid, $2, $3, $4, $5, $6)
            RETURNING id
            """,
            owner,
            (title or Path(audio_name).stem).strip(),
            artist_name.strip(),
            genre.strip(),
            cover_url,
            f"/api/uploads/{audio_name}",
        )
    return JSONResponse({"success": True, "song_id": str(song_id)}, status_code=201)


@router.put("/songs/{song_id}")
async def legacy_update_song(
    song_id: str,
    title: str = Form(""),
    artist_name: str = Form(""),
    genre: str = Form(""),
    cover_image_file: UploadFile | None = File(None),
    _admin: dict = Depends(_require_admin),
):
    if not _is_uuid(song_id):
        raise HTTPException(status_code=404, detail="Song not found")
    pool = await _require_pool()
    async with pool.acquire() as conn:
        existing = await conn.fetchrow("SELECT cover_url FROM originals_tracks WHERE id = $1::uuid", song_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Song not found")
        old_cover = existing["cover_url"]
        cover_url = old_cover
        if cover_image_file and cover_image_file.filename:
            cov_name = await _save_upload_file(cover_image_file, _IMAGES_DIR, _ALLOWED_IMAGE_EXTS, _MAX_IMAGE_BYTES, "cover.jpg")
            cover_url = f"/api/uploads/images/{cov_name}"
        await conn.execute(
            """
            UPDATE originals_tracks
            SET title = COALESCE(NULLIF($1, ''), title),
                album_name = COALESCE(NULLIF($2, ''), album_name),
                genre = $3,
                cover_url = $4,
                updated_at = now()
            WHERE id = $5::uuid
            """,
            title.strip(), artist_name.strip(), genre.strip(), cover_url, song_id,
        )
    if cover_url != old_cover:
        _remove_upload_url(old_cover)
    return {"success": True}


@router.delete("/songs/{song_id}")
async def legacy_delete_song(song_id: str, _admin: dict = Depends(_require_admin)):
    if not _is_uuid(song_id):
        raise HTTPException(status_code=404, detail="Song not found")
    pool = await _require_pool()
    async with pool.acquire() as conn:
        deleted = await conn.fetchrow(
            "DELETE FROM originals_tracks WHERE id = $1::uuid RETURNING audio_url, cover_url",
            song_id,
        )
    if deleted:
        _remove_upload_url(deleted["audio_url"])
        _remove_upload_url(deleted["cover_url"])
    return {"success": True}


@router.get("/stats/platform")
async def legacy_platform_stats(_admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        counts = await conn.fetchrow(
            """
            SELECT
                (SELECT COUNT(*)::int FROM users) AS total_users,
                (SELECT COUNT(*)::int FROM originals_tracks) AS total_songs,
                (SELECT COUNT(*)::int FROM streams) AS total_streams,
                (SELECT COUNT(*)::int FROM streams WHERE streamed_at >= CURRENT_DATE) AS streams_today,
                (SELECT COUNT(*)::int FROM streams WHERE streamed_at >= now() - interval '7 days') AS streams_this_week,
                (SELECT COUNT(*)::int FROM users WHERE created_at >= now() - interval '7 days') AS new_users_this_week
            """
        )
        popular = await conn.fetchrow(
            """
            SELECT MAX(title) AS title, COUNT(*)::int AS plays
            FROM streams WHERE title <> ''
            GROUP BY source, external_id
            ORDER BY plays DESC LIMIT 1
            """
        )
        daily = await conn.fetch(
            """
            SELECT TO_CHAR(streamed_at::date, 'YYYY-MM-DD') AS stream_date, COUNT(*)::int AS daily_streams
            FROM streams
            WHERE streamed_at >= now() - interval '30 days'
            GROUP BY streamed_at::date
            ORDER BY streamed_at::date ASC
            """
        )
        top_artists = await conn.fetch(
            """
            SELECT artist_names AS artist_name, COUNT(*)::int AS total_plays
            FROM streams WHERE artist_names <> ''
            GROUP BY artist_names
            ORDER BY total_plays DESC LIMIT 8
            """
        )
        roles = await conn.fetch(
            "SELECT role, COUNT(*)::int AS count FROM users GROUP BY role ORDER BY count DESC"
        )
    return {
        "stats": {
            **dict(counts),
            "most_popular_song": popular["title"] if popular else None,
            "most_popular_song_plays": popular["plays"] if popular else 0,
        },
        "daily_streams": [dict(r) for r in daily],
        "top_artists": [dict(r) for r in top_artists],
        "role_distribution": [dict(r) for r in roles],
    }


# ── Admin Routes ─────────────────────────────────────────────────────────────

@router.get("/admin/stats")
async def admin_stats(_admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT
                (SELECT COUNT(*)::int FROM users) AS users,
                (SELECT COUNT(*)::int FROM originals_tracks) AS songs,
                (SELECT COUNT(*)::int FROM streams) AS streams
            """
        )
    return {**dict(row), "status": "Healthy"}


@router.get("/admin/users")
async def admin_users(_admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT id AS user_id, legacy_user_id, username, email, first_name, last_name, role, created_at
            FROM users ORDER BY created_at DESC
            """
        )
    return {
        "users": [
            {**dict(r), "user_id": str(r["user_id"]), "created_at": str(r["created_at"]) if r["created_at"] else ""}
            for r in rows
        ]
    }


@router.delete("/admin/users/{user_id}")
async def admin_delete_user(user_id: str, _admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        uid = await _resolve_user_uuid(conn, user_id)
        if not uid:
            raise HTTPException(status_code=404, detail="User not found")
        if uid == _admin.get("sub"):
            raise HTTPException(status_code=400, detail="Cannot delete your own admin account")
        await conn.execute("DELETE FROM users WHERE id = $1::uuid", uid)
    return {"message": "User deleted successfully"}


@router.get("/admin/users/{user_id}/details")
async def admin_user_details(user_id: str, _admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        uid = await _resolve_user_uuid(conn, user_id)
        if not uid:
            return JSONResponse({"error": "User not found"}, status_code=404)
        user = await conn.fetchrow(
            """
            SELECT id AS user_id, username, email, role, onboarding_completed,
                   first_name, last_name, avatar_url, streaming_quality, created_at
            FROM users WHERE id = $1::uuid
            """,
            uid,
        )
        if not user:
            return JSONResponse({"error": "User not found"}, status_code=404)
        stats = await conn.fetchrow(
            """
            SELECT
                (SELECT COUNT(*)::int FROM streams WHERE user_id = $1::uuid) AS total_streams,
                (SELECT COALESCE(SUM(listen_seconds), 0)::bigint FROM streams WHERE user_id = $1::uuid) AS total_listen_seconds,
                (SELECT COUNT(*)::int FROM skips WHERE user_id = $1::uuid) AS total_skips,
                (SELECT COUNT(*)::int FROM liked_tracks WHERE user_id = $1::uuid) AS total_likes,
                (SELECT COUNT(*)::int FROM playlists WHERE user_id = $1::uuid) AS total_playlists,
                (SELECT COUNT(*)::int FROM followed_artists WHERE user_id = $1::uuid) AS following_count
            """,
            uid,
        )
        prefs = await conn.fetch(
            "SELECT pref_type AS preference_type, pref_value AS preference_value FROM user_preferences WHERE user_id = $1::uuid",
            uid,
        )
        recent_streams = await conn.fetch(
            """
            SELECT id AS stream_id, external_id AS song_id, listen_seconds AS listen_duration,
                   streamed_at, title, genre, language, duration_seconds AS duration
            FROM streams WHERE user_id = $1::uuid ORDER BY streamed_at DESC LIMIT 30
            """,
            uid,
        )
        recent_skips = await conn.fetch(
            """
            SELECT id AS skip_id, external_id AS song_id, 0 AS skip_position, skipped_at, '' AS title, '' AS genre
            FROM skips WHERE user_id = $1::uuid ORDER BY skipped_at DESC LIMIT 20
            """,
            uid,
        )

    u_dict = {**dict(user), "user_id": str(user["user_id"]), "created_at": str(user["created_at"] or "")}
    return {
        "user": u_dict,
        "stats": dict(stats),
        "preferences": [dict(p) for p in prefs],
        "recent_streams": [{**dict(s), "streamed_at": str(s["streamed_at"] or "")} for s in recent_streams],
        "recent_skips": [{**dict(sk), "skipped_at": str(sk["skipped_at"] or "")} for sk in recent_skips],
    }


@router.get("/admin/roadmap")
async def admin_get_roadmap(_admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        rows = await conn.fetch("SELECT * FROM roadmap_features ORDER BY created_at DESC")
    return {"features": [{**dict(r), "created_at": str(r["created_at"] or "")} for r in rows]}


@router.post("/admin/roadmap")
async def admin_create_roadmap(request: Request, _admin: dict = Depends(_require_admin)):
    body = await _parse_json_body(request)
    title = str(body.get("title") or "").strip()[:200]
    if not title:
        return JSONResponse({"error": "Title is required"}, status_code=400)
    status_val = str(body.get("status") or "planned").strip()
    if status_val not in _ALLOWED_ROADMAP_STATUSES:
        status_val = "planned"
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        fid = await conn.fetchval(
            "INSERT INTO roadmap_features (title, description, status) VALUES ($1, $2, $3) RETURNING feature_id",
            title, str(body.get("description") or "")[:2000], status_val,
        )
    return JSONResponse({"message": "Feature added", "feature_id": fid}, status_code=201)


@router.put("/admin/roadmap/{feature_id}")
@router.patch("/admin/roadmap/{feature_id}")
async def admin_update_roadmap(feature_id: int, request: Request, _admin: dict = Depends(_require_admin)):
    body = await _parse_json_body(request)
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        cur = await conn.fetchrow("SELECT * FROM roadmap_features WHERE feature_id = $1", feature_id)
        if not cur:
            return JSONResponse({"error": "Feature not found"}, status_code=404)
        status_val = body.get("status") if body.get("status") is not None else cur["status"]
        if str(status_val) not in _ALLOWED_ROADMAP_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid roadmap status")
        await conn.execute(
            "UPDATE roadmap_features SET title = $1, description = $2, status = $3 WHERE feature_id = $4",
            body.get("title") if body.get("title") is not None else cur["title"],
            body.get("description") if body.get("description") is not None else cur["description"],
            str(status_val),
            feature_id,
        )
    return {"message": "Feature updated successfully"}


@router.delete("/admin/roadmap/{feature_id}")
async def admin_delete_roadmap(feature_id: int, _admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        await _ensure_admin_tables(conn)
        await conn.execute("DELETE FROM roadmap_features WHERE feature_id = $1", feature_id)
    return {"message": "Feature deleted successfully"}


# ── Track Flags (User-reported wrong mappings / instrumentals) ───────────────

@router.get("/admin/flags")
async def admin_list_flags(_admin: dict = Depends(_require_admin)):
    pool = await _require_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT f.id, f.source, f.external_id, f.reason, f.note, f.title, f.artist_name,
                   f.status, f.created_at, u.username
            FROM track_flags f
            LEFT JOIN users u ON u.id = f.reported_by
            ORDER BY f.created_at DESC
            LIMIT 100
            """
        )
    return {
        "flags": [{**dict(r), "created_at": str(r["created_at"] or "")} for r in rows]
    }


@router.put("/admin/flags/{flag_id}")
async def admin_update_flag(flag_id: int, request: Request, _admin: dict = Depends(_require_admin)):
    from app.services.track_filter import add_flagged_id, remove_flagged_id

    body = await _parse_json_body(request)
    new_status = str(body.get("status") or "").strip()
    if new_status not in ("open", "hidden", "dismissed"):
        raise HTTPException(status_code=400, detail="Invalid flag status")
    pool = await _require_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "UPDATE track_flags SET status = $1 WHERE id = $2 RETURNING source, external_id",
            new_status,
            flag_id,
        )
    if not row:
        raise HTTPException(status_code=404, detail="Flag not found")
    if new_status == "hidden":
        add_flagged_id(row["source"], row["external_id"])
    else:
        remove_flagged_id(row["source"], row["external_id"])
    return {"success": True, "status": new_status}


