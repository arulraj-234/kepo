"""
Single unified track quality & instrumental classifier for Kepo.
Replaces the previously duplicated/out-of-sync NOISE_TERMS and _REJECT_RESOLVE_TERMS lists.
Uses word-boundary regexes to avoid false positives (e.g., 'ost' inside 'lost'/'most').
"""
from __future__ import annotations

import re
import time
from typing import Iterable

# Compiled word-boundary terms indicating instrumental, karaoke, cover, AI, or non-original audio.
_RAW_NOISE_PATTERNS: tuple[str, ...] = (
    r"8d\s+audio",
    r"8-?bit",
    r"16-?bit",
    r"arcade",
    r"tribute",
    r"slowed",
    r"reverb",
    r"karaoke",
    r"zzang",
    r"instrumental",
    r"\binst\.",
    r"ringtone",
    r"sped\s+up",
    r"nightcore",
    r"ambient\s+version",
    r"backing\s+track",
    r"sing\s+along",
    r"accompaniment",
    r"minus\s+one",
    r"without\s+vocals?",
    r"no\s+vocals?",
    r"track\s+only",
    r"originally\s+perf(?:o|or)med",
    r"made\s+famous\s+by",
    r"lullaby",
    r"music\s+box",
    r"mashup",
    r"parody",
    r"piano\s+version",
    r"piano\s+cover",
    r"guitar\s+cover",
    r"cover\s+version",
    r"acoustic\s+cover",
    r"cover\s+by",
    r"remix\s+by",
    r"dj\s+remix",
    r"lofi\s+flip",
    r"lofi\s+mix",
    r"\blo-?fi\b",
    r"soundalike",
    r"techno",
    r"hardstyle",
    r"slap\s+house",
    r"bass\s+boosted",
    r"chopped",
    r"screwed",
    r"biography\s*\(ai\)",
    r"ai\s+version",
    r"string\s+ensemble",
    r"string\s+quartet",
    r"\bbgm\b",
    r"background\s+(?:score|music)",
    r"\bost\b",
    r"theme\s+(?:music|score|song)",
    r"\binterlude\b",
    r"orchestral",
    r"symphony",
    r"violin\s+(?:version|cover|instrumental)",
    r"flute\s+(?:version|cover|instrumental)",
    r"sitar\s+(?:version|cover|instrumental)",
    r"tabla\s+(?:solo|version)",
    r"saxophone\s+(?:version|cover|instrumental)",
    r"meditation",
    r"cinematic\s+score",
    r"\bdhun\b",
    r"\braag\b",
    r"\(piano\)",
    r"\[piano\]",
    r"demon\s+hunters",
    r"\bperforms\b",
)

_NOISE_RE = re.compile(
    "|".join(f"(?:{p})" for p in _RAW_NOISE_PATTERNS),
    flags=re.IGNORECASE,
)

# Terms that, when present in a query/playlist title, legitimately allow music-only / lo-fi tracks.
_ALLOW_MUSIC_ONLY_RE = re.compile(
    r"\b(?:lofi|lo-fi|instrumentals?|focus|study|meditation|bgm|scores?|ost|ambient|piano|flute|sitar|acoustic|unplugged|dhun|raag|jazz|blues|relax)\b",
    flags=re.IGNORECASE,
)

# Version tags checked for strict parity when resolving across catalogs (no remix/live/instrumental drift).
_VERSION_PATTERNS: dict[str, re.Pattern[str]] = {
    "instrumental": re.compile(r"\b(?:instrumental|inst\.|karaoke|minus\s+one|backing\s+track|no\s+vocals?)\b", re.I),
    "remix": re.compile(r"\b(?:remix|rework|flip|bootleg|club\s+mix)\b", re.I),
    "live": re.compile(r"\blive\b", re.I),
    "acoustic": re.compile(r"\b(?:acoustic|unplugged)\b", re.I),
    "slowed": re.compile(r"\b(?:slowed|reverb|sped\s+up|nightcore)\b", re.I),
    "lofi": re.compile(r"\blo-?fi\b", re.I),
}

# Lightweight in-memory cache of globally hidden/flagged track IDs (`source:external_id`).
_FLAGGED_IDS: set[str] = set()
_FLAGGED_LOADED_AT: float = 0.0
_FLAGGED_TTL_SEC: float = 60.0


def allows_music_only(context_text: str = "") -> bool:
    return bool(context_text and _ALLOW_MUSIC_ONLY_RE.search(context_text))


def is_noisy_metadata(title: str, artist_name: str = "", album_name: str = "", context: str = "") -> bool:
    """Return True if metadata looks like karaoke, instrumental, cover, AI, or BGM spam
    unless the user explicitly searched for / opened a matching context (e.g., 'lofi', 'instrumental').
    """
    ctx_l = (context or "").lower()
    if allows_music_only(ctx_l):
        return False
    blob = f"{title} {artist_name} {album_name}"
    for m in _NOISE_RE.finditer(blob):
        hit = m.group(0).strip().lower()
        if hit and hit not in ctx_l:
            return True
    return False


def extract_version_tags(title: str) -> set[str]:
    text = title or ""
    return {tag for tag, pat in _VERSION_PATTERNS.items() if pat.search(text)}


def has_version_mismatch(requested_title: str, candidate_title: str) -> bool:
    """Strict parity: reject a remix/live/instrumental/slowed candidate unless requested (and vice versa)."""
    req = extract_version_tags(requested_title)
    cand = extract_version_tags(candidate_title)
    return req != cand


def is_track_flagged(source: str, external_id: str) -> bool:
    return f"{source}:{external_id}" in _FLAGGED_IDS


def add_flagged_id(source: str, external_id: str) -> None:
    _FLAGGED_IDS.add(f"{source}:{external_id}")


def remove_flagged_id(source: str, external_id: str) -> None:
    _FLAGGED_IDS.discard(f"{source}:{external_id}")


async def refresh_flagged_ids(force: bool = False) -> set[str]:
    global _FLAGGED_IDS, _FLAGGED_LOADED_AT
    now = time.monotonic()
    if not force and (now - _FLAGGED_LOADED_AT) < _FLAGGED_TTL_SEC:
        return _FLAGGED_IDS
    from app.core.db import get_pool
    pool = get_pool()
    if not pool:
        _FLAGGED_LOADED_AT = now
        return _FLAGGED_IDS
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT source, external_id FROM track_flags WHERE status = 'hidden'"
            )
        _FLAGGED_IDS = {f"{r['source']}:{r['external_id']}" for r in rows}
        _FLAGGED_LOADED_AT = now
    except Exception:
        # Table may not exist on older environments; fail open
        _FLAGGED_LOADED_AT = now
    return _FLAGGED_IDS


def filter_flagged(tracks: Iterable) -> list:
    if not _FLAGGED_IDS:
        return list(tracks)
    return [t for t in tracks if not is_track_flagged(getattr(t, "source", ""), getattr(t, "id", ""))]
