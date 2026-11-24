import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  fetchCategories,
  fetchContent,
  fetchContentDetail,
  formatTourismPrice,
  type ContentFilters,
  type ContentKind,
  type MapLocationItem,
  type TourismContent,
} from "../api/tourism.ts";
import { ContentCard, EmptyState, ErrorState, LoadingState } from "../components/ContentCard.tsx";
import { MapComponentBoundary } from "../components/MapComponentBoundary.tsx";
import PublicGuideServicePreview from "../components/PublicGuideServicePreview.tsx";
import { fetchPublicGuides, type PublicGuide } from "../api/guides.ts";
import {
  fetchPublicGuideServices,
  formatPublicServicePrice,
  type PublicGuideService,
} from "../api/public-guide-services.ts";

const LazyLeafletMap = lazy(() => import("../components/LeafletMap.tsx"));

type RouteInfo = { path: string; search: string };
type DiscoveryProps = { onNavigate: (path: string) => void };

function RevealSection({ children, className = "", ...sectionProps }: ComponentProps<"section">) {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (!("IntersectionObserver" in window)) return;

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            section.setAttribute(
              "data-motion-state",
              section.contains(document.activeElement) ? "visible" : "entering",
            );
            observer.unobserve(section);
          }
        },
        { threshold: 0.08, rootMargin: "0px 0px -32px 0px" },
      );
      observer.observe(section);
      return () => observer.disconnect();
    } catch {
      // Motion is optional. If the browser cannot observe the section, leave it visible.
      section.removeAttribute("data-motion-state");
    }
  }, []);

  return (
    <section className={`naitour-reveal ${className}`.trim()} ref={sectionRef} {...sectionProps}>
      {children}
    </section>
  );
}

function readRoute(): RouteInfo {
  return { path: window.location.pathname, search: window.location.search };
}

function useResource<T>(load: (signal: AbortSignal) => Promise<T>, key: string) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    load(controller.signal)
      .then((next) => setValue(next))
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError(caught instanceof Error ? caught.message : "Please try again.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [key, refresh]); // key represents the stable request parameters.

  return { value, error, loading, retry: () => setRefresh((count) => count + 1) };
}

function kindLabel(kind: ContentKind) {
  return kind === "attractions" ? "Attractions" : "Activities";
}

function ContentGrid({
  items,
  kind,
  glass = false,
}: {
  items: TourismContent[];
  kind: ContentKind;
  glass?: boolean;
}) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <ContentCard content={item} key={item.id} kind={kind} glass={glass} />
      ))}
    </div>
  );
}

