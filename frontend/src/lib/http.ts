export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

// Sends a JSON request with the session cookie. Rejects with ApiError on an error status, using the
// server's message when it sent a readable one (FastAPI validation errors are lists, so they are not).
export const request = async <T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> => {
  const response = await fetch(path, {
    method: options.method ?? "GET",
    credentials: "include",
    ...(options.body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: unknown } | null;
    const detail = typeof payload?.detail === "string" ? payload.detail : "The request failed. Try again.";
    throw new ApiError(response.status, detail);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
};
