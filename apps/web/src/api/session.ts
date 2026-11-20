export type AuthUser = {
  id: string;
  email: string;
  role: "TOURIST" | "GUIDE" | "ADMIN";
  profile: { displayName: string; bio?: string | null } | null;
};

export type AuthSession = { accessToken: string; user: AuthUser };
export type AuthMode = "login" | "register";

export class AuthRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type CrossTabSessionStatus = "idle" | "syncing" | "error";
type CrossTabAuthMessage = {
  version: 1;
  type: "changed" | "logout";
  nonce: string;
};

let currentSession: AuthSession | null = null;
let refreshInFlight: Promise<AuthSession | null> | null = null;
let sessionRevision = 0;
const listeners = new Set<(session: AuthSession | null) => void>();
const crossTabStatusListeners = new Set<(status: CrossTabSessionStatus) => void>();
const refreshLockName = "naitour-auth-refresh";
const refreshLeaseKey = "naitour.auth.refresh-lock";
const crossTabChannelName = "naitour-auth-session";
const crossTabStorageKey = "naitour.auth.session-event";
let crossTabChannel: BroadcastChannel | null = null;
let crossTabCleanup: (() => void) | null = null;
let crossTabUsers = 0;
let crossTabStatus: CrossTabSessionStatus = "idle";
let crossTabGeneration = 0;
let crossTabLogoutGeneration = -1;
let crossTabSyncRequested = false;
let crossTabSyncInFlight: Promise<void> | null = null;

export function getAuthSession() {
  return currentSession;
}

export function setAuthSession(session: AuthSession | null) {
  sessionRevision += 1;
  currentSession = session;
  for (const listener of listeners) listener(session);
}

function invalidateForCrossTabChange() {
  sessionRevision += 1;
  currentSession = null;
  for (const listener of listeners) listener(null);
}

export function getCrossTabSessionStatus() {
  return crossTabStatus;
}

function setCrossTabSessionStatus(status: CrossTabSessionStatus) {
  crossTabStatus = status;
  for (const listener of crossTabStatusListeners) listener(status);
}

export function subscribeToCrossTabSessionStatus(
  listener: (status: CrossTabSessionStatus) => void,
) {
  crossTabStatusListeners.add(listener);
  return () => crossTabStatusListeners.delete(listener);
}

function isCrossTabAuthMessage(value: unknown): value is CrossTabAuthMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<CrossTabAuthMessage>;
  return (
    message.version === 1 &&
    (message.type === "changed" || message.type === "logout") &&
    typeof message.nonce === "string" &&
    message.nonce.length > 0 &&
    message.nonce.length <= 100
  );
}

function requestCrossTabSessionSync() {
  crossTabSyncRequested = true;
  setCrossTabSessionStatus("syncing");
  if (crossTabSyncInFlight) return;

  crossTabSyncInFlight = (async () => {
    while (crossTabSyncRequested) {
      crossTabSyncRequested = false;
      const generation = crossTabGeneration;
      let failed = false;
      try {
        await refreshAuthSession();
      } catch {
        failed = true;
      }
      if (generation !== crossTabGeneration) {
        if (crossTabLogoutGeneration === crossTabGeneration) {
          crossTabSyncRequested = false;
          setCrossTabSessionStatus("idle");
          break;
        }
        crossTabSyncRequested = true;
        continue;
      }
      setCrossTabSessionStatus(failed ? "error" : "idle");
    }
  })().finally(() => {
    crossTabSyncInFlight = null;
    if (crossTabSyncRequested) requestCrossTabSessionSync();
  });
}

function handleCrossTabAuthMessage(value: unknown) {
  if (!isCrossTabAuthMessage(value)) return;
  crossTabGeneration += 1;
  invalidateForCrossTabChange();

  if (value.type === "logout") {
    crossTabSyncRequested = false;
    crossTabLogoutGeneration = crossTabGeneration;
    setCrossTabSessionStatus("idle");
    return;
  }

  requestCrossTabSessionSync();
}

function parseCrossTabStorageEvent(value: string | null) {
  if (!value) return;
  try {
    handleCrossTabAuthMessage(JSON.parse(value) as unknown);
  } catch {
    // Ignore malformed same-origin storage notifications.
  }
}