export function DiscoveryHome({ onNavigate }: DiscoveryProps) {
  const homeData = useResource(async (signal) => {
    const [categories, attractions, activities] = await Promise.all([
      fetchCategories(signal),
      fetchContent("attractions", { page: 1, pageSize: 3 }, signal),
      fetchContent("activities", { page: 1, pageSize: 3 }, signal),
    ]);
    return { categories, attractions: attractions.items, activities: activities.items };
  }, "home");
  const [query, setQuery] = useState("");

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    onNavigate(`/search${params.size ? `?${params}` : ""}`);
  }

  return (
    <main>
      <section className="relative overflow-hidden bg-teal-900 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-teal-700/80 via-teal-900 to-stone-950" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1.1fr_0.9fr] lg:px-10 lg:py-24">
          <div className="naitour-hero-copy">
            <p className="naitour-hero-item text-xs font-bold uppercase tracking-[0.24em] text-amber-200">
              Nairobi, seen differently
            </p>
            <h1 className="naitour-hero-item mt-5 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl lg:text-6xl">
              Find your own way into the city.
            </h1>
            <p className="naitour-hero-item mt-5 max-w-xl text-base leading-7 text-teal-50 sm:text-lg">
              From leafy paths and living history to new ways of seeing Nairobi, start with a place
              or experience that speaks to you.
            </p>
            <form
              className="naitour-hero-item mt-8 flex max-w-2xl flex-col gap-2 rounded-2xl bg-white p-2 shadow-xl shadow-stone-950/20 sm:flex-row"
              onSubmit={search}
              role="search"
            >
              <label className="sr-only" htmlFor="home-search">
                Search attractions, activities, guides and services
              </label>
              <input
                className="min-w-0 flex-1 rounded-xl px-4 py-3 text-stone-900 outline-none placeholder:text-stone-400 focus:ring-2 focus:ring-teal-700"
                id="home-search"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="What would you like to discover?"
                value={query}
              />
              <button
                className="rounded-xl bg-teal-800 px-6 py-3 font-semibold text-white transition hover:bg-teal-950"
                type="submit"
              >
                Search Nairobi
              </button>
            </form>
            <nav
              aria-label="Start exploring NaiTour"
              className="naitour-hero-item mt-5 flex flex-wrap gap-3"
            >
              <button
                className="rounded-full border border-white/30 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
                onClick={() => onNavigate("/attractions")}
                type="button"
              >
                Explore attractions <span aria-hidden="true">→</span>
              </button>
              <button
                className="rounded-full border border-white/30 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
                onClick={() => onNavigate("/activities")}
                type="button"
              >
                Explore activities <span aria-hidden="true">→</span>
              </button>
              <button
                className="rounded-full border border-white/30 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
                onClick={() => onNavigate("/guides")}
                type="button"
              >
                Meet verified guides
              </button>
              <button
                className="rounded-full border border-white/30 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
                onClick={() => onNavigate("/services")}
                type="button"
              >
                Guided experiences
              </button>
            </nav>
          </div>
          <div className="naitour-hero-panel hidden min-h-[300px] items-end rounded-[2rem] border border-white/20 bg-[linear-gradient(145deg,rgba(13,148,136,.55),rgba(15,23,42,.75)),radial-gradient(ellipse_at_70%_25%,rgba(253,230,138,.55),transparent_35%)] p-8 lg:flex">
            <div className="max-w-xs rounded-2xl border border-white/15 bg-stone-950/25 p-5 backdrop-blur-sm">
              <p className="text-sm font-semibold text-amber-200">Karibu Nairobi</p>
              <p className="mt-2 text-lg font-semibold leading-7">
                A city of green spaces, bold ideas and stories around every corner.
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-16 px-5 py-12 sm:px-8 sm:py-16 lg:px-10">
        <RevealSection aria-labelledby="category-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">
                Find your kind of Nairobi
              </p>
              <h2
                className="mt-2 text-2xl font-bold text-stone-900 sm:text-3xl"
                id="category-heading"
              >
                Explore by interest
              </h2>
            </div>
            <div className="flex gap-2 text-sm font-semibold">
              <button
                className="text-teal-800 hover:underline"
                onClick={() => onNavigate("/attractions")}
                type="button"
              >
                All attractions
              </button>
              <span className="text-stone-300">·</span>
              <button
                className="text-teal-800 hover:underline"
                onClick={() => onNavigate("/activities")}
                type="button"
              >
                All activities
              </button>
            </div>
          </div>
          <div className="mt-6">
            {homeData.loading ? (
              <div className="naitour-skeleton h-20 rounded-2xl bg-stone-200" />
            ) : homeData.error ? (
              <ErrorState message={homeData.error} onRetry={homeData.retry} />
            ) : homeData.value?.categories.length ? (
              <div className="flex flex-wrap gap-3">
                {homeData.value.categories.map((category) => (
                  <button
                    className="rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-teal-700 hover:bg-teal-50 hover:text-teal-900"
                    key={category.id}
                    onClick={() =>
                      onNavigate(`/search?category=${encodeURIComponent(category.slug)}`)
                    }
                    type="button"
                  >
                    {category.name}
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState
                title="Categories are on their way"
                message="There are no published discovery categories to browse yet."
              />
            )}
          </div>
        </RevealSection>

        <FeaturedSection
          title="Places worth a closer look"
          eyebrow="Published attractions"
          items={homeData.value?.attractions ?? []}
          kind="attractions"
          loading={homeData.loading}
          error={homeData.error}
          onRetry={homeData.retry}
          onBrowse={() => onNavigate("/attractions")}
        />
        <FeaturedSection
          title="Make a day of it"
          eyebrow="Published activities"
          items={homeData.value?.activities ?? []}
          kind="activities"
          loading={homeData.loading}
          error={homeData.error}
          onRetry={homeData.retry}
          onBrowse={() => onNavigate("/activities")}
        />
      </div>
    </main>
  );
}

function FeaturedSection({
  title,
  eyebrow,
  items,
  kind,
  loading,
  error,
  onRetry,
  onBrowse,
}: {
  title: string;
  eyebrow: string;
  items: TourismContent[];
  kind: ContentKind;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onBrowse: () => void;
}) {
  return (
    <RevealSection aria-labelledby={`${kind}-featured-heading`}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">{eyebrow}</p>
          <h2
            className="mt-2 text-2xl font-bold text-stone-900 sm:text-3xl"
            id={`${kind}-featured-heading`}
          >
            {title}
          </h2>
        </div>
        <button
          className="text-sm font-semibold text-teal-800 hover:underline"
          onClick={onBrowse}
          type="button"
        >
          See all {kindLabel(kind).toLowerCase()} <span aria-hidden="true">→</span>
        </button>
      </div>
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : items.length ? (
        <ContentGrid items={items} kind={kind} glass />
      ) : (
        <EmptyState
          title={`No ${kindLabel(kind).toLowerCase()} published yet`}
          message="We’ll show places and experiences here as soon as they are added to NaiTour."
        />
      )}
    </RevealSection>
  );
}

