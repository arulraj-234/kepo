"""Full DB-backed end-to-end smoke test for Kepo v2 API against Supabase wave-v2.

Creates a temporary test user, exercises every core endpoint (auth, onboarding,
likes, follows, 0/1-track playlists, stream history, persistent home cache),
and deletes the temporary test user at the end so the database stays clean.
"""
import asyncio
import uuid
import httpx
from app.core.cache import HOME_CACHE_PREFIX
from app.core.db import get_pool
from app.main import app


async def main() -> None:
    suffix = uuid.uuid4().hex[:8]
    username = f"smoke_{suffix}"
    email = f"smoke_{suffix}@kepo.test"
    password = f"TestPass!{suffix}"
    user_id = None

    transport = httpx.ASGITransport(app=app)
    async with app.router.lifespan_context(app):
        pool = get_pool()
        assert pool is not None, "DATABASE_URL is not configured in v2/api/.env"

        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Health check (DB connected)
            r = await client.get("/health")
            assert r.status_code == 200 and r.json()["database"] == "connected", r.text
            print("1. GET /health -> connected")

            try:
                # 2. Register
                r = await client.post("/v2/auth/register", json={
                    "username": username,
                    "email": email,
                    "password": password,
                    "first_name": "Smoke",
                })
                assert r.status_code == 201, r.text
                token = r.json()["token"]
                user_id = r.json()["user"]["id"]
                headers = {"Authorization": f"Bearer {token}"}
                print("2. POST /v2/auth/register -> 201")

                # 3. Login + /me
                r = await client.post("/v2/auth/login", json={"login_id": email, "password": password})
                assert r.status_code == 200, r.text
                r = await client.get("/v2/auth/me", headers=headers)
                assert r.status_code == 200 and r.json()["user"]["username"] == username, r.text
                print("3. POST /v2/auth/login + GET /v2/auth/me -> 200")

                # 4. Onboarding
                r = await client.post("/v2/auth/onboarding", headers=headers, json={
                    "genres": ["Bollywood", "Pop"],
                    "languages": ["Hindi", "English"],
                    "artists": ["Arijit Singh"],
                })
                assert r.status_code == 200, r.text
                print("4. POST /v2/auth/onboarding -> 200")

                # 5. Toggle Like (JioSaavn track, no stub user)
                sample_track = {
                    "id": "smoke_track_1",
                    "source": "jiosaavn",
                    "title": "Smoke Test Track",
                    "artist_name": "Arijit Singh",
                    "cover_url": "",
                    "audio_url": "",
                    "duration_sec": 210,
                }
                r = await client.post("/v2/library/likes/toggle", headers=headers, json={
                    "source": "jiosaavn", "external_id": "smoke_track_1", "snapshot": sample_track,
                })
                assert r.status_code == 200 and r.json()["liked"] is True, r.text
                r = await client.get("/v2/library/likes", headers=headers)
                assert len(r.json()["tracks"]) == 1, r.text
                print("5. Like toggle + list -> OK")

                # 6. Follow JioSaavn artist directly (no stub user)
                r = await client.post("/v2/library/following/toggle", headers=headers, json={
                    "source": "jiosaavn", "external_id": "459320",
                    "snapshot": {"name": "Arijit Singh", "image": "", "source": "jiosaavn"},
                })
                assert r.status_code == 200 and r.json()["following"] is True, r.text
                r = await client.get("/v2/library/following", headers=headers)
                assert len(r.json()["artists"]) == 1, r.text
                print("6. Follow artist toggle + list -> OK")

                # 7. User playlist: visible with 0 tracks, then 1 track
                r = await client.post("/v2/library/playlists", headers=headers, json={"title": "Smoke EP"})
                assert r.status_code == 201, r.text
                pl_id = r.json()["playlist"]["id"]
                r = await client.get("/v2/library/playlists", headers=headers)
                assert any(p["id"] == pl_id and p["song_count"] == 0 for p in r.json()["owned"]), r.text
                r = await client.post(f"/v2/library/playlists/{pl_id}/tracks", headers=headers, json={
                    "source": "jiosaavn", "external_id": "smoke_track_1", "snapshot": sample_track,
                })
                assert r.status_code == 200, r.text
                r = await client.get(f"/v2/library/playlists/{pl_id}", headers=headers)
                assert len(r.json()["tracks"]) == 1, r.text
                print("7. User playlist (0 tracks -> 1 track) -> OK")

                # 8. Stream history + listen_seconds progress patch
                r = await client.post("/v2/playback/stream", headers=headers, json={
                    "source": "jiosaavn", "external_id": "smoke_track_1",
                    "title": "Smoke Test Track", "artist_names": "Arijit Singh",
                    "duration_seconds": 210, "snapshot": sample_track,
                })
                assert r.status_code == 200, r.text
                stream_id = r.json().get("stream_id")
                assert stream_id, r.text
                rp = await client.patch(f"/v2/playback/stream/{stream_id}", headers=headers, json={"listen_seconds": 45})
                assert rp.status_code == 200, rp.text
                r = await client.get("/v2/playback/recent", headers=headers)
                assert len(r.json()["tracks"]) == 1, r.text
                print("8. Playback stream + progress patch + recent -> OK")

                # 9. Persistent catalog_cache write on /v2/catalog/home
                r = await client.get("/v2/catalog/home", headers=headers)
                assert r.status_code == 200, r.text
                async with pool.acquire() as conn:
                    cached = await conn.fetchval(
                        "SELECT COUNT(*) FROM catalog_cache WHERE cache_key = $1",
                        f"{HOME_CACHE_PREFIX}:{user_id}:all",
                    )
                assert cached == 1, "Expected home feed persisted in catalog_cache!"
                print(f"9. Persistent Supabase catalog_cache ({HOME_CACHE_PREFIX}) -> OK")

                # 10. Invalid playlist UUID returns 404 (not 500)
                r = await client.get("/v2/library/playlists/not-a-uuid", headers=headers)
                assert r.status_code == 404, r.text
                print("10. Invalid playlist UUID -> 404 OK")

                # 11. Admin stats & roadmap protected from non-admin
                r = await client.get("/api/admin/stats", headers=headers)
                assert r.status_code == 403, r.text
                r = await client.get("/api/stats/platform", headers=headers)
                assert r.status_code == 403, r.text
                r = await client.get("/api/admin/roadmap", headers=headers)
                assert r.status_code == 403, r.text
                print("11. Admin stats & roadmap auth guard -> 403 OK")

                # 12. Profile update & quality preference
                r = await client.patch("/v2/auth/me", headers=headers, json={
                    "first_name": "SmokeUpdated",
                    "last_name": "Tester",
                    "streaming_quality": "medium",
                })
                assert r.status_code == 200 and r.json()["user"]["streaming_quality"] == "medium", r.text
                print("12. PATCH /v2/auth/me -> OK")

            finally:
                # Cleanup temporary user (ON DELETE CASCADE clears all child rows)
                if user_id:
                    async with pool.acquire() as conn:
                        await conn.execute("DELETE FROM users WHERE id = $1::uuid", user_id)
                        await conn.execute("DELETE FROM catalog_cache WHERE cache_key LIKE $1", f"{HOME_CACHE_PREFIX}:{user_id}:%")
                    print("Cleanup: temporary smoke user removed")

    print("DB_SMOKE_TEST_PASSED")


if __name__ == "__main__":
    asyncio.run(main())
