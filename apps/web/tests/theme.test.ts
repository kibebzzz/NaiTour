import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  createThemeController,
  parseThemePreference,
  readThemePreference,
  resolveThemePreference,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "../src/theme.ts";

class MemoryStorage {
  values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

class FakeMediaQuery {
  matches = false;
  listener: (() => void) | null = null;

  addEventListener(_type: "change", listener: () => void) {
    this.listener = listener;
  }

  removeEventListener() {
    this.listener = null;
  }

  change(matches: boolean) {
    this.matches = matches;
    this.listener?.();
  }
}

describe("theme preference behavior", () => {
  it("defaults missing or invalid preferences to System", () => {
    assert.equal(parseThemePreference(null), "system");
    assert.equal(parseThemePreference("sepia"), "system");
    assert.equal(readThemePreference(new MemoryStorage()), "system");
  });

  it("resolves System from the operating system while honoring explicit choices", () => {
    assert.equal(resolveThemePreference("system", true), "dark");
    assert.equal(resolveThemePreference("system", false), "light");
    assert.equal(resolveThemePreference("light", true), "light");
    assert.equal(resolveThemePreference("dark", false), "dark");
  });

  it("applies a saved preference before render and follows live system changes", () => {
    const storage = new MemoryStorage();
    storage.setItem(THEME_STORAGE_KEY, "system");
    const root = { dataset: {}, style: {} } as unknown as HTMLElement;
    const mediaQuery = new FakeMediaQuery();
    const controller = createThemeController({
      root,
      storage,
      mediaQuery: mediaQuery as unknown as MediaQueryList,
    });

    assert.equal(root.dataset.theme, "light");
    assert.equal(root.dataset.themePreference, "system");
    mediaQuery.change(true);
    assert.equal(root.dataset.theme, "dark");
    mediaQuery.change(false);
    assert.equal(root.dataset.theme, "light");
    controller.destroy();
  });

  it("persists explicit changes and does not let OS changes override them", () => {
    const storage = new MemoryStorage();
    const root = { dataset: {}, style: {} } as unknown as HTMLElement;
    const mediaQuery = new FakeMediaQuery();
    const controller = createThemeController({
      root,
      storage,
      mediaQuery: mediaQuery as unknown as MediaQueryList,
    });
    const updates: ThemePreference[] = [];
    controller.subscribe((preference) => updates.push(preference));

    controller.setPreference("dark");
    assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");
    assert.equal(root.dataset.theme, "dark");
    assert.equal(root.dataset.themePreference, "dark");
    mediaQuery.change(false);
    assert.equal(root.dataset.theme, "dark");
    assert.deepEqual(updates, ["dark"]);
    controller.destroy();
  });

  it("synchronizes preference changes from another same-origin tab", () => {
    const storage = new MemoryStorage();
    const root = { dataset: {}, style: {} } as unknown as HTMLElement;
    let storageListener: ((event: StorageEvent) => void) | null = null;
    const storageEvents = {
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        storageListener = listener as (event: StorageEvent) => void;
      },
      removeEventListener: () => {
        storageListener = null;
      },
    } as unknown as Window;
    const controller = createThemeController({
      root,
      storage,
      mediaQuery: new FakeMediaQuery() as unknown as MediaQueryList,
      storageEvents,
    });

    storageListener?.({ key: THEME_STORAGE_KEY, newValue: "dark" } as StorageEvent);
    assert.equal(controller.preference, "dark");
    assert.equal(root.dataset.theme, "dark");
    assert.equal(root.style.colorScheme, "dark");
    controller.destroy();
  });
});

describe("theme application integration", () => {
  const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const htmlSource = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

  it("bootstraps the saved theme in the document head before the React entrypoint", () => {
    assert.ok(htmlSource.indexOf("naitour:theme") < htmlSource.indexOf("/src/main.tsx"));
    assert.match(htmlSource, /dataset\.themePreference\s*=\s*preference/);
    assert.match(htmlSource, /prefers-color-scheme:\s*dark/);
  });

  it("keeps the color control in desktop and mobile navigation and preserves guide routes", () => {
    assert.equal((appSource.match(/<ThemeControl\b/g) ?? []).length, 2);
    for (const path of [
      "/guide/application",
      "/guide/contact",
      "/guide/services",
      "/guide/requests",
      "/attractions",
      "/activities",
      "/map",
      "/guides",
    ]) {
      assert.ok(appSource.includes(`"${path}"`), `Expected route ${path} to remain wired`);
    }
    assert.match(appSource, /session\?\.user\.role === "GUIDE"/);
  });

  it("provides centralized semantic tokens and theme-aware map controls", () => {
    assert.match(styles, /--nt-surface:/);
    assert.match(styles, /--nt-text-secondary:/);
    assert.match(styles, /html\[data-theme="dark"\]/);
    assert.match(styles, /leaflet-popup-content-wrapper/);
    assert.match(styles, /leaflet-control-attribution/);
    assert.match(styles, /\[class~="bg-rose-50"\]/);
    assert.match(styles, /\[class~="from-teal-100"\]/);
  });

  it("limits glass treatment to navigation and selected discovery surfaces", () => {
    for (const hook of [
      "naitour-glass-header",
      "naitour-glass-menu",
      "naitour-glass-mobile-nav",
      "naitour-glass-panel",
    ]) {
      assert.ok(appSource.includes(hook), `Expected ${hook} to be applied`);
      assert.ok(styles.includes(`.${hook}`), `Expected styles for ${hook}`);
    }
    assert.match(styles, /--nt-glass-nav-fallback:/);
    assert.match(styles, /--nt-glass-nav:/);
    assert.match(styles, /@supports \(\(backdrop-filter: blur\(1px\)\)/);
    assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.naitour-glass-header/);
    assert.ok(appSource.includes("flex flex-wrap items-center justify-start"));
    assert.doesNotMatch(appSource, /naitour-glass-mobile-nav[^"]*overflow-x-auto/);
  });

  it("uses glass only on homepage feature cards and contextual guide-service previews", () => {
    const contentCard = readFileSync(
      new URL("../src/components/ContentCard.tsx", import.meta.url),
      "utf8",
    );
    const discovery = readFileSync(new URL("../src/views/Discovery.tsx", import.meta.url), "utf8");
    const servicePreview = readFileSync(
      new URL("../src/components/PublicGuideServicePreview.tsx", import.meta.url),
      "utf8",
    );

    assert.match(contentCard, /glass \? "naitour-glass-feature"/);
    assert.match(discovery, /<ContentGrid items=\{items\} kind=\{kind\} glass \/>/);
    assert.match(servicePreview, /naitour-glass-context/);
  });
});