export function BrowsePage({ kind, onNavigate }: DiscoveryProps & { kind: ContentKind }) {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const update = () => setRoute(readRoute());
    window.addEventListener("popstate", update);
    window.addEventListener("naitour:navigate", update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener("naitour:navigate", update);
    };
  }, []);
  const params = new URLSearchParams(route.search);
  const initial = {
    q: params.get("q") ?? "",
    category: params.get("category") ?? "",
    location: params.get("location") ?? "",
    minPrice: params.get("minPrice") ?? "",
    maxPrice: params.get("maxPrice") ?? "",
    minDuration: params.get("minDuration") ?? "",
    maxDuration: params.get("maxDuration") ?? "",
  };
  const [form, setForm] = useState(initial);
  const [filters, setFilters] = useState<ContentFilters>({ ...initial, page: 1, pageSize: 9 });
  const [page, setPage] = useState(Number(params.get("page") || 1));
  const categories = useResource((signal) => fetchCategories(signal), "categories");
  const requestFilters = { ...filters, page };
  const requestKey = JSON.stringify(requestFilters);
  const results = useResource(
    (signal) => fetchContent(kind, requestFilters, signal),
    `${kind}:${requestKey}`,
  );

  useEffect(() => {
    const current = new URLSearchParams(window.location.search);
    setForm({
      q: current.get("q") ?? "",
      category: current.get("category") ?? "",
      location: current.get("location") ?? "",
      minPrice: current.get("minPrice") ?? "",
      maxPrice: current.get("maxPrice") ?? "",
      minDuration: current.get("minDuration") ?? "",
      maxDuration: current.get("maxDuration") ?? "",
    });
    setFilters({
      q: current.get("q") ?? undefined,
      category: current.get("category") ?? undefined,
      location: current.get("location") ?? undefined,
      minPrice: current.get("minPrice") ?? undefined,
      maxPrice: current.get("maxPrice") ?? undefined,
      minDuration: current.get("minDuration") ?? undefined,
      maxDuration: current.get("maxDuration") ?? undefined,
      page: 1,
      pageSize: 9,
    });
    setPage(Number(current.get("page") || 1));
  }, [route.search]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: ContentFilters = { page: 1, pageSize: 9 };
    (Object.keys(form) as (keyof typeof form)[]).forEach((key) => {
      if (form[key].trim()) next[key] = form[key].trim();
    });
    setPage(1);
    setFilters(next);
    const query = new URLSearchParams();
    Object.entries(next).forEach(([key, value]) => {
      if (key !== "page" && key !== "pageSize" && value) query.set(key, String(value));
    });
    onNavigate(`/${kind}${query.size ? `?${query}` : ""}`);
  }

  function changePage(nextPage: number) {
    setPage(nextPage);
    const next = new URLSearchParams(window.location.search);
    next.set("page", String(nextPage));
    onNavigate(`/${kind}?${next}`);
  }

  return (
    <main className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14 lg:px-10">
      <div className="mb-8 rounded-3xl bg-teal-900 px-6 py-9 text-white sm:px-10 sm:py-12">
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-200">
          Discover Nairobi
        </p>
        <h1 className="mt-3 text-3xl font-bold sm:text-4xl">
          Explore {kindLabel(kind).toLowerCase()}
        </h1>
        <p className="mt-3 max-w-2xl leading-7 text-teal-50">
          Search published {kindLabel(kind).toLowerCase()} by name, category, neighbourhood and
          more.
        </p>
      </div>
      <form
        className="mb-8 grid gap-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={applyFilters}
      >
        <label className="text-sm font-semibold text-stone-700">
          Search
          <input
            className="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
            maxLength={120}
            onChange={(event) => setForm({ ...form, q: event.target.value })}
            placeholder="Name or description"
            value={form.q}
          />
        </label>
        <label className="text-sm font-semibold text-stone-700">
          Category
          <select
            className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
            onChange={(event) => setForm({ ...form, category: event.target.value })}
            value={form.category}
          >
            <option value="">All categories</option>
            {categories.value?.map((category) => (
              <option key={category.id} value={category.slug}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold text-stone-700">
          Area
          <input
            className="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
            maxLength={160}
            onChange={(event) => setForm({ ...form, location: event.target.value })}
            placeholder="e.g. Westlands"
            value={form.location}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm font-semibold text-stone-700">
            Min. price
            <input
              className="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
              min="0"
              onChange={(event) => setForm({ ...form, minPrice: event.target.value })}
              placeholder="KES"
              type="number"
              value={form.minPrice}
            />
          </label>
          <label className="text-sm font-semibold text-stone-700">
            Max. price
            <input
              className="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
              min="0"
              onChange={(event) => setForm({ ...form, maxPrice: event.target.value })}
              placeholder="KES"
              type="number"
              value={form.maxPrice}
            />
          </label>
        </div>
        {kind === "activities" ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-semibold text-stone-700">
              Min. minutes
              <input
                className="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                min="1"
                onChange={(event) => setForm({ ...form, minDuration: event.target.value })}
                type="number"
                value={form.minDuration}
              />
            </label>
            <label className="text-sm font-semibold text-stone-700">
              Max. minutes
              <input
                className="mt-2 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                min="1"
                onChange={(event) => setForm({ ...form, maxDuration: event.target.value })}
                type="number"
                value={form.maxDuration}
              />
            </label>
          </div>
        ) : null}
        <div className="flex items-end gap-3">
          <button
            className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
            type="submit"
          >
            Apply filters
          </button>
          <button
            className="rounded-xl px-4 py-3 text-sm font-semibold text-stone-600 hover:bg-stone-100"
            onClick={() => {
              const empty = {
                q: "",
                category: "",
                location: "",
                minPrice: "",
                maxPrice: "",
                minDuration: "",
                maxDuration: "",
              };
              setForm(empty);
              setFilters({ page: 1, pageSize: 9 });
              setPage(1);
              onNavigate(`/${kind}`);
            }}
            type="button"
          >
            Clear
          </button>
        </div>
      </form>
      {categories.error ? (
        <p className="mb-5 text-sm text-red-800" role="status">
          Categories could not be loaded. You can still search by text and area.
        </p>
      ) : null}
      <div className="mb-5 flex items-center justify-between gap-3">
        <p className="text-sm text-stone-600" role="status" aria-live="polite" aria-atomic="true">
          {results.loading
            ? "Updating results…"
            : results.value
              ? `${results.value.pagination.totalItems} ${kindLabel(kind).toLowerCase()} found`
              : "Browse published content"}
        </p>
        <button
          className="text-sm font-semibold text-teal-800 hover:underline"
          onClick={() => onNavigate("/")}
          type="button"
        >
          Back to discovery
        </button>
      </div>
      {results.loading ? (
        <LoadingState />
      ) : results.error ? (
        <ErrorState message={results.error} onRetry={results.retry} />
      ) : results.value?.items.length ? (
        <>
          <ContentGrid items={results.value.items} kind={kind} />
          <Pagination
            current={results.value.pagination.page}
            total={results.value.pagination.totalPages}
            onChange={changePage}
          />
        </>
      ) : (
        <EmptyState
          title="No matches yet"
          message="Try a different search or clear a filter. Published NaiTour listings will appear here when available."
        />
      )}
    </main>
  );
}

function Pagination({
  current,
  total,
  onChange,
}: {
  current: number;
  total: number;
  onChange: (page: number) => void;
}) {
  if (total < 2) return null;
  return (
    <nav className="mt-8 flex items-center justify-center gap-3" aria-label="Pagination">
      <button
        className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 disabled:opacity-40"
        disabled={current <= 1}
        onClick={() => onChange(current - 1)}
        type="button"
      >
        Previous
      </button>
      <span className="text-sm text-stone-600">
        Page {current} of {total}
      </span>
      <button
        className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 disabled:opacity-40"
        disabled={current >= total}
        onClick={() => onChange(current + 1)}
        type="button"
      >
        Next
      </button>
    </nav>
  );
}

export function SearchPage({ onNavigate, search = "" }: DiscoveryProps & { search?: string }) {
  const searchParams = new URLSearchParams(search || window.location.search);
  const query = searchParams.get("q")?.trim().slice(0, 100) ?? "";
  const category = searchParams.get("category")?.trim() ?? "";
  const [queryDraft, setQueryDraft] = useState(query);

  useEffect(() => setQueryDraft(query), [query]);

  const categoryLookup = useResource(
    (signal) => (category ? fetchCategories(signal) : Promise.resolve([])),
    "search-category:" + category,
  );
  const serviceCategoryId = categoryLookup.value?.find((item) => item.slug === category)?.id;
  const attractions = useResource(
    (signal) =>
      fetchContent(
        "attractions",
        { q: query || undefined, category: category || undefined, page: 1, pageSize: 3 },
        signal,
      ),
    "search:attractions:" + query + ":" + category,
  );
  const activities = useResource(
    (signal) =>
      fetchContent(
        "activities",
        { q: query || undefined, category: category || undefined, page: 1, pageSize: 3 },
        signal,
      ),
    "search:activities:" + query + ":" + category,
  );
  const guides = useResource(
    (signal) => fetchPublicGuides({ q: query || undefined, page: 1, pageSize: 3 }, signal),
    "search:guides:" + query,
  );
  const services = useResource(
    (signal) => {
      if (category && categoryLookup.loading) {
        return Promise.resolve({
          services: [],
          pagination: { page: 1, pageSize: 3, totalItems: 0, totalPages: 0 },
        });
      }
      if (category && categoryLookup.error) {
        return Promise.reject(new Error("The selected category could not be confirmed."));
      }
      if (category && !serviceCategoryId) {
        return Promise.resolve({
          services: [],
          pagination: { page: 1, pageSize: 3, totalItems: 0, totalPages: 0 },
        });
      }
      return fetchPublicGuideServices(
        { q: query || undefined, categoryId: serviceCategoryId, page: 1, pageSize: 3 },
        signal,
      );
    },
    "search:services:" +
      query +
      ":" +
      category +
      ":" +
      (serviceCategoryId ?? "unresolved") +
      ":" +
      categoryLookup.loading +
      ":" +
      categoryLookup.error,
  );

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    const nextQuery = queryDraft.trim();
    if (nextQuery) params.set("q", nextQuery);
    if (category) params.set("category", category);
    onNavigate("/search" + (params.size ? "?" + params.toString() : ""));
  }

  const guideViewAll = "/guides" + (query ? "?q=" + encodeURIComponent(query) : "");
  const serviceParams = new URLSearchParams();
  if (query) serviceParams.set("q", query);
  if (serviceCategoryId) serviceParams.set("categoryId", serviceCategoryId);
  const serviceViewAll =
    category && !serviceCategoryId
      ? undefined
      : "/services" + (serviceParams.size ? "?" + serviceParams.toString() : "");

  return (
    <main className="mx-auto max-w-7xl space-y-10 px-5 py-10 sm:px-8 sm:py-14 lg:px-10">
      <header className="rounded-3xl bg-teal-900 px-6 py-9 text-white sm:px-10">
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-200">
          Search NaiTour
        </p>
        <h1 className="mt-3 text-3xl font-bold sm:text-4xl">
          {query
            ? "Results for “" + query + "”"
            : category
              ? "Explore a category"
              : "Explore Nairobi"}
        </h1>
        <p className="mt-3 text-teal-50">
          Search published places and experiences, and currently verified public guide profiles.
        </p>
        {category && (
          <p className="mt-2 text-sm text-teal-100">
            Category filters apply to attractions, activities and linked guide experiences. Guide
            profile results use the search text.
          </p>
        )}
      </header>

      <form
        className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:flex-row"
        onSubmit={submitSearch}
        role="search"
        aria-label="Search all NaiTour discoveries"
      >
        <label className="sr-only" htmlFor="unified-search-query">
          Search attractions, activities, guides and services
        </label>
        <input
          className="min-w-0 flex-1 rounded-xl border border-stone-300 px-4 py-3 text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          id="unified-search-query"
          maxLength={100}
          onChange={(event) => setQueryDraft(event.target.value)}
          placeholder="Search places, experiences or local knowledge"
          value={queryDraft}
        />
        <button
          className="rounded-xl bg-teal-800 px-6 py-3 font-semibold text-white transition hover:bg-teal-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          type="submit"
        >
          Search all
        </button>
      </form>

      <div className="space-y-10">
        <SearchResultsSection
          kind="attractions"
          items={attractions.value?.items ?? []}
          loading={attractions.loading}
          error={attractions.error}
          retry={attractions.retry}
          query={query}
          category={category}
          onNavigate={onNavigate}
        />
        <SearchResultsSection
          kind="activities"
          items={activities.value?.items ?? []}
          loading={activities.loading}
          error={activities.error}
          retry={activities.retry}
          query={query}
          category={category}
          onNavigate={onNavigate}
        />
        <PublicSearchResultsSection
          id="verified-guide-results"
          title="Verified guides matching your search"
          eyebrow="Verified guides"
          items={guides.value?.guides ?? []}
          loading={guides.loading}
          error={guides.error}
          onRetry={guides.retry}
          viewAllPath={guideViewAll}
          onNavigate={onNavigate}
          emptyMessage="Try another search, or browse all currently verified public guide profiles."
          renderItem={(guide) => <SearchGuideCard guide={guide} onNavigate={onNavigate} />}
        />
        <PublicSearchResultsSection
          id="published-service-results"
          title="Guided experiences matching your search"
          eyebrow="Published guided experiences"
          items={services.value?.services ?? []}
          loading={services.loading || Boolean(category && categoryLookup.loading)}
          error={services.error || categoryLookup.error}
          onRetry={category && categoryLookup.error ? categoryLookup.retry : services.retry}
          viewAllPath={serviceViewAll}
          onNavigate={onNavigate}
          emptyMessage="Try another search, or browse all currently published guide experiences."
          renderItem={(service) => <SearchServiceCard service={service} onNavigate={onNavigate} />}
        />
      </div>
    </main>
  );
}

