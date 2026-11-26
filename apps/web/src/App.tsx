import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BrowsePage, DetailPage, DiscoveryHome, SearchPage } from "./views/Discovery.tsx";
import GuideApplicationPage from "./views/GuideApplication.tsx";
import GuideBusinessContactPage from "./views/GuideBusinessContact.tsx";
import GuideServicesPage from "./views/GuideServices.tsx";
import GuideDiscoveryPage from "./views/Guides.tsx";
import GuideServiceDiscoveryPage from "./views/GuideServiceDiscovery.tsx";
import TouristRequestsPage from "./views/TouristRequests.tsx";
import GuideRequestsPage from "./views/GuideRequests.tsx";
import TouristBookingsPage from "./views/TouristBookings.tsx";
import GuideBookingsPage from "./views/GuideBookings.tsx";
import AdminDashboardPage from "./views/AdminDashboard.tsx";
import AdminModerationPage from "./views/AdminModeration.tsx";
import AdminTourismPage from "./views/AdminTourism.tsx";
import AdminUsersPage from "./views/AdminUsers.tsx";
import AdminOversightPage from "./views/AdminOversight.tsx";
import ThemeControl from "./components/ThemeControl.tsx";
import { resolveWorkspaceAccess } from "./auth/workspace-access.ts";
import {
  authenticate,
  getCrossTabSessionStatus,
  getAuthSession,
  initializeCrossTabAuthSync,
  logoutAuthSession,
  retryCrossTabSessionSync,
  restoreAuthSession,
  subscribeToAuthSession,
  subscribeToCrossTabSessionStatus,
  type AuthSession,
  type CrossTabSessionStatus,
} from "./api/session.ts";
import {
  createBrowserThemeController,
  readThemePreference,
  type ThemeController,
  type ThemePreference,
} from "./theme.ts";

const MapDiscovery = lazy(() => import("./views/MapDiscovery.tsx"));

type Role = "TOURIST" | "GUIDE" | "ADMIN";
type RegistrationRole = "TOURIST" | "GUIDE";

const guideDashboardDestinations = [
  { label: "My Profile", href: "/guide/application" },
  { label: "Business Contact", href: "/guide/contact" },
  { label: "My Services", href: "/guide/services" },
  { label: "Incoming Requests", href: "/guide/requests" },
  { label: "Incoming Bookings", href: "/guide/bookings" },
] as const;

function guideDestinationIsActive(currentPath: string, href: string) {
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

function WorkspaceGate({
  requiredRole,
  session,
  authStatus,
  crossTabStatus,
  onNavigate,
  onRetry,
  children,
}: {
  requiredRole: Role;
  session: AuthSession | null;
  authStatus: "restoring" | "ready" | "error";
  crossTabStatus: CrossTabSessionStatus;
  onNavigate: (path: string) => void;
  onRetry: () => void;
  children: ReactNode;
}) {
  const access = resolveWorkspaceAccess(
    requiredRole,
    session?.user.role ?? null,
    authStatus,
    crossTabStatus,
  );
  if (access === "loading") {
    return (
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8" role="status">
        Restoring your secure session…
      </main>
    );
  }
  if (access === "retry") {
    return (
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
        <section className="rounded-3xl bg-white p-7 shadow-sm sm:p-10">
          <h1 className="text-3xl font-bold">Session check unavailable</h1>
          <p className="mt-3 leading-7 text-stone-600">
            We could not confirm the current account. Private actions are paused; this does not mean
            your credentials were rejected.
          </p>
          <button
            className="mt-6 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
            onClick={onRetry}
            type="button"
          >
            Retry session check
          </button>
        </section>
      </main>
    );
  }
  if (access === "allowed") return children;
  const roleLabel =
    requiredRole === "TOURIST" ? "tourist" : requiredRole === "GUIDE" ? "guide" : "administrator";
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
      <section className="rounded-3xl bg-white p-7 shadow-sm sm:p-10">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-800">
          Private workspace
        </p>
        <h1 className="mt-3 text-3xl font-bold">Sign in as a {roleLabel}</h1>
        <p className="mt-3 leading-7 text-stone-600">
          This area is available only to an authenticated {roleLabel} account.{" "}
          {session
            ? `Your current account is ${session.user.role.toLowerCase()}; sign out first, then sign in with the appropriate account.`
            : "Sign in to continue."}
        </p>
        {!session && (
          <button
            className="mt-6 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
            onClick={() => onNavigate("/login")}
            type="button"
          >
            Sign in
          </button>
        )}
      </section>
    </main>
  );
}

