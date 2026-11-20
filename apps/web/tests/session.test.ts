import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  authenticatedFetch,
  authenticate,
  getCrossTabSessionStatus,
  getAuthSession,
  initializeCrossTabAuthSync,
  logoutAuthSession,
  refreshAuthSession,
  retryCrossTabSessionSync,
  restoreAuthSession,
  setAuthSession,
  type AuthSession,
} from "../src/api/session.ts";

const originalFetch = globalThis.fetch;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalBroadcastChannel = Object.getOwnPropertyDescriptor(globalThis, "BroadcastChannel");
let stopCrossTabSync: (() => void) | null = null;

class FakeBroadcastChannel {
  static instances = new Set<FakeBroadcastChannel>();
  static messages: unknown[] = [];
  readonly name: string;
  private listeners = new Set<(event: MessageEvent<unknown>) => void>();

  constructor(name: string) {
    this.name = name;
    FakeBroadcastChannel.instances.add(this);
  }

  addEventListener(_type: "message", listener: (event: MessageEvent<unknown>) => void) {
    this.listeners.add(listener);
  }

  removeEventListener(_type: "message", listener: (event: MessageEvent<unknown>) => void) {
    this.listeners.delete(listener);
  }

  postMessage(data: unknown) {
    FakeBroadcastChannel.messages.push(structuredClone(data));
    for (const instance of FakeBroadcastChannel.instances) {
      if (instance === this || instance.name !== this.name) continue;
      queueMicrotask(() => {
        for (const listener of instance.listeners)
          listener({ data: structuredClone(data) } as MessageEvent<unknown>);
      });
    }
  }

  close() {
    FakeBroadcastChannel.instances.delete(this);
    this.listeners.clear();
  }
}

function installBroadcastChannel() {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    },
  });
  Object.defineProperty(globalThis, "BroadcastChannel", {
    configurable: true,
    value: FakeBroadcastChannel as unknown as typeof BroadcastChannel,
  });
  stopCrossTabSync = initializeCrossTabAuthSync();
  return new FakeBroadcastChannel("naitour-auth-session");
}

function installStorageFallback() {
  const values = new Map<string, string>();
  const listeners = new Set<(event: StorageEvent) => void>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage,
      addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === "storage") listeners.add(listener);
      },
      removeEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === "storage") listeners.delete(listener);
      },
    },
  });
  Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });
  stopCrossTabSync = initializeCrossTabAuthSync();
  return {
    getValues: () => values,
    dispatch: (newValue: string) => {
      for (const listener of listeners)
        listener({ key: "naitour.auth.session-event", newValue } as StorageEvent);
    },
  };
}

async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.fail("Timed out waiting for cross-tab session synchronization.");
}

function restoreBrowserGlobals() {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalBroadcastChannel)
    Object.defineProperty(globalThis, "BroadcastChannel", originalBroadcastChannel);
  else Reflect.deleteProperty(globalThis, "BroadcastChannel");
}
const session: AuthSession = {
  accessToken: "short-lived-access-token",
  user: {
    id: "tourist-id",
    email: "tourist@example.test",
    role: "TOURIST",
    profile: { displayName: "Nairobi Visitor" },
  },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  setAuthSession(null);
  stopCrossTabSync?.();
  stopCrossTabSync = null;
  for (const channel of FakeBroadcastChannel.instances) channel.close();
  FakeBroadcastChannel.messages = [];
  restoreBrowserGlobals();
});