export function initializeCrossTabAuthSync(): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (crossTabCleanup) {
    crossTabUsers += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      crossTabUsers -= 1;
      if (crossTabUsers === 0) {
        crossTabCleanup?.();
        crossTabCleanup = null;
      }
    };
  }

  const onMessage = (event: MessageEvent<unknown>) => handleCrossTabAuthMessage(event.data);
  if (typeof BroadcastChannel !== "undefined") {
    crossTabChannel = new BroadcastChannel(crossTabChannelName);
    crossTabChannel.addEventListener("message", onMessage);
    crossTabCleanup = () => {
      crossTabChannel?.removeEventListener("message", onMessage);
      crossTabChannel?.close();
      crossTabChannel = null;
    };
  } else {
    const onStorage = (event: StorageEvent) => {
      if (event.key === crossTabStorageKey) parseCrossTabStorageEvent(event.newValue);
    };
    window.addEventListener("storage", onStorage);
    crossTabCleanup = () => window.removeEventListener("storage", onStorage);
  }

  crossTabUsers = 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    crossTabUsers -= 1;
    if (crossTabUsers === 0) {
      crossTabCleanup?.();
      crossTabCleanup = null;
    }
  };
}

function notifyOtherTabs(type: CrossTabAuthMessage["type"]) {
  const nonce =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`;
  const message: CrossTabAuthMessage = { version: 1, type, nonce };

  try {
    if (crossTabChannel) {
      crossTabChannel.postMessage(message);
      return;
    }
    if (typeof BroadcastChannel !== "undefined") {
      const sender = new BroadcastChannel(crossTabChannelName);
      sender.postMessage(message);
      setTimeout(() => sender.close(), 0);
      return;
    }
    if (typeof window !== "undefined") {
      window.localStorage.setItem(crossTabStorageKey, JSON.stringify(message));
    }
  } catch {
    // Cross-tab signaling is best-effort; server-side identity checks remain authoritative.
  }
}

export function retryCrossTabSessionSync() {
  if (crossTabStatus === "error") requestCrossTabSessionSync();
}

export function subscribeToAuthSession(listener: (session: AuthSession | null) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function authRequestHeaders(json = false) {
  return {
    "X-NaiTour-Request": "1",
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

async function parseResponse(response: Response) {
  const payload = (await response.json().catch(() => ({}))) as {
    accessToken?: string;
    user?: AuthUser;
    error?: { code?: string; message?: string };
  };
  if (!response.ok || !payload.accessToken || !payload.user) {
    throw new AuthRequestError(
      payload.error?.message ?? "The authentication request could not be completed.",
      response.status,
      payload.error?.code ?? "AUTH_REQUEST_FAILED",
    );
  }
  return { accessToken: payload.accessToken, user: payload.user } satisfies AuthSession;
}

async function runWithRefreshLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(refreshLockName, { mode: "exclusive" }, operation);
  }

  // Fallback lease contains only a random lock owner and expiry; no credential or token is stored.
  if (typeof localStorage === "undefined") return operation();
  const owner =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`;
  const startedAt = Date.now();
  const leaseMs = 15_000;

  while (Date.now() - startedAt < 12_000) {
    try {
      const current = localStorage.getItem(refreshLeaseKey);
      let expiresAt = 0;
      if (current) {
        try {
          expiresAt = (JSON.parse(current) as { expiresAt?: number }).expiresAt ?? 0;
        } catch {
          expiresAt = 0;
        }
      }
      if (!current || expiresAt <= Date.now()) {
        localStorage.setItem(
          refreshLeaseKey,
          JSON.stringify({ owner, expiresAt: Date.now() + leaseMs }),
        );
        const claimed = localStorage.getItem(refreshLeaseKey);
        if (claimed && (JSON.parse(claimed) as { owner?: string }).owner === owner) {
          try {
            return await operation();
          } finally {
            const latest = localStorage.getItem(refreshLeaseKey);
            if (latest && (JSON.parse(latest) as { owner?: string }).owner === owner)
              localStorage.removeItem(refreshLeaseKey);
          }
        }
      }
    } catch {
      // Storage may be unavailable in a privacy-restricted context; retain in-tab single-flight.
      return operation();
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  throw new Error("Session restoration is busy in another NaiTour tab. Please retry.");
}

async function refreshUnderLock(): Promise<AuthSession | null> {
  return runWithRefreshLock(async () => {
    const startingRevision = sessionRevision;
    try {
      let response: Response;
      for (let attempt = 0; ; attempt += 1) {
        if (sessionRevision !== startingRevision) return currentSession;
        response = await fetch("/api/v1/auth/refresh", {
          method: "POST",
          credentials: "include",
          headers: authRequestHeaders(true),
          body: "{}",
        });
        if (sessionRevision !== startingRevision) return currentSession;
        if (response.status !== 409 || attempt >= 4) break;
        const conflict = (await response
          .clone()
          .json()
          .catch(() => ({}))) as {
          error?: { code?: string };
        };
        if (conflict.error?.code !== "REFRESH_IN_PROGRESS") break;
        await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
      }
      if (response.status === 409) {
        const conflict = (await response
          .clone()
          .json()
          .catch(() => ({}))) as {
          error?: { code?: string };
        };
        if (conflict.error?.code === "REFRESH_IN_PROGRESS") {
          throw new Error("Session refresh is still completing. Please retry shortly.");
        }
      }
      if (response.status === 401) {
        if (sessionRevision !== startingRevision) return currentSession;
        setAuthSession(null);
        return null;
      }
      if (sessionRevision !== startingRevision) return currentSession;
      const session = await parseResponse(response);
      if (sessionRevision !== startingRevision) return currentSession;
      setAuthSession(session);
      return session;
    } catch (error) {
      if (sessionRevision !== startingRevision) return currentSession;
      if (error instanceof AuthRequestError) throw error;
      throw new Error("NaiTour could not reach the server to restore your session.");
    }
  });
}

export function refreshAuthSession(): Promise<AuthSession | null> {
  if (!refreshInFlight) {
    refreshInFlight = refreshUnderLock().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export async function restoreAuthSession() {
  return refreshAuthSession();
}

export async function authenticate(mode: AuthMode, values: Record<string, unknown>) {
  let response: Response;
  try {
    response = await fetch(`/api/v1/auth/${mode === "register" ? "register" : "login"}`, {
      method: "POST",
      credentials: "include",
      headers: authRequestHeaders(true),
      body: JSON.stringify(values),
    });
  } catch {
    throw new Error("Unable to reach the NaiTour API. Check your connection and try again.");
  }
  const session = await parseResponse(response);
  setAuthSession(session);
  setCrossTabSessionStatus("idle");
  notifyOtherTabs("changed");
  return session;
}

export async function logoutAuthSession() {
  setAuthSession(null);
  let failure: Error | null = null;
  try {
    const response = await fetch("/api/v1/auth/logout", {
      method: "POST",
      credentials: "include",
      headers: authRequestHeaders(true),
      body: "{}",
    });
    if (!response.ok)
      throw new AuthRequestError(
        "The server could not confirm sign-out.",
        response.status,
        "LOGOUT_FAILED",
      );
  } catch (error) {
    failure = error instanceof Error ? error : new Error("The server could not confirm sign-out.");
  } finally {
    setAuthSession(null);
    setCrossTabSessionStatus("idle");
    notifyOtherTabs("logout");
  }
  if (failure) throw failure;
}

export async function authenticatedFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const session = currentSession;
  if (!session) throw new AuthRequestError("Sign in to continue.", 401, "UNAUTHENTICATED");

  const send = (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(input, { ...init, headers });
  };

  const response = await send(session.accessToken);
  if (response.status !== 401) return response;

  const refreshed =
    currentSession?.accessToken !== session.accessToken
      ? currentSession
      : await refreshAuthSession();
  if (!refreshed) return response;
  if (refreshed.user.id !== session.user.id) {
    throw new AuthRequestError(
      "Your account changed in another tab. This request was not retried; review and submit it again.",
      409,
      "AUTH_SESSION_CHANGED",
    );
  }
  return send(refreshed.accessToken);
}
