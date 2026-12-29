"use client";

import { useEffect, useState } from "react";
import { SignInForm } from "@/components/SignInForm";
import { Workspace } from "@/components/Workspace";
import { fetchProfile, googleLoginMessage, logIn, logOut, signUp, type Profile } from "@/lib/authApi";

type AuthState = "checking" | "signed-out" | "signed-in";

export const AuthenticatedApp = () => {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showWorkspace = (signedIn: Profile) => {
    setProfile(signedIn);
    setAuthState("signed-in");
  };

  useEffect(() => {
    let active = true;
    const loginError = new URLSearchParams(window.location.search).get("login_error");
    if (loginError) window.history.replaceState(null, "", window.location.pathname);
    // A Google sign-in error from the callback is shown on the sign-in form.
    const showSignIn = () => {
      if (loginError) setError(googleLoginMessage(loginError));
      setAuthState("signed-out");
    };
    fetchProfile().then((signedIn) => {
      if (!active) return;
      if (signedIn) showWorkspace(signedIn);
      else showSignIn();
    }).catch(() => {
      if (active) showSignIn();
    });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (attempt: () => Promise<string | null>) => {
    setError("");
    setIsSubmitting(true);
    try {
      const failure = await attempt();
      if (failure) {
        setError(failure);
        return;
      }
      const signedIn = await fetchProfile();
      if (signedIn) showWorkspace(signedIn);
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "Unable to reach the server. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogin = (username: string, password: string) =>
    submit(async () => {
      const result = await logIn(username, password);
      if (result === "throttled") return "Too many failed sign-in attempts. Try again in a few minutes.";
      return result === "invalid" ? "Incorrect username or password." : null;
    });

  const handleSignUp = (username: string, password: string, name: string) =>
    submit(async () => {
      await signUp(username, password, name);
      return null;
    });

  const handleLogout = async () => {
    setError("");
    try {
      if (await logOut()) {
        window.history.replaceState(null, "", window.location.pathname);
        setProfile(null);
        setAuthState("signed-out");
      } else {
        setError("Unable to log out. Try again.");
      }
    } catch {
      setError("Unable to log out. Check the server and try again.");
    }
  };

  if (authState === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center text-sm text-[var(--gray-text)]" role="status">
        Checking sign-in…
      </main>
    );
  }

  if (authState === "signed-out" || !profile) {
    return <SignInForm error={error} isSubmitting={isSubmitting} onSignIn={handleLogin} onSignUp={handleSignUp} />;
  }

  return (
    <>
      {error && <p className="sr-only" role="alert">{error}</p>}
      <Workspace profile={profile} onLogout={handleLogout} />
    </>
  );
};
