export const THEME_STORAGE_KEY = "naitour:theme";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = Exclude<ThemePreference, "system">;

type ThemeStorage = Pick<Storage, "getItem" | "setItem">;
type ThemeRoot = Pick<HTMLElement, "dataset" | "style">;
type ThemeMediaQuery = Pick<MediaQueryList, "matches"> &
  Partial<
    Pick<
      MediaQueryList,
      "addEventListener" | "removeEventListener" | "addListener" | "removeListener"
    >
  >;
type ThemeStorageEvents = Pick<Window, "addEventListener" | "removeEventListener">;

export function parseThemePreference(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

export function readThemePreference(storage?: ThemeStorage | null): ThemePreference {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    return parseThemePreference(target?.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function resolveThemePreference(
  preference: ThemePreference,
  systemIsDark: boolean,
): ResolvedTheme {
  return preference === "system" ? (systemIsDark ? "dark" : "light") : preference;
}

export type ThemeController = {
  readonly preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  subscribe: (listener: (preference: ThemePreference) => void) => () => void;
  destroy: () => void;
};

export function createThemeController({
  root,
  storage,
  mediaQuery,
  storageEvents,
}: {
  root: ThemeRoot;
  storage: ThemeStorage | null;
  mediaQuery: ThemeMediaQuery;
  storageEvents?: ThemeStorageEvents;
}): ThemeController {
  let preference = readThemePreference(storage);
  const listeners = new Set<(next: ThemePreference) => void>();

  function apply() {
    const resolved = resolveThemePreference(preference, mediaQuery.matches);
    root.dataset.theme = resolved;
    root.dataset.themePreference = preference;
    root.style.colorScheme = resolved;
  }

  function notify() {
    for (const listener of listeners) listener(preference);
  }

  function onSystemChange() {
    if (preference === "system") apply();
  }

  function onStorageChange(event: StorageEvent) {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    preference = parseThemePreference(event.key === null ? null : event.newValue);
    apply();
    notify();
  }

  mediaQuery.addEventListener?.("change", onSystemChange);
  if (!mediaQuery.addEventListener) mediaQuery.addListener?.(onSystemChange);
  storageEvents?.addEventListener("storage", onStorageChange);
  apply();

  return {
    get preference() {
      return preference;
    },
    setPreference(nextPreference) {
      preference = nextPreference;
      try {
        storage?.setItem(THEME_STORAGE_KEY, preference);
      } catch {
        // A blocked or full local store should not prevent in-memory theme changes.
      }
      apply();
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      mediaQuery.removeEventListener?.("change", onSystemChange);
      if (!mediaQuery.removeEventListener) mediaQuery.removeListener?.(onSystemChange);
      storageEvents?.removeEventListener("storage", onStorageChange);
      listeners.clear();
    },
  };
}

export function createBrowserThemeController(): ThemeController {
  let storage: ThemeStorage | null = null;
  let mediaQuery: ThemeMediaQuery = { matches: false };

  try {
    storage = window.localStorage;
  } catch {
    // Theme selection remains available for the lifetime of this page.
  }

  try {
    if (typeof window.matchMedia === "function") {
      mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    }
  } catch {
    // Fall back to the light system palette when media queries are unavailable.
  }

  return createThemeController({
    root: document.documentElement,
    storage,
    mediaQuery,
    storageEvents: window,
  });
}
