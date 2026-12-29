import time

from fastapi import HTTPException


class SlidingWindow:
    """Allow `limit` hits per key per `window` seconds. The app runs as a single process,
    so memory is enough."""

    def __init__(self, limit: int, window: int, message: str) -> None:
        self.limit, self.window, self.message = limit, window, message
        self.hits: dict[str, list[float]] = {}

    def hit(self, key: str) -> None:
        """Record a hit, or raise 429 with Retry-After when the key is over its limit."""
        now = time.time()
        recent = [moment for moment in self.hits.get(key, []) if moment > now - self.window]
        if len(recent) >= self.limit:
            self.hits[key] = recent
            raise HTTPException(
                status_code=429,
                detail=self.message,
                headers={"Retry-After": str(int(recent[0] + self.window - now) + 1)},
            )
        self.hits[key] = [*recent, now]


# OpenRouter calls per user, to cap spend.
ai_requests = SlidingWindow(10, 60, "Too many AI requests. Wait a minute and try again.")
# New accounts per client address, to slow automated sign-ups.
signups = SlidingWindow(5, 60 * 60, "Too many sign-ups from this address. Try again later.")