function PublicSearchResultsSection<T>({
  id,
  title,
  eyebrow,
  items,
  loading,
  error,
  onRetry,
  viewAllPath,
  onNavigate,
  emptyMessage,
  renderItem,
}: {
  id: string;
  title: string;
  eyebrow: string;
  items: T[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  viewAllPath?: string;
  onNavigate: (path: string) => void;
  emptyMessage: string;
  renderItem: (item: T) => ReactNode;
}) {
  return (
    <section aria-labelledby={id} aria-live="polite">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">{eyebrow}</p>
          <h2 className="mt-2 text-2xl font-bold text-stone-900" id={id}>
            {title}
          </h2>
        </div>
        {viewAllPath && (
          <button
            className="rounded-lg px-2 py-1 text-sm font-semibold text-teal-800 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            onClick={() => onNavigate(viewAllPath)}
            type="button"
          >
            View all
          </button>
        )}
      </div>
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : items.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map(renderItem)}</div>
      ) : (
        <EmptyState title="No matching results" message={emptyMessage} />
      )}
    </section>
  );
}

function SearchGuideCard({
  guide,
  onNavigate,
}: {
  guide: PublicGuide;
  onNavigate: (path: string) => void;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const initials = guide.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("en") ?? "")
    .join("");
  return (
    <article className="naitour-content-card rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-3">
        {guide.profilePhotoUrl && !photoFailed ? (
          <img
            alt={guide.displayName + " approved profile photograph"}
            className="h-14 w-14 rounded-full object-cover ring-2 ring-teal-100"
            loading="lazy"
            onError={() => setPhotoFailed(true)}
            src={guide.profilePhotoUrl}
          />
        ) : (
          <span
            aria-label={guide.displayName + " profile photograph unavailable"}
            className="grid h-14 w-14 place-items-center rounded-full bg-teal-100 font-bold text-teal-900"
            role="img"
          >
            {initials}
          </span>
        )}
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold text-stone-900">{guide.displayName}</h3>
          <p className="text-sm font-semibold text-teal-800">Verified guide</p>
        </div>
      </div>
      <p className="mt-3 line-clamp-2 text-sm text-stone-600">
        {guide.guidingSpecializations.slice(0, 3).join(" · ") || "Nairobi guide profile"}
      </p>
      <button
        className="mt-4 rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
        onClick={() => onNavigate("/guides/" + encodeURIComponent(guide.id))}
        type="button"
      >
        View guide profile
      </button>
    </article>
  );
}

