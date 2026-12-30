"""Automated content & catalog quality audit for Kepo v2 API.

Catches poisoned genre mixes (e.g., Hindi tracks inside K-Pop), stale all-legacy
mixes, junk/karaoke leaks, duplicate titles, and dead audio CDN links automatically.
Run locally or on a daily GitHub Actions cron.
"""
import asyncio
import datetime
import re
import sys
import httpx
from app.modules.catalog.router import _build_genre_mix
from app.services.jiosaavn import saavn_client

BANNED_TERMS = ("karaoke", "8-bit", "16-bit", "nightcore", "slowed", "backing track")
FRESH_GENRES = ("K-Pop", "Pop", "EDM", "Rock", "Bollywood", "Indie")


async def main() -> None:
    cur_year = datetime.datetime.now(datetime.timezone.utc).year
    failures: list[str] = []

    await saavn_client.start()
    try:
        audio_samples: list[tuple[str, str]] = []
        for genre in FRESH_GENRES:
            tracks, _pls = await _build_genre_mix(genre, "high")
            if len(tracks) < 8:
                failures.append(f"[{genre}] Too few tracks: {len(tracks)} (expected >= 8)")
                continue

            # 1. No duplicate normalized titles
            norm_titles = [re.sub(r"[^a-z0-9]", "", t.title.lower()) for t in tracks]
            if len(norm_titles) != len(set(norm_titles)):
                failures.append(f"[{genre}] Duplicate titles detected")

            # 2. No junk/karaoke terms
            for t in tracks:
                blob = f"{t.title} {t.artist_name} {t.album_name}".lower()
                for bad in BANNED_TERMS:
                    if bad in blob:
                        failures.append(f"[{genre}] Banned term {bad!r} leaked in {t.title!r}")

            # 3. Genre authenticity guard: K-Pop must not be dominated by Hindi tracks
            if genre == "K-Pop":
                hindi_count = sum(1 for t in tracks if (t.language or "").lower() == "hindi")
                if hindi_count > 2:
                    failures.append(f"[K-Pop] Poisoned with {hindi_count}/{len(tracks)} Hindi tracks!")

            # 4. Freshness guard: at least 25% from last ~2 years
            fresh_count = sum(
                1 for t in tracks if str(t.year or "").isdigit() and int(t.year) >= cur_year - 1
            )
            fresh_pct = fresh_count / len(tracks)
            if fresh_pct < 0.25:
                failures.append(
                    f"[{genre}] Stale mix: only {fresh_count}/{len(tracks)} ({fresh_pct:.0%}) tracks from {cur_year - 1}-{cur_year}"
                )

            if tracks[0].audio_url:
                audio_samples.append((genre, tracks[0].audio_url))

            print(
                f"OK [{genre:9}] tracks={len(tracks):2d} fresh={fresh_count:2d}/{len(tracks):2d} ({fresh_pct:.0%}) "
                f"sample=({tracks[0].year}) {tracks[0].title} — {tracks[0].artist_name}"
            )

        # 5. Live audio CDN HEAD check + CORS check
        async with httpx.AsyncClient(timeout=8.0) as client:
            for genre, url in audio_samples:
                resp = await client.head(url, headers={"Origin": "https://kepo-kappa.vercel.app"})
                if resp.status_code not in (200, 206):
                    failures.append(f"[{genre}] Audio URL unreachable (HTTP {resp.status_code}): {url}")
                elif resp.headers.get("access-control-allow-origin") != "*":
                    failures.append(f"[{genre}] Missing CORS header on audio CDN: {url}")

        # 6. Check live production API health
        async with httpx.AsyncClient(timeout=15.0) as client:
            h = await client.get("https://wave-v7tz.onrender.com/health")
            if h.status_code != 200:
                failures.append(f"[PROD /health] HTTP {h.status_code}: {h.text[:120]}")
            else:
                print(f"OK [PROD /health] {h.json()}")
    finally:
        await saavn_client.close()

    if failures:
        print("\nCATALOG AUDIT FAILED:")
        for f in failures:
            print(f"  - {f}")
        sys.exit(1)

    print("\nCATALOG_AUDIT_PASSED")


if __name__ == "__main__":
    asyncio.run(main())
