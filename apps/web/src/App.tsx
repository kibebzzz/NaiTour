import { useState, type FormEvent } from "react";

type Role = "TOURIST" | "GUIDE";

type Session = {
  accessToken: string;
  user: {
    id: string;
    email: string;
    role: Role | "ADMIN";
    profile: { displayName: string; bio?: string | null } | null;
  };
};

type ApiError = { error?: { message?: string } };

function App() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [role, setRole] = useState<Role>("TOURIST");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [bio, setBio] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      const isRegistering = mode === "register";
      const response = await fetch(`/api/v1/auth/${isRegistering ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegistering
            ? { displayName, email, password, role, ...(role === "GUIDE" && bio ? { bio } : {}) }
            : { email, password },
        ),
      });
      const payload = (await response.json()) as Session & ApiError;

      if (!response.ok) {
        throw new Error(payload.error?.message ?? "We could not complete that request.");
      }

      setSession(payload);
      setPassword("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to reach the NaiTour API.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function signOut() {
    setSession(null);
    setPassword("");
    setError("");
  }

  return (
    <main className="min-h-screen bg-stone-100 px-4 py-10 text-stone-900 sm:px-6 sm:py-16">
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl bg-white shadow-xl shadow-stone-900/5 md:grid-cols-[1.1fr_0.9fr]">
        <section className="flex flex-col justify-between bg-teal-800 p-8 text-white sm:p-12">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.22em] text-teal-200">
              NaiTour
            </p>
            <h1 className="mt-8 max-w-lg text-4xl font-bold leading-tight sm:text-5xl">
              Nairobi, with a local by your side.
            </h1>
            <p className="mt-5 max-w-md text-base leading-7 text-teal-50">
              Discover the city, meet local guides, and find experiences worth remembering.
            </p>
          </div>
          <p className="mt-12 text-sm text-teal-200">A local guide to a city full of stories.</p>
        </section>

        <section className="p-6 sm:p-10 md:p-12" aria-live="polite">
          {session ? (
            <div className="flex min-h-[24rem] flex-col justify-center">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-700">
                Signed in as {session.user.role.toLowerCase()}
              </p>
              <h2 className="mt-3 text-3xl font-bold">
                Karibu, {session.user.profile?.displayName ?? session.user.email}
              </h2>
              <p className="mt-3 break-all text-stone-600">{session.user.email}</p>
              <p className="mt-6 rounded-xl bg-teal-50 p-4 text-sm leading-6 text-teal-900">
                Your account and profile are ready. NaiTour will add discovery and guide services in
                a later phase.
              </p>
              <button
                className="mt-8 w-fit rounded-xl border border-stone-300 px-5 py-3 font-semibold transition hover:bg-stone-50"
                onClick={signOut}
                type="button"
              >
                Sign out
              </button>
            </div>
          ) : (
            <>
              <div
                className="flex gap-2 rounded-xl bg-stone-100 p-1"
                role="tablist"
                aria-label="Account access"
              >
                <button
                  aria-selected={mode === "login"}
                  className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold ${mode === "login" ? "bg-white shadow-sm" : "text-stone-600"}`}
                  onClick={() => {
                    setMode("login");
                    setError("");
                  }}
                  role="tab"
                  type="button"
                >
                  Sign in
                </button>
                <button
                  aria-selected={mode === "register"}
                  className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold ${mode === "register" ? "bg-white shadow-sm" : "text-stone-600"}`}
                  onClick={() => {
                    setMode("register");
                    setError("");
                  }}
                  role="tab"
                  type="button"
                >
                  Create account
                </button>
              </div>

              <div className="mt-8">
                <h2 className="text-2xl font-bold">
                  {mode === "register" ? "Join NaiTour" : "Welcome back"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-stone-600">
                  {mode === "register"
                    ? "Create a tourist or guide account to get started."
                    : "Sign in to continue to your NaiTour account."}
                </p>
              </div>

              <form className="mt-7 space-y-5" onSubmit={submit}>
                {mode === "register" && (
                  <>
                    <label className="block text-sm font-medium">
                      Display name
                      <input
                        autoComplete="name"
                        className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none transition placeholder:text-stone-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        maxLength={80}
                        onChange={(event) => setDisplayName(event.target.value)}
                        required
                        value={displayName}
                      />
                    </label>
                    <label className="block text-sm font-medium">
                      Account type
                      <select
                        className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        onChange={(event) => setRole(event.target.value as Role)}
                        value={role}
                      >
                        <option value="TOURIST">Tourist</option>
                        <option value="GUIDE">Local guide</option>
                      </select>
                    </label>
                    {role === "GUIDE" && (
                      <label className="block text-sm font-medium">
                        Short introduction{" "}
                        <span className="font-normal text-stone-500">(optional)</span>
                        <textarea
                          className="mt-2 min-h-24 w-full resize-y rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                          maxLength={1000}
                          onChange={(event) => setBio(event.target.value)}
                          value={bio}
                        />
                      </label>
                    )}
                  </>
                )}

                <label className="block text-sm font-medium">
                  Email address
                  <input
                    autoComplete="email"
                    className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none transition placeholder:text-stone-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    type="email"
                    value={email}
                  />
                </label>

                <label className="block text-sm font-medium">
                  Password
                  <input
                    autoComplete={mode === "register" ? "new-password" : "current-password"}
                    className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none transition placeholder:text-stone-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    maxLength={72}
                    minLength={mode === "register" ? 12 : undefined}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    type="password"
                    value={password}
                  />
                  {mode === "register" && (
                    <span className="mt-1 block text-xs font-normal text-stone-500">
                      Use at least 12 characters.
                    </span>
                  )}
                </label>

                {error && (
                  <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
                    {error}
                  </p>
                )}

                <button
                  className="w-full rounded-xl bg-teal-800 px-5 py-3.5 font-semibold text-white transition hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isSubmitting}
                  type="submit"
                >
                  {isSubmitting
                    ? "Please wait…"
                    : mode === "register"
                      ? "Create account"
                      : "Sign in"}
                </button>
              </form>
              <p className="mt-6 text-center text-xs leading-5 text-stone-500">
                Your access token stays in memory and is cleared when you sign out or reload this
                page.
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

export default App;
