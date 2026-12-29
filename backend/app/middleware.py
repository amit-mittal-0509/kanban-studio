import base64
import hashlib
import json
import logging
import re
import sys
import time
from pathlib import Path

from fastapi import Request, Response

def json_line_logger(name: str) -> logging.Logger:
    """A logger that writes each message (a JSON line) as-is to stdout, which is the container log."""
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(logging.Formatter("%(message)s"))
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
        logger.propagate = False
    return logger


request_log = json_line_logger("pm.requests")
# Why a sign-in failed; never tokens, claims, or secrets.
auth_log = json_line_logger("pm.auth")

_INLINE_SCRIPT = re.compile(r"<script(?![^>]*\ssrc=)[^>]*>(.*?)</script>", re.DOTALL)


def inline_script_hashes(static_dir: Path) -> list[str]:
    """CSP hashes of the inline scripts in the static export. The export is fixed per build,
    so allowing exactly these scripts avoids 'unsafe-inline'."""
    hashes = {
        base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
        for page in static_dir.rglob("*.html")
        for script in _INLINE_SCRIPT.findall(page.read_text(encoding="utf-8"))
    }
    return sorted(f"'sha256-{digest}'" for digest in hashes)


def content_security_policy(script_hashes: list[str]) -> str:
    return "; ".join([
        "default-src 'self'",
        " ".join(["script-src 'self'", *script_hashes]),
        "style-src 'self'",
        # Google profile photos.
        "img-src 'self' data: https://*.googleusercontent.com",
        "font-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ])


def security_and_logging(policy: str):
    """Middleware that adds security headers and logs one JSON line per request. The line has
    the path without its query string (the Google callback carries the sign-in code there)
    and never bodies or cookies."""
    async def middleware(request: Request, call_next) -> Response:
        started = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            response.headers["Content-Security-Policy"] = policy
            response.headers["X-Content-Type-Options"] = "nosniff"
            response.headers["Referrer-Policy"] = "same-origin"
            return response
        finally:
            request_log.info(json.dumps({
                "method": request.method,
                "path": request.url.path,
                "status": status,
                "duration_ms": round((time.perf_counter() - started) * 1000, 1),
                "user_id": getattr(request.state, "user_id", None),
            }))

    return middleware