function SiteHeader({
  onNavigate,
  session,
  onSignOut,
  themePreference,
  onThemeChange,
  currentPath,
}: {
  onNavigate: (path: string) => void;
  session: AuthSession | null;
  onSignOut: () => void;
  themePreference: ThemePreference;
  onThemeChange: (preference: ThemePreference) => void;
  currentPath: string;
}) {
  const [guideDropdownOpen, setGuideDropdownOpen] = useState(false);
  const [mobileGuideOpen, setMobileGuideOpen] = useState(
    () => session?.user.role === "GUIDE" && currentPath.startsWith("/guide/"),
  );
  const guideDropdownRef = useRef<HTMLDivElement>(null);
  const guideDropdownTriggerRef = useRef<HTMLButtonElement>(null);
  const guideDropdownMenuRef = useRef<HTMLDivElement>(null);
  const activeGuideDestination = guideDashboardDestinations.find(({ href }) =>
    guideDestinationIsActive(currentPath, href),
  );

  useEffect(() => {
    if (!guideDropdownOpen) return;
    guideDropdownMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();

    function onPointerDown(event: PointerEvent) {
      if (!guideDropdownRef.current?.contains(event.target as Node)) {
        setGuideDropdownOpen(false);
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [guideDropdownOpen]);

  useEffect(() => {
    setGuideDropdownOpen(false);
    setMobileGuideOpen(session?.user.role === "GUIDE" && currentPath.startsWith("/guide/"));
  }, [currentPath, session?.user.role]);

  function closeGuideDropdown(restoreFocus: boolean) {
    setGuideDropdownOpen(false);
    if (restoreFocus) guideDropdownTriggerRef.current?.focus();
  }

  return (
    <header className="naitour-glass-header sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8 lg:px-10">
        <button
          className="flex items-center gap-2 text-left"
          onClick={() => onNavigate("/")}
          type="button"
          aria-label="NaiTour discovery home"
        >
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-800 text-lg font-bold text-white">
            N
          </span>
          <span>
            <span className="block text-lg font-bold leading-5 text-stone-900">NaiTour</span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-800">
              Nairobi, locally
            </span>
          </span>
        </button>
        <nav className="hidden items-center gap-3 lg:flex lg:gap-5" aria-label="Main navigation">
          <button
            className="text-sm font-semibold text-stone-700 hover:text-teal-800"
            onClick={() => onNavigate("/attractions")}
            type="button"
          >
            Attractions
          </button>
          <button
            className="text-sm font-semibold text-stone-700 hover:text-teal-800"
            onClick={() => onNavigate("/activities")}
            type="button"
          >
            Activities
          </button>
          <button
            className="text-sm font-semibold text-stone-700 hover:text-teal-800"
            onClick={() => onNavigate("/map")}
            type="button"
          >
            Map
          </button>
          <button
            className="text-sm font-semibold text-stone-700 hover:text-teal-800"
            onClick={() => onNavigate("/guides")}
            type="button"
          >
            Guides
          </button>
          <button
            className="text-sm font-semibold text-stone-700 hover:text-teal-800"
            onClick={() => onNavigate("/services")}
            type="button"
          >
            Guide services
          </button>
          <ThemeControl
            className="ml-1"
            compact
            onChange={onThemeChange}
            preference={themePreference}
          />
          {session?.user.role === "GUIDE" && (
            <div className="relative" ref={guideDropdownRef}>
              <button
                ref={guideDropdownTriggerRef}
                className={`flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${activeGuideDestination ? "text-teal-900 underline decoration-2 underline-offset-4" : "text-teal-800 hover:text-teal-900"}`}
                onClick={() => setGuideDropdownOpen((open) => !open)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && guideDropdownOpen) closeGuideDropdown(true);
                }}
                type="button"
                aria-expanded={guideDropdownOpen}
                aria-controls="guide-dashboard-menu"
                aria-label={`Guide Dashboard${activeGuideDestination ? `, current section: ${activeGuideDestination.label}` : ""}`}
              >
                Guide Dashboard
                <span aria-hidden="true" className="text-xs">
                  {guideDropdownOpen ? "▴" : "▾"}
                </span>
              </button>
              <div
                id="guide-dashboard-menu"
                ref={guideDropdownMenuRef}
                className="naitour-glass-menu absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-stone-200 bg-white p-2 shadow-xl"
                aria-label="Guide Dashboard destinations"
                role="group"
                hidden={!guideDropdownOpen}
                onKeyDown={(event) => {
                  if (event.key === "Escape") closeGuideDropdown(true);
                }}
              >
                {guideDashboardDestinations.map(({ label, href }) => {
                  const isActive = guideDestinationIsActive(currentPath, href);
                  return (
                    <button
                      key={href}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${isActive ? "bg-teal-50 text-teal-900" : "text-stone-700 hover:bg-stone-50 hover:text-teal-900"}`}
                      onClick={() => {
                        onNavigate(href);
                        closeGuideDropdown(true);
                      }}
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                    >
                      {label}
                      {isActive && <span className="text-xs font-medium">Current page</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {session?.user.role === "TOURIST" && (
            <>
              <button
                className="text-sm font-semibold text-teal-800 hover:text-teal-900"
                onClick={() => onNavigate("/tourist/requests")}
                type="button"
              >
                My requests
              </button>
              <button
                className="text-sm font-semibold text-teal-800 hover:text-teal-900"
                onClick={() => onNavigate("/tourist/bookings")}
                type="button"
              >
                My Bookings
              </button>
            </>
          )}
          {session?.user.role === "ADMIN" && (
            <button
              className="text-sm font-semibold text-teal-800 hover:text-teal-900"
              onClick={() => onNavigate("/admin")}
              type="button"
            >
              Admin Dashboard
            </button>
          )}
        </nav>
        <div className="flex items-center gap-2">
          {session ? (
            <>
              <span className="hidden max-w-36 truncate text-xs font-medium text-stone-600 sm:block">
                Hi, {session.user.profile?.displayName ?? session.user.email}
              </span>
              <button
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                onClick={onSignOut}
                type="button"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <button
                className="rounded-lg px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100"
                onClick={() => onNavigate("/login")}
                type="button"
              >
                Sign in
              </button>
              <button
                className="rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-900 sm:px-4"
                onClick={() => onNavigate("/register")}
                type="button"
              >
                Create account
              </button>
            </>
          )}
        </div>
      </div>
      <nav
        className="naitour-glass-mobile-nav flex flex-wrap items-center justify-start gap-x-4 gap-y-2 border-t border-stone-100 px-5 py-2 lg:hidden"
        aria-label="Explore NaiTour"
      >
        <button
          className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700"
          onClick={() => onNavigate("/attractions")}
          type="button"
        >
          Attractions
        </button>
        <button
          className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700"
          onClick={() => onNavigate("/activities")}
          type="button"
        >
          Activities
        </button>
        <button
          className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700"
          onClick={() => onNavigate("/map")}
          type="button"
        >
          Map
        </button>
        <button
          className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700"
          onClick={() => onNavigate("/guides")}
          type="button"
        >
          Guides
        </button>
        <button
          className="shrink-0 whitespace-nowrap text-sm font-semibold text-stone-700"
          onClick={() => onNavigate("/services")}
          type="button"
        >
          Guide services
        </button>
        <ThemeControl className="ml-auto" onChange={onThemeChange} preference={themePreference} />
        {session?.user.role === "GUIDE" && (
          <button
            className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold ${mobileGuideOpen || activeGuideDestination ? "bg-teal-50 text-teal-900" : "text-teal-800"}`}
            onClick={() => setMobileGuideOpen((open) => !open)}
            type="button"
            aria-expanded={mobileGuideOpen}
            aria-controls="mobile-guide-dashboard"
          >
            Guide Dashboard
          </button>
        )}
        {session?.user.role === "TOURIST" && (
          <>
            <button
              className="shrink-0 whitespace-nowrap text-sm font-semibold text-teal-800"
              onClick={() => onNavigate("/tourist/requests")}
              type="button"
            >
              My requests
            </button>
            <button
              className="shrink-0 whitespace-nowrap text-sm font-semibold text-teal-800"
              onClick={() => onNavigate("/tourist/bookings")}
              type="button"
            >
              My Bookings
            </button>
          </>
        )}
        {session?.user.role === "ADMIN" && (
          <button
            className="shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold text-teal-800"
            onClick={() => onNavigate("/admin")}
            type="button"
          >
            Admin Dashboard
          </button>
        )}
      </nav>
      {session?.user.role === "GUIDE" && (
        <nav
          id="mobile-guide-dashboard"
          className="naitour-glass-panel border-t border-teal-100 bg-teal-50/70 px-5 py-3 lg:hidden sm:px-8"
          aria-label="Guide Dashboard"
          hidden={!mobileGuideOpen}
        >
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-teal-900">
            Guide Dashboard
          </p>
          <div className="flex flex-wrap gap-2">
            {guideDashboardDestinations.map(({ label, href }) => {
              const isActive = guideDestinationIsActive(currentPath, href);
              return (
                <button
                  key={href}
                  className={`rounded-xl px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${isActive ? "bg-teal-800 text-white" : "bg-white text-teal-900 hover:bg-teal-100"}`}
                  onClick={() => onNavigate(href)}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}

function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [search, setSearch] = useState(window.location.search);
  const [mode, setMode] = useState<"login" | "register">(
    window.location.pathname === "/register" ? "register" : "login",
  );
  const [role, setRole] = useState<RegistrationRole>("TOURIST");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [bio, setBio] = useState("");
  const [session, setSession] = useState<AuthSession | null>(getAuthSession());
  const [authStatus, setAuthStatus] = useState<"restoring" | "ready" | "error">("restoring");
  const [crossTabStatus, setCrossTabStatus] = useState<CrossTabSessionStatus>(
    getCrossTabSessionStatus(),
  );
  const [error, setError] = useState("");
  const [sessionNotice, setSessionNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [themePreference, setThemePreference] = useState<ThemePreference>(() =>
    readThemePreference(),
  );
  const themeControllerRef = useRef<ThemeController | null>(null);

  useEffect(() => {
    const controller = createBrowserThemeController();
    themeControllerRef.current = controller;
    const unsubscribe = controller.subscribe(setThemePreference);
    setThemePreference(controller.preference);
    return () => {
      unsubscribe();
      controller.destroy();
      themeControllerRef.current = null;
    };
  }, []);

  function changeTheme(preference: ThemePreference) {
    setThemePreference(preference);
    themeControllerRef.current?.setPreference(preference);
  }

  useEffect(() => {
    const onLocationChange = () => {
      setPath(window.location.pathname);
      setSearch(window.location.search);
      if (window.location.pathname === "/register") setMode("register");
      if (window.location.pathname === "/login") setMode("login");
    };
    window.addEventListener("popstate", onLocationChange);
    window.addEventListener("naitour:navigate", onLocationChange);
    return () => {
      window.removeEventListener("popstate", onLocationChange);
      window.removeEventListener("naitour:navigate", onLocationChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const stopCrossTabSync = initializeCrossTabAuthSync();
    const unsubscribe = subscribeToAuthSession((nextSession) => {
      if (active) setSession(nextSession);
    });
    const unsubscribeCrossTabStatus = subscribeToCrossTabSessionStatus((status) => {
      if (active) setCrossTabStatus(status);
    });
    restoreAuthSession()
      .then(() => {
        if (active) setAuthStatus("ready");
      })
      .catch(() => {
        if (active) setAuthStatus("error");
      });
    return () => {
      active = false;
      unsubscribe();
      unsubscribeCrossTabStatus();
      stopCrossTabSync();
    };
  }, []);

  function navigate(nextPath: string) {
    if (`${window.location.pathname}${window.location.search}` !== nextPath)
      window.history.pushState({}, "", nextPath);
    setPath(window.location.pathname);
    setSearch(window.location.search);
    if (window.location.pathname === "/register") setMode("register");
    if (window.location.pathname === "/login") setMode("login");
    window.dispatchEvent(new Event("naitour:navigate"));
    setError("");
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const isRegistering = mode === "register";
      const authenticatedSession = await authenticate(
        mode,
        isRegistering
          ? { displayName, email, password, role, ...(role === "GUIDE" && bio ? { bio } : {}) }
          : { email, password },
      );
      setAuthStatus("ready");
      setPassword("");
      if (!isRegistering && authenticatedSession.user.role === "ADMIN") navigate("/admin");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to reach the NaiTour API.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function signOut() {
    setPassword("");
    setError("");
    setSessionNotice("");
    navigate("/");
    try {
      await logoutAuthSession();
    } catch {
      setSessionNotice(
        "You are signed out on this page, but the server could not confirm session revocation.",
      );
    }
  }

  async function retrySessionRestore() {
    setAuthStatus("restoring");
    try {
      await restoreAuthSession();
      setAuthStatus("ready");
    } catch {
      setAuthStatus("error");
    }
  }

  const authRoute = path === "/login" || path === "/register" || path === "/account";
  const detailMatch = path.match(/^\/(attractions|activities)\/([^/]+)$/);
  const guideDetailMatch = path.match(/^\/guides\/([^/]+)$/);
  const guideServiceDetailMatch = path.match(/^\/services\/([^/]+)$/);
  const touristRequestMatch = path.match(/^\/tourist\/requests(?:\/([^/]+))?$/);
  const guideRequestMatch = path.match(/^\/guide\/requests(?:\/([^/]+))?$/);
  const touristBookingMatch = path.match(/^\/tourist\/bookings(?:\/([^/]+))?$/);
  const guideBookingMatch = path.match(/^\/guide\/bookings(?:\/([^/]+))?$/);
  const adminGuideModerationMatch = path.match(/^\/admin\/guides(?:\/([^/]+))?$/);
  const adminServiceModerationMatch = path.match(/^\/admin\/services(?:\/([^/]+))?$/);
  const retryProtectedSession = () => {
    if (crossTabStatus === "error") retryCrossTabSessionSync();
    else void retrySessionRestore();
  };

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900" data-route={`${path}${search}`}>
      <SiteHeader
        onNavigate={navigate}
        session={session}
        onSignOut={signOut}
        themePreference={themePreference}
        onThemeChange={changeTheme}
        currentPath={path}
      />
      {sessionNotice && (
        <p className="bg-amber-50 px-5 py-3 text-center text-sm text-amber-900" role="alert">
          {sessionNotice}
        </p>
      )}
      {crossTabStatus === "syncing" && (
        <p className="bg-teal-50 px-5 py-3 text-center text-sm text-teal-900" role="status">
          Checking for an account change in another NaiTour tab…
        </p>
      )}
      {crossTabStatus === "error" && (
        <div
          className="flex flex-wrap items-center justify-center gap-3 bg-amber-50 px-5 py-3 text-center text-sm text-amber-900"
          role="alert"
        >
          <span>
            We could not confirm the account change. Private actions are paused; your sign-in was
            not treated as invalid.
          </span>
          <button
            className="rounded-lg border border-amber-800 px-3 py-1.5 font-semibold hover:bg-amber-100"
            onClick={retryCrossTabSessionSync}
            type="button"
          >
            Retry session check
          </button>
        </div>
      )}
      {authRoute ? (
        session ? (
          <main className="min-h-[calc(100vh-72px)] px-4 py-10 sm:px-6 sm:py-16">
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
                <p className="mt-12 text-sm text-teal-200">
                  A local guide to a city full of stories.
                </p>
              </section>
              <section className="p-6 sm:p-10 md:p-12">
                <div className="flex min-h-[24rem] flex-col justify-center">
                  <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-700">
                    Signed in as {session.user.role.toLowerCase()}
                  </p>
                  <h2 className="mt-3 text-3xl font-bold">
                    Karibu, {session.user.profile?.displayName ?? session.user.email}
                  </h2>
                  <p className="mt-3 break-all text-stone-600">{session.user.email}</p>
                  <p className="mt-6 rounded-xl bg-teal-50 p-4 text-sm leading-6 text-teal-900">
                    Your account and profile are ready. You can continue exploring Nairobi’s
                    published attractions and activities.
                  </p>
                  <button
                    className="mt-8 w-fit rounded-xl border border-stone-300 px-5 py-3 font-semibold transition hover:bg-stone-50"
                    onClick={() => navigate("/")}
                    type="button"
                  >
                    Continue exploring
                  </button>
                  {session.user.role === "GUIDE" && (
                    <>
                      <button
                        className="mt-3 w-fit rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900"
                        onClick={() => navigate("/guide/application")}
                        type="button"
                      >
                        Manage guide application
                      </button>
                      <button
                        className="mt-3 w-fit rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 transition hover:bg-stone-50"
                        onClick={() => navigate("/guide/services")}
                        type="button"
                      >
                        Manage my services
                      </button>
                    </>
                  )}
                  {session.user.role === "ADMIN" && (
                    <button
                      className="mt-3 w-fit rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900"
                      onClick={() => navigate("/admin")}
                      type="button"
                    >
                      Open Admin Dashboard
                    </button>
                  )}
                </div>
              </section>
            </div>
          </main>
        ) : (
          <main className="min-h-[calc(100vh-72px)] px-4 py-10 sm:px-6 sm:py-16">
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
                <p className="mt-12 text-sm text-teal-200">
                  A local guide to a city full of stories.
                </p>
              </section>
              <section className="p-6 sm:p-10 md:p-12" aria-live="polite">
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
                      if (path !== "/login") navigate("/login");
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
                      if (path !== "/register") navigate("/register");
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
                          onChange={(event) => setRole(event.target.value as RegistrationRole)}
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
                  Your access token stays in memory. A secure, HttpOnly session restores sign-in
                  after a page refresh.
                </p>
              </section>
            </div>
          </main>
        )
      ) : (
        <div className="naitour-route-enter" key={`${path}${search}`}>
          {path === "/attractions" ? (
            <BrowsePage kind="attractions" onNavigate={navigate} />
          ) : path === "/activities" ? (
            <BrowsePage kind="activities" onNavigate={navigate} />
          ) : path === "/search" ? (
            <SearchPage onNavigate={navigate} search={search} />
          ) : path === "/guides" ? (
            <GuideDiscoveryPage onNavigate={navigate} search={search} />
          ) : guideDetailMatch ? (
            <GuideDiscoveryPage guideId={guideDetailMatch[1]} onNavigate={navigate} />
          ) : path === "/services" ? (
            <GuideServiceDiscoveryPage onNavigate={navigate} search={search} />
          ) : adminGuideModerationMatch || adminServiceModerationMatch ? (
            <WorkspaceGate
              requiredRole="ADMIN"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <AdminModerationPage route={path} onNavigate={navigate} />
            </WorkspaceGate>
          ) : path === "/admin/tourism" ? (
            <WorkspaceGate
              requiredRole="ADMIN"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <AdminTourismPage onNavigate={navigate} />
            </WorkspaceGate>
          ) : path === "/admin/users" ? (
            <WorkspaceGate
              requiredRole="ADMIN"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <AdminUsersPage onNavigate={navigate} />
            </WorkspaceGate>
          ) : path === "/admin/oversight" ? (
            <WorkspaceGate
              requiredRole="ADMIN"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <AdminOversightPage onNavigate={navigate} />
            </WorkspaceGate>
          ) : path === "/admin" ? (
            <WorkspaceGate
              requiredRole="ADMIN"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <AdminDashboardPage onNavigate={navigate} />
            </WorkspaceGate>
          ) : guideServiceDetailMatch ? (
            <GuideServiceDiscoveryPage
              key={`${session?.user.id ?? "guest"}:${guideServiceDetailMatch[1]}`}
              onNavigate={navigate}
              serviceId={guideServiceDetailMatch[1]}
              session={session}
              authReady={authStatus === "ready" && crossTabStatus === "idle"}
              authUnavailable={authStatus === "error" || crossTabStatus === "error"}
              onRetryAuth={retryProtectedSession}
            />
          ) : touristRequestMatch ? (
            <WorkspaceGate
              requiredRole="TOURIST"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <TouristRequestsPage
                key={`${session?.user.id ?? "guest"}:${touristRequestMatch[1] ?? "list"}`}
                onNavigate={navigate}
                requestId={touristRequestMatch[1]}
              />
            </WorkspaceGate>
          ) : guideRequestMatch ? (
            <WorkspaceGate
              requiredRole="GUIDE"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <GuideRequestsPage
                key={`${session?.user.id ?? "guest"}:${guideRequestMatch[1] ?? "list"}`}
                onNavigate={navigate}
                requestId={guideRequestMatch[1]}
              />
            </WorkspaceGate>
          ) : touristBookingMatch ? (
            <WorkspaceGate
              requiredRole="TOURIST"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <TouristBookingsPage
                key={`${session?.user.id ?? "guest"}:${touristBookingMatch[1] ?? "list"}`}
                onNavigate={navigate}
                bookingId={touristBookingMatch[1]}
              />
            </WorkspaceGate>
          ) : guideBookingMatch ? (
            <WorkspaceGate
              requiredRole="GUIDE"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <GuideBookingsPage
                key={`${session?.user.id ?? "guest"}:${guideBookingMatch[1] ?? "list"}`}
                onNavigate={navigate}
                bookingId={guideBookingMatch[1]}
              />
            </WorkspaceGate>
          ) : path === "/guide/services" ? (
            authStatus === "restoring" || crossTabStatus === "syncing" ? (
              <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8" role="status">
                {crossTabStatus === "syncing"
                  ? "Checking for an account change in another NaiTour tab…"
                  : "Restoring your secure session…"}
              </main>
            ) : authStatus === "error" || crossTabStatus === "error" ? (
              <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
                <section className="rounded-3xl bg-white p-7 shadow-sm sm:p-10">
                  <h1 className="text-3xl font-bold">Session check unavailable</h1>
                  <p className="mt-3 leading-7 text-stone-600">
                    We could not confirm the current account. Private guide actions are paused; this
                    does not mean your credentials were rejected.
                  </p>
                  <button
                    className="mt-6 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
                    onClick={() => {
                      if (crossTabStatus === "error") retryCrossTabSessionSync();
                      else void retrySessionRestore();
                    }}
                    type="button"
                  >
                    Retry session check
                  </button>
                </section>
              </main>
            ) : session?.user.role === "GUIDE" ? (
              <GuideServicesPage key={session.user.id} />
            ) : (
              <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
                <section className="rounded-3xl bg-white p-7 shadow-sm sm:p-10">
                  <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-800">
                    Guide workspace
                  </p>
                  <h1 className="mt-3 text-3xl font-bold">Sign in as a guide</h1>
                  <p className="mt-3 leading-7 text-stone-600">
                    Service drafts and review information are private to their guide. Sign in with a
                    GUIDE account to continue.
                  </p>
                  <button
                    className="mt-6 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
                    onClick={() => navigate("/login")}
                    type="button"
                  >
                    Sign in
                  </button>
                </section>
              </main>
            )
          ) : path === "/map" ? (
            <Suspense
              fallback={
                <main
                  className="mx-auto max-w-7xl px-5 py-12 text-sm text-stone-600 sm:px-8 lg:px-10"
                  role="status"
                >
                  Loading the map experience…
                </main>
              }
            >
              <MapDiscovery onNavigate={navigate} />
            </Suspense>
          ) : path === "/guide/contact" ? (
            <WorkspaceGate
              requiredRole="GUIDE"
              session={session}
              authStatus={authStatus}
              crossTabStatus={crossTabStatus}
              onNavigate={navigate}
              onRetry={retryProtectedSession}
            >
              <GuideBusinessContactPage onNavigate={navigate} />
            </WorkspaceGate>
          ) : path === "/guide/application" ? (
            authStatus === "restoring" || crossTabStatus === "syncing" ? (
              <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8" role="status">
                {crossTabStatus === "syncing"
                  ? "Checking for an account change in another NaiTour tab…"
                  : "Restoring your secure session…"}
              </main>
            ) : authStatus === "error" || crossTabStatus === "error" ? (
              <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
                <section className="rounded-3xl bg-white p-7 shadow-sm sm:p-10">
                  <h1 className="text-3xl font-bold">Session check unavailable</h1>
                  <p className="mt-3 leading-7 text-stone-600">
                    We could not confirm the current account. Private guide actions are paused; this
                    does not mean your credentials were rejected.
                  </p>
                  <button
                    className="mt-6 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
                    onClick={() => {
                      if (crossTabStatus === "error") retryCrossTabSessionSync();
                      else void retrySessionRestore();
                    }}
                    type="button"
                  >
                    Retry session check
                  </button>
                </section>
              </main>
            ) : session?.user.role === "GUIDE" ? (
              <GuideApplicationPage key={session.user.id} isAuthenticated onNavigate={navigate} />
            ) : session ? (
              <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
                <section className="rounded-3xl bg-white p-7 shadow-sm sm:p-10">
                  <h1 className="text-3xl font-bold">Guide profile access</h1>
                  <p className="mt-3 leading-7 text-stone-600">
                    This private application area is available to GUIDE accounts only.
                  </p>
                  <button
                    className="mt-6 rounded-xl border border-stone-300 px-5 py-3 font-semibold hover:bg-stone-50"
                    onClick={() => navigate("/")}
                    type="button"
                  >
                    Continue exploring
                  </button>
                </section>
              </main>
            ) : (
              <GuideApplicationPage
                key="signed-out"
                isAuthenticated={false}
                onNavigate={navigate}
              />
            )
          ) : detailMatch ? (
            <DetailPage
              kind={detailMatch[1] as "attractions" | "activities"}
              slug={detailMatch[2]}
              onNavigate={navigate}
            />
          ) : (
            <DiscoveryHome onNavigate={navigate} />
          )}
        </div>
      )}
      <footer className="border-t border-stone-200 bg-white px-5 py-7 text-center text-sm text-stone-500">
        <span className="font-semibold text-teal-800">NaiTour</span> · Discover Nairobi, locally.
      </footer>
    </div>
  );
}

export default App;