describe("memory-only authentication session client", () => {
  it("restores the session after a page-state reset with an HttpOnly cookie request", async () => {
    const calls: RequestInit[] = [];
    globalThis.fetch = async (_input, init) => {
      calls.push(init ?? {});
      return jsonResponse(session);
    };

    setAuthSession(null);
    const restored = await restoreAuthSession();
    assert.equal(restored?.user.id, "tourist-id");
    assert.equal(getAuthSession()?.user.id, "tourist-id");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].credentials, "include");
    assert.equal(new Headers(calls[0].headers).get("X-NaiTour-Request"), "1");
    assert.equal(calls[0].body, "{}");
  });

  it("keeps network restoration failures distinct from an expired session", async () => {
    globalThis.fetch = async () => {
      throw new Error("offline");
    };
    await assert.rejects(restoreAuthSession(), /could not reach the server/i);
    assert.equal(getAuthSession(), null);
  });

  it("does not let a stale startup restoration response erase a newer login", async () => {
    let releaseRefresh!: (response: Response) => void;
    globalThis.fetch = async (input) => {
      if (String(input) === "/api/v1/auth/refresh")
        return new Promise<Response>((resolve) => {
          releaseRefresh = resolve;
        });
      return jsonResponse(session);
    };

    const restoration = restoreAuthSession();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await authenticate("login", { email: session.user.email, password: "test-password" });
    releaseRefresh(new Response(null, { status: 401 }));
    await restoration;
    assert.equal(getAuthSession()?.user.id, session.user.id);
  });

  it("shares concurrent in-tab refresh work", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return jsonResponse(session);
    };
    const [first, second] = await Promise.all([refreshAuthSession(), refreshAuthSession()]);
    assert.equal(calls, 1);
    assert.equal(first?.accessToken, session.accessToken);
    assert.equal(second?.accessToken, session.accessToken);
  });

  it("retries a retryable cross-tab refresh conflict without signing the user out", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) return jsonResponse({ error: { code: "REFRESH_IN_PROGRESS" } }, 409);
      return jsonResponse(session);
    };
    const restored = await refreshAuthSession();
    assert.equal(calls, 2);
    assert.equal(restored?.user.id, "tourist-id");
    assert.equal(getAuthSession()?.user.id, "tourist-id");
  });

  it("retries a protected request once after refreshing its expired access token", async () => {
    setAuthSession(session);
    const renewedSession: AuthSession = {
      ...session,
      accessToken: "fresh-access-token-456",
    };
    const seen: Array<{ url: string; authorization: string; credentials?: RequestCredentials }> =
      [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const authorization = new Headers(init?.headers).get("Authorization") ?? "";
      seen.push({ url, authorization, credentials: init?.credentials });
      if (url === "/protected" && authorization.includes(session.accessToken))
        return new Response(null, { status: 401 });
      if (url === "/api/v1/auth/refresh") return jsonResponse(renewedSession);
      return jsonResponse({ ok: true });
    };

    const response = await authenticatedFetch("/protected");
    assert.equal(response.status, 200);
    assert.deepEqual(
      seen.map((call) => call.url),
      ["/protected", "/api/v1/auth/refresh", "/protected"],
    );
    assert.equal(seen[1].credentials, "include");
    assert.match(seen[2].authorization, /^Bearer /);
  });

  it("does not retry User A's request with User B's refreshed token", async () => {
    setAuthSession(session);
    const otherUser: AuthSession = {
      accessToken: "user-b-access-token",
      user: {
        id: "guide-user-b",
        email: "guide-b@example.test",
        role: "GUIDE",
        profile: { displayName: "Guide B" },
      },
    };
    const calls: string[] = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url === "/api/v1/auth/refresh") return jsonResponse(otherUser);
      return new Response(null, { status: 401 });
    };

    await assert.rejects(
      authenticatedFetch("/api/v1/guide/application", {
        method: "PATCH",
        body: JSON.stringify({ displayName: "User A data" }),
      }),
      (error: unknown) =>
        error instanceof Error && "code" in error && error.code === "AUTH_SESSION_CHANGED",
    );
    assert.deepEqual(calls, ["/api/v1/guide/application", "/api/v1/auth/refresh"]);
    assert.equal(getAuthSession()?.user.id, otherUser.user.id);
  });

  it("broadcasts login without identity or credential data and syncs the shared cookie", async () => {
    installBroadcastChannel();
    const loggedInAs: AuthSession = {
      accessToken: "private-access-token",
      user: { ...session.user, id: "new-account", email: "private@example.test" },
    };
    globalThis.fetch = async (input) => {
      assert.equal(String(input), "/api/v1/auth/login");
      return jsonResponse(loggedInAs);
    };

    await authenticate("login", { email: "private@example.test", password: "do-not-broadcast" });
    const message = FakeBroadcastChannel.messages.at(-1) as Record<string, unknown>;
    assert.deepEqual(Object.keys(message).sort(), ["nonce", "type", "version"]);
    assert.equal(message.type, "changed");
    assert.equal(JSON.stringify(message).includes("private@example.test"), false);
    assert.equal(JSON.stringify(message).includes("private-access-token"), false);
    assert.equal(JSON.stringify(message).includes("do-not-broadcast"), false);
  });

  it("switches a stale tab to the account represented by the shared cookie", async () => {
    const peer = installBroadcastChannel();
    setAuthSession(session);
    const switched: AuthSession = {
      accessToken: "guide-access-token",
      user: {
        id: "guide-user-b",
        email: "guide-b@example.test",
        role: "GUIDE",
        profile: { displayName: "Guide B" },
      },
    };
    globalThis.fetch = async (input) => {
      assert.equal(String(input), "/api/v1/auth/refresh");
      return jsonResponse(switched);
    };

    peer.postMessage({ version: 1, type: "changed", nonce: "account-switch-test" });
    await waitFor(() => getAuthSession()?.user.id === switched.user.id);
    assert.equal(getCrossTabSessionStatus(), "idle");
  });

  it("uses a token-free storage event fallback when BroadcastChannel is unavailable", async () => {
    const storage = installStorageFallback();
    setAuthSession(session);
    const switched: AuthSession = {
      accessToken: "fallback-account-token",
      user: {
        id: "fallback-account",
        email: "fallback@example.test",
        role: "GUIDE",
        profile: { displayName: "Fallback Guide" },
      },
    };
    globalThis.fetch = async (input) => {
      assert.equal(String(input), "/api/v1/auth/refresh");
      return jsonResponse(switched);
    };

    storage.dispatch(JSON.stringify({ version: 1, type: "changed", nonce: "storage-event" }));
    await waitFor(() => getAuthSession()?.user.id === switched.user.id);
    assert.equal(getCrossTabSessionStatus(), "idle");

    globalThis.fetch = async () => jsonResponse(switched);
    await authenticate("login", { email: switched.user.email, password: "private-password" });
    const message = JSON.parse(
      storage.getValues().get("naitour.auth.session-event") ?? "{}",
    ) as Record<string, unknown>;
    assert.deepEqual(Object.keys(message).sort(), ["nonce", "type", "version"]);
    assert.equal(JSON.stringify(message).includes(switched.user.email), false);
    assert.equal(JSON.stringify(message).includes(switched.accessToken), false);
    assert.equal(JSON.stringify(message).includes("private-password"), false);
  });

  it("keeps cross-tab network failures retryable instead of treating them as invalid credentials", async () => {
    const peer = installBroadcastChannel();
    setAuthSession(session);
    let online = false;
    const restored: AuthSession = { ...session, accessToken: "restored-after-network-error" };
    globalThis.fetch = async () => {
      if (!online) throw new Error("offline");
      return jsonResponse(restored);
    };

    peer.postMessage({ version: 1, type: "changed", nonce: "temporary-network-error" });
    await waitFor(() => getCrossTabSessionStatus() === "error");
    assert.equal(getAuthSession(), null);

    online = true;
    retryCrossTabSessionSync();
    await waitFor(() => getCrossTabSessionStatus() === "idle" && getAuthSession() !== null);
    assert.equal(getAuthSession()?.user.id, session.user.id);
  });

  it("clears stale session state on a cross-tab logout without attempting restoration", async () => {
    const peer = installBroadcastChannel();
    setAuthSession(session);
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      return jsonResponse(session);
    };

    peer.postMessage({ version: 1, type: "logout", nonce: "logout-test" });
    await waitFor(() => getAuthSession() === null && getCrossTabSessionStatus() === "idle");
    assert.equal(requests, 0);
  });

  it("broadcasts logout without account data or credentials", async () => {
    installBroadcastChannel();
    setAuthSession(session);
    globalThis.fetch = async () => new Response(null, { status: 204 });

    await logoutAuthSession();
    const message = FakeBroadcastChannel.messages.at(-1) as Record<string, unknown>;
    assert.deepEqual(Object.keys(message).sort(), ["nonce", "type", "version"]);
    assert.equal(message.type, "logout");
    assert.equal(JSON.stringify(message).includes(session.user.email), false);
    assert.equal(JSON.stringify(message).includes(session.accessToken), false);
  });

  it("authenticates without persisting the access token and clears local state on logout", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return calls.length === 1 ? jsonResponse(session) : new Response(null, { status: 204 });
    };
    await authenticate("login", { email: "tourist@example.test", password: "test-password" });
    assert.equal(getAuthSession()?.accessToken, session.accessToken);
    assert.equal(calls[0].init.credentials, "include");
    await logoutAuthSession();
    assert.equal(getAuthSession(), null);
    assert.equal(calls[1].url, "/api/v1/auth/logout");
    assert.equal(calls[1].init.credentials, "include");
  });

  it("keeps local state cleared if server logout cannot be reached", async () => {
    setAuthSession(session);
    globalThis.fetch = async () => {
      throw new Error("offline");
    };
    await assert.rejects(logoutAuthSession());
    assert.equal(getAuthSession(), null);
  });
});
