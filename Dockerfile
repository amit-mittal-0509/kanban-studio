FROM node:26-alpine AS frontend-build

WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run lint && npm run test:unit
RUN npm run build

FROM ghcr.io/astral-sh/uv:0.13.9 AS uv

FROM python:3.13-slim AS backend

COPY --from=uv /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/app/.venv \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev

COPY backend/app ./app

FROM backend AS backend-test
COPY backend/tests ./tests
RUN uv run python -m unittest discover -s tests

FROM python:3.13-slim AS runtime

ENV PATH="/app/.venv/bin:$PATH"

WORKDIR /app
COPY --from=backend-test /app/.venv ./.venv
COPY --from=backend-test /app/app ./app
COPY --from=frontend-build /frontend/out ./app/static

EXPOSE 8000
# Python urllib, because the slim image has no curl. urlopen fails on a 503, which marks the container unhealthy.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=2s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"]
# app.middleware logs each request without its query string, so uvicorn's access log (which includes it) is off.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
