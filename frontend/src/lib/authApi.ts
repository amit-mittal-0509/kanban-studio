import { request } from "@/lib/http";

const post = (url: string, body?: unknown) =>
  fetch(url, {
    method: "POST",
    credentials: "include",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });

export type LoginResult = "ok" | "invalid" | "throttled";

// These calls reject only on network failure.
export type Profile = { userId: string; username: string; name: string; email: string | null; avatarUrl: string | null };

// Resolves to the signed-in profile, or null when there is no session.
export const fetchProfile = async (): Promise<Profile | null> => {
  const response = await fetch("/api/me", { credentials: "include" });
  return response.ok ? (await response.json()) as Profile : null;
};

export const logIn = async (username: string, password: string): Promise<LoginResult> => {
  const response = await post("/api/login", { username, password });
  if (response.ok) return "ok";
  return response.status === 429 ? "throttled" : "invalid";
};

export const logOut = async () => (await post("/api/logout")).ok;

export const googleEnabled = async () => {
  const response = await fetch("/api/auth/providers", { credentials: "include" });
  return response.ok && ((await response.json()) as { google: boolean }).google;
};

const googleErrors: Record<string, string> = {
  cancelled: "Google sign-in was cancelled.",
  not_allowed: "This Google account is not allowed to sign in.",
  unverified: "This Google account's email address is not verified.",
};

// The Google callback redirects to /?login_error=<code>; map the code to a message.
export const googleLoginMessage = (code: string) => googleErrors[code] ?? "Google sign-in failed. Try again.";

// Creates the account, signs it in, and resolves to its profile. Rejects with ApiError (409 taken, 429 throttled).
export const signUp = (username: string, password: string, name: string) =>
  request<Profile>("/api/signup", { method: "POST", body: { username, password, name: name || null } });
