from collections import OrderedDict
import time
from typing import Any

HOME_CACHE_PREFIX = "home_v7"


class TTLCache:
    """Lightweight single-process TTL cache with O(1) LRU eviction and SWR support."""

    def __init__(self, max_entries: int = 500) -> None:
        self._store: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._max_entries = max_entries

    def get_entry(self, key: str) -> tuple[Any, bool] | None:
        """Returns (value, is_fresh) or None if missing/hard-expired."""
        entry = self._store.get(key)
        if entry is None:
            return None
        now = time.monotonic()
        if now > entry["hard_expires_at"]:
            self._store.pop(key, None)
            return None
        self._store.move_to_end(key)
        return entry["value"], now <= entry["fresh_until"]

    def get(self, key: str) -> Any | None:
        result = self.get_entry(key)
        if result is None:
            return None
        value, is_fresh = result
        return value if is_fresh else None

    def set(self, key: str, value: Any, ttl_seconds: int = 900, stale_seconds: int = 3600) -> None:
        if key in self._store:
            self._store.move_to_end(key)
        elif len(self._store) >= self._max_entries:
            self._store.popitem(last=False)
        now = time.monotonic()
        self._store[key] = {
            "value": value,
            "fresh_until": now + ttl_seconds,
            "hard_expires_at": now + ttl_seconds + stale_seconds,
        }

    def delete(self, key: str) -> None:
        self._store.pop(key, None)

    def delete_prefix(self, prefix: str) -> None:
        keys = [k for k in self._store if k.startswith(prefix)]
        for k in keys:
            self._store.pop(k, None)


catalog_cache = TTLCache(max_entries=600)
