import time

from fastapi import HTTPException

AI_REQUEST_LIMIT = 10
AI_REQUEST_WINDOW = 60
# OpenRouter request timestamps per user. The app runs as a single process, so memory is enough.
ai_requests: dict[str, list[float]] = {}


def limit_ai_requests(user_id: str) -> None:
    """Allow AI_REQUEST_LIMIT OpenRouter calls per user per AI_REQUEST_WINDOW seconds, to cap spend."""
    now = time.time()
    recent = [moment for moment in ai_requests.get(user_id, []) if moment > now - AI_REQUEST_WINDOW]
    if len(recent) >= AI_REQUEST_LIMIT:
        ai_requests[user_id] = recent
        retry_after = int(recent[0] + AI_REQUEST_WINDOW - now) + 1
        raise HTTPException(
            status_code=429,
            detail="Too many AI requests. Wait a minute and try again.",
            headers={"Retry-After": str(retry_after)},
        )
    ai_requests[user_id] = [*recent, now]