function SearchServiceCard({
  service,
  onNavigate,
}: {
  service: PublicGuideService;
  onNavigate: (path: string) => void;
}) {
  return (
    <article className="naitour-content-card rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-wide text-teal-800">
        Published guide experience
      </p>
      <h3 className="mt-2 text-lg font-bold text-stone-900">{service.title}</h3>
      <p className="mt-2 line-clamp-2 text-sm text-stone-600">{service.description}</p>
      <p className="mt-3 text-sm font-semibold text-teal-900">
        {formatPublicServicePrice(service.price)}
      </p>
      <p className="mt-1 text-sm text-stone-600">
        {service.guide.displayName}
        {service.serviceArea ? " · " + service.serviceArea : ""}
        {service.durationMinutes ? " · " + service.durationMinutes + " min" : ""}
      </p>
      {service.attraction && (
        <p className="mt-1 text-sm text-stone-600">At {service.attraction.name}</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          className="rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          onClick={() => onNavigate("/services/" + encodeURIComponent(service.id))}
          type="button"
        >
          View experience
        </button>
        <button
          className="rounded-lg px-3 py-2 text-sm font-semibold text-teal-900 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          onClick={() => onNavigate("/guides/" + encodeURIComponent(service.guide.id))}
          type="button"
        >
          View guide
        </button>
        {service.attraction && (
          <button
            className="rounded-lg px-3 py-2 text-sm font-semibold text-teal-900 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            onClick={() =>
              onNavigate("/attractions/" + encodeURIComponent(service.attraction!.slug))
            }
            type="button"
          >
            View attraction
          </button>
        )}
      </div>
    </article>
  );
}

function SearchResultsSection({
  kind,
  items,
  loading,
  error,
  retry,
  query,
  category,
  onNavigate,
}: {
  kind: ContentKind;
  items: TourismContent[];
  loading: boolean;
  error: string;
  retry: () => void;
  query: string;
  category: string;
  onNavigate: (path: string) => void;
}) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (category) params.set("category", category);
  const path = "/" + kind + (params.size ? "?" + params.toString() : "");
  return (
    <PublicSearchResultsSection
      id={kind + "-search-results"}
      title={kindLabel(kind) + " matching your search"}
      eyebrow={kindLabel(kind)}
      items={items}
      loading={loading}
      error={error}
      onRetry={retry}
      viewAllPath={path}
      onNavigate={onNavigate}
      emptyMessage="Try another search, or explore all published listings."
      renderItem={(item) => <ContentCard content={item} kind={kind} key={item.id} />}
    />
  );
}
export function DetailPage({
  kind,
  slug,
  onNavigate,
}: DiscoveryProps & { kind: ContentKind; slug: string }) {
  const result = useResource((signal) => fetchContentDetail(kind, slug, signal), `${kind}:${slug}`);
  const [imageFailed, setImageFailed] = useState(false);
  const content = result.value;
  if (result.loading)
    return (
      <main className="mx-auto max-w-5xl px-5 py-12">
        <LoadingState label="Loading details…" />
      </main>
    );
  if (result.error || !content)
    return (
      <main className="mx-auto max-w-5xl px-5 py-12">
        <ErrorState
          message={result.error || "This listing is not available."}
          onRetry={result.retry}
        />
        <button
          className="mt-5 font-semibold text-teal-800 hover:underline"
          onClick={() => onNavigate(`/${kind}`)}
          type="button"
        >
          Return to {kindLabel(kind).toLowerCase()}
        </button>
      </main>
    );

  const price = formatTourismPrice(content);
  const mapLocations: MapLocationItem[] =
    kind === "attractions"
      ? (content.mapLocations ?? content.entrances ?? []).map((location) => ({
          location,
          attraction: {
            id: content.id,
            slug: content.slug,
            name: content.name,
            locationName: content.locationName,
            category: { slug: content.category.slug, name: content.category.name },
          },
        }))
      : [];
  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12 lg:px-10">
      <button
        className="mb-6 text-sm font-semibold text-teal-800 hover:underline"
        aria-label={`Return to ${kindLabel(kind).toLowerCase()} browse`}
        onClick={() => onNavigate(`/${kind}`)}
        type="button"
      >
        ← Back
      </button>
      <article className="overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
        <div className="relative max-h-[32rem] min-h-64 overflow-hidden bg-gradient-to-br from-teal-100 via-amber-50 to-stone-200 sm:min-h-[25rem]">
          {content.imageReferences[0] && !imageFailed ? (
            <img
              alt={content.name}
              className="h-full max-h-[32rem] min-h-64 w-full object-cover sm:min-h-[25rem]"
              onError={() => setImageFailed(true)}
              src={content.imageReferences[0]}
            />
          ) : (
            <div className="flex min-h-64 items-end bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-amber-100 via-teal-50 to-stone-200 p-8 sm:min-h-[25rem]">
              <span className="rounded-full bg-white/80 px-4 py-2 text-sm font-semibold text-teal-900">
                NAITOUR · NAIROBI
              </span>
            </div>
          )}
        </div>
        <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[1fr_18rem]">
          <div>
            <span className="rounded-full bg-teal-50 px-3 py-1.5 text-sm font-semibold text-teal-900">
              {content.category.name}
            </span>
            <h1 className="mt-5 text-3xl font-bold text-stone-900 sm:text-4xl">{content.name}</h1>
            <p className="mt-3 text-stone-600">
              {content.locationName || "Nairobi, Kenya"}
              {content.address ? ` · ${content.address}` : ""}
            </p>
            {content.venue ? (
              <p className="mt-2 text-sm font-medium text-teal-800">
                Experience at {content.venue.name}
              </p>
            ) : null}
            {content.meetingPoint ? (
              <p className="mt-2 text-sm text-stone-600">Meeting point: {content.meetingPoint}</p>
            ) : null}
            {content.visitorAccessInformation ? (
              <section className="mt-6 rounded-2xl border border-teal-100 bg-teal-50/70 p-5">
                <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-teal-900">
                  Visitor access information
                </h2>
                <p className="mt-2 text-sm leading-6 text-stone-700">
                  {content.visitorAccessInformation}
                </p>
              </section>
            ) : null}
            <div className="mt-8 whitespace-pre-line text-base leading-8 text-stone-700">
              {content.description}
            </div>
            {content.operatingHours && Object.keys(content.operatingHours).length ? (
              <section className="mt-8">
                <h2 className="text-lg font-bold text-stone-900">Operating hours</h2>
                <dl className="mt-3 grid max-w-lg grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  {Object.entries(content.operatingHours).map(([day, hours]) => (
                    <div className="contents" key={day}>
                      <dt className="font-medium capitalize text-stone-700">{day}</dt>
                      <dd className="text-stone-600">{hours}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
          </div>
          <aside className="h-fit rounded-2xl bg-stone-50 p-5">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-700">
              {kind === "attractions" ? "Entry details" : "Experience details"}
            </p>
            <p className="mt-3 text-xl font-bold text-stone-900">{price}</p>
            {content.durationMinutes ? (
              <p className="mt-2 text-sm text-stone-600">{content.durationMinutes} minutes</p>
            ) : null}
            <p className="mt-4 text-sm leading-6 text-stone-600">
              Details are provided by NaiTour’s published listing.
            </p>
            {content.officialVisitorInformationUrl ? (
              <a
                className="mt-4 inline-flex text-sm font-semibold text-teal-800 underline-offset-4 hover:underline"
                href={content.officialVisitorInformationUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Official visitor information
              </a>
            ) : null}
          </aside>
        </div>
      </article>
      {mapLocations.length ? (
        <section
          className="mt-8 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7"
          aria-labelledby="attraction-map-heading"
        >
          <h2 className="text-xl font-bold text-stone-900" id="attraction-map-heading">
            {mapLocations.some(({ location }) => location.locationType === "VERIFIED_ENTRANCE")
              ? "Verified visitor entrances"
              : "Approximate attraction location"}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600">
            {mapLocations.some(({ location }) => location.locationType === "VERIFIED_ENTRANCE")
              ? "These coordinates identify administrator-reviewed visitor entrances. Select a marker for entrance details."
              : "Approximate attraction location – entrance not confirmed. This sourced point helps identify the general attraction area and may not be a visitor entrance."}
          </p>
          <MapComponentBoundary
            fallback={
              <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900" role="status">
                The interactive map could not start. Attraction location details are listed below.
              </p>
            }
          >
            <Suspense
              fallback={
                <p className="mt-4 text-sm text-stone-600" role="status">
                  Loading entrance map…
                </p>
              }
            >
              <LazyLeafletMap className="mt-4" locations={mapLocations} onNavigate={onNavigate} />
            </Suspense>
          </MapComponentBoundary>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {mapLocations.map(({ location }) => (
              <li className="rounded-xl bg-stone-50 p-4" key={location.id}>
                <p className="font-semibold text-stone-900">
                  {location.locationType === "VERIFIED_ENTRANCE"
                    ? `Verified visitor entrance: ${location.name}`
                    : "Approximate attraction location – entrance not confirmed."}
                </p>
                {location.visitorAccessNotes ? (
                  <p className="mt-1 text-sm leading-5 text-stone-600">
                    {location.visitorAccessNotes}
                  </p>
                ) : null}
                {location.locationType === "GENERAL_ATTRACTION_POINT" ? (
                  <p className="mt-1 text-sm text-stone-600">
                    Location source: {location.source.publisher} (checked{" "}
                    {location.source.checkedAt}).{" "}
                    <a
                      className="font-semibold text-teal-800 underline underline-offset-2"
                      href={location.source.url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      View location source
                    </a>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {kind === "attractions" ? (
        <PublicGuideServicePreview
          heading="Guided experiences for this attraction"
          filters={{ attractionId: content.id }}
          viewAllHref={`/services?attractionId=${encodeURIComponent(content.id)}`}
          viewAllLabel="Find guided experiences"
          emptyMessage="No currently published guide services are linked to this attraction. The attraction remains available to explore on its own."
          onNavigate={onNavigate}
        />
      ) : null}
      <div className="mt-6 flex gap-3">
        <button
          className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
          onClick={() => onNavigate(`/${kind}`)}
          type="button"
        >
          Explore more {kindLabel(kind).toLowerCase()}
        </button>
        <button
          className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-700 hover:bg-stone-50"
          onClick={() => onNavigate("/")}
          type="button"
        >
          Discovery home
        </button>
      </div>
    </main>
  );
}
