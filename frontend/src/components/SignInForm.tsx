import { useEffect, useState, type FormEvent } from "react";
import { googleEnabled } from "@/lib/authApi";

type Props = {
  error: string;
  isSubmitting: boolean;
  onSignIn: (username: string, password: string) => void;
  onSignUp: (username: string, password: string, name: string) => void;
};

const inputClass =
  "mt-2 w-full rounded-xl border border-[var(--stroke)] bg-white px-4 py-3 font-normal outline-none transition focus:border-[var(--primary-blue)] focus:ring-2 focus:ring-[var(--primary-blue)]/20";

export const SignInForm = ({ error, isSubmitting, onSignIn, onSignUp }: Props) => {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [showGoogle, setShowGoogle] = useState(false);
  const signingUp = mode === "sign-up";

  useEffect(() => {
    let active = true;
    googleEnabled().then((enabled) => {
      if (active) setShowGoogle(enabled);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (signingUp) onSignUp(username, password, name);
    else onSignIn(username, password);
  };

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-[var(--navy-dark)] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[radial-gradient(circle,_rgba(236,173,10,0.35)_0%,_transparent_70%)]" />
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-yellow)] font-display text-xl font-bold text-[var(--navy-dark)]">K</span>
          <span className="font-display text-xl font-semibold">Kanban Studio</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="font-display text-4xl font-semibold leading-tight">Plan, track, and ship work with your whole team.</h2>
          <ul className="mt-8 space-y-3 text-sm text-white/80">
            <li>Organizations with admin, member, and viewer roles</li>
            <li>As many boards as your projects need</li>
            <li>Assignees, priorities, due dates, and comments on every card</li>
            <li>A complete activity history and an AI assistant</li>
          </ul>
        </div>
        <p className="text-xs text-white/50">Runs locally. Your data stays in your own database.</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <h1 className="font-display text-3xl font-semibold text-[var(--navy-dark)]">
            {signingUp ? "Create your account" : "Sign in to Kanban Studio"}
          </h1>
          <p className="mt-3 text-sm leading-6 text-[var(--gray-text)]">
            {signingUp ? "You get your own workspace. Others can add you to theirs." : "Welcome back. Sign in to open your boards."}
          </p>
          <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
            {signingUp && (
              <label className="block text-sm font-semibold text-[var(--navy-dark)]">
                Your name
                <input autoComplete="name" className={inputClass} onChange={(event) => setName(event.target.value)} maxLength={80} value={name} />
              </label>
            )}
            <label className="block text-sm font-semibold text-[var(--navy-dark)]">
              Username
              <input autoComplete="username" className={inputClass} onChange={(event) => setUsername(event.target.value)} required value={username} />
              {signingUp && <span className="mt-1 block text-xs font-normal text-[var(--gray-text)]">3 to 32 lowercase letters, digits, dots, dashes, or underscores.</span>}
            </label>
            <label className="block text-sm font-semibold text-[var(--navy-dark)]">
              Password
              <input
                autoComplete={signingUp ? "new-password" : "current-password"}
                className={inputClass}
                minLength={signingUp ? 8 : undefined}
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
              {signingUp && <span className="mt-1 block text-xs font-normal text-[var(--gray-text)]">At least 8 characters.</span>}
            </label>
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
            <button
              className="w-full rounded-xl bg-[var(--secondary-purple)] px-5 py-3 font-semibold text-white transition hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
              disabled={isSubmitting}
              type="submit"
            >
              {signingUp ? (isSubmitting ? "Creating account…" : "Create account") : (isSubmitting ? "Signing in…" : "Sign in")}
            </button>
          </form>
          <p className="mt-6 text-center text-sm text-[var(--gray-text)]">
            {signingUp ? "Already have an account? " : "New here? "}
            <button type="button" onClick={() => setMode(signingUp ? "sign-in" : "sign-up")} className="font-semibold text-[var(--primary-blue)] hover:underline">
              {signingUp ? "Sign in" : "Create an account"}
            </button>
          </p>
          {showGoogle && (
            <>
              <p className="my-5 text-center text-xs font-semibold uppercase tracking-[0.3em] text-[var(--gray-text)]">or</p>
              <a
                className="block w-full rounded-xl border border-[var(--stroke)] bg-white px-5 py-3 text-center font-semibold text-[var(--navy-dark)] transition hover:border-[var(--primary-blue)] hover:text-[var(--primary-blue)]"
                href="/api/auth/google/login"
              >
                Sign in with Google
              </a>
            </>
          )}
        </div>
      </section>
    </main>
  );
};
