"""Zero-dependency, memory-bounded sliding-window rate limiter middleware."""
import time
from collections import defaultdict, deque

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

# (path_prefix, max_requests, window_seconds)
RATE_LIMIT_RULES: tuple[tuple[str, int, int], ...] = (
    ("/v2/auth/login", 15, 60),
    ("/v2/auth/register", 8, 60),
    ("/v2/auth/change-password", 8, 60),
    ("/v2/auth/forgot-password", 5, 60),
    ("/v2/auth/reset-password", 8, 60),
    ("/api/issues", 10, 60),
    ("/v2/catalog/resolve", 45, 60),
    ("/v2/catalog/search", 90, 60),
)

MAX_BUCKETS = 4000


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._last_prune = time.monotonic()

    def _prune(self, now: float) -> None:
        if now - self._last_prune < 60 and len(self._hits) < MAX_BUCKETS:
            return
        self._last_prune = now
        stale = [k for k, dq in self._hits.items() if not dq or now - dq[-1] > 120]
        for k in stale:
            self._hits.pop(k, None)
        # Hard cap safeguard for memory-constrained free tier instances
        if len(self._hits) > MAX_BUCKETS:
            overflow = len(self._hits) - MAX_BUCKETS
            for k in list(self._hits.keys())[:overflow]:
                self._hits.pop(k, None)

    async def dispatch(self, request: Request, call_next):
        if request.method == "OPTIONS":
            return await call_next(request)

        path = request.url.path
        matched = None
        for prefix, limit, window in RATE_LIMIT_RULES:
            if path.startswith(prefix):
                matched = (prefix, limit, window)
                break

        if matched is None:
            return await call_next(request)

        prefix, limit, window = matched
        now = time.monotonic()
        self._prune(now)

        key = f"{_client_ip(request)}:{prefix}"
        bucket = self._hits[key]
        cutoff = now - window
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= limit:
            retry_after = max(1, int(window - (now - bucket[0])) + 1)
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please slow down and try again shortly."},
                headers={"Retry-After": str(retry_after)},
            )

        bucket.append(now)
        return await call_next(request)
