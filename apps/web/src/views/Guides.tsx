import { useEffect, useState, type FormEvent } from "react";
import PublicGuideServicePreview from "../components/PublicGuideServicePreview.tsx";
import {
  buildPublicGuideQuery,
  fetchPublicGuide,
  fetchPublicGuides,
  type PublicGuide,
  type PublicGuideFilters,
} from "../api/guides.ts";

type Props = { onNavigate: (path: string) => void; guideId?: string; search?: string };

function parseGuideFilters(search: string): PublicGuideFilters {
  const params = new URLSearchParams(search);
  const page = Number(params.get("page") ?? 1);
  const pageSize = Number(params.get("pageSize") ?? 12);
  return {
    q: params.get("q")?.slice(0, 100) || undefined,
    language: params.get("language")?.slice(0, 80) || undefined,
    specialization: params.get("specialization")?.slice(0, 80) || undefined,
    serviceArea: params.get("serviceArea")?.slice(0, 80) || undefined,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
    pageSize: Number.isSafeInteger(pageSize) && pageSize >= 1 && pageSize <= 50 ? pageSize : 12,
  };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("en") ?? "")
    .join("");
}

function GuidePhoto({ guide, large = false }: { guide: PublicGuide; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  const size = large ? "h-28 w-28" : "h-20 w-20";
  return guide.profilePhotoUrl && !failed ? (
    <img
      alt={`${guide.displayName} profile photograph`}
      className={`${size} rounded-full object-cover ring-4 ring-teal-50`}
      loading="lazy"
      onError={() => setFailed(true)}
      src={guide.profilePhotoUrl}
    />
  ) : (
    <div
      aria-label={`${guide.displayName} profile photo unavailable`}
      className={`${size} grid place-items-center rounded-full bg-teal-100 text-2xl font-bold text-teal-900 ring-4 ring-teal-50`}
      role="img"
    >
      {initials(guide.displayName)}
    </div>
  );
}

function VerifiedBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-900">
      Verified guide
    </span>
  );
}

function GuideCard({ guide, onNavigate }: { guide: PublicGuide; onNavigate: Props["onNavigate"] }) {
  return (
    <article className="naitour-content-card rounded-2xl bg-white p-6 shadow-sm">
      <div className="flex items-center gap-4">
        <GuidePhoto guide={guide} />
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold text-stone-900">{guide.displayName}</h2>
          <VerifiedBadge />
        </div>
      </div>
      {guide.guidingSpecializations.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            Specializations
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {guide.guidingSpecializations.map((item) => (
              <span
                key={item}
                className="rounded-full bg-stone-100 px-3 py-1 text-sm text-stone-700"
              >
                {item}
              </span>
            ))}
          </div>
        </div>
      )}
      {guide.serviceAreas.length > 0 && (
        <p className="mt-4 text-sm text-stone-600">
          <span className="font-semibold text-stone-800">Areas: </span>
          {guide.serviceAreas.join(", ")}
        </p>
      )}
      <button
        className="mt-6 rounded-xl border border-teal-800 px-4 py-2.5 text-sm font-semibold text-teal-900 transition hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
        onClick={() => onNavigate(`/guides/${encodeURIComponent(guide.id)}`)}
        type="button"
      >
        View guide profile
      </button>
    </article>
  );
}

function GuideListPage({ onNavigate, search = "" }: Props) {
  const initialFilters = parseGuideFilters(search);
  const [draft, setDraft] = useState({
    q: initialFilters.q ?? "",
    language: initialFilters.language ?? "",
    specialization: initialFilters.specialization ?? "",
    serviceArea: initialFilters.serviceArea ?? "",
  });
  const [filters, setFilters] = useState<PublicGuideFilters>(initialFilters);
  const [guides, setGuides] = useState<PublicGuide[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 12,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const next = parseGuideFilters(search);
    setFilters(next);
    setDraft({
      q: next.q ?? "",
      language: next.language ?? "",
      specialization: next.specialization ?? "",
      serviceArea: next.serviceArea ?? "",
    });
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchPublicGuides(
      { ...filters, page: filters.page ?? 1, pageSize: filters.pageSize ?? 12 },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setGuides(result.guides);
        setPagination(result.pagination);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setError(caught instanceof Error ? caught.message : "We could not load guides.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, retry]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...draft, page: 1, pageSize: 12 };
    const params = buildPublicGuideQuery(next);
    onNavigate(`/guides?${params.toString()}`);
    setFilters(next);
  }

  function changePage(page: number) {
    const next = { ...filters, page, pageSize: filters.pageSize ?? 12 };
    const params = buildPublicGuideQuery(next);
    onNavigate(`/guides?${params.toString()}`);
    setFilters(next);
  }

  return (
    <main className="guide-discovery mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14 lg:px-10">
      <section className="rounded-3xl bg-teal-900 px-6 py-9 text-white sm:px-10 sm:py-12">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-200">
          Meet local knowledge
        </p>
        <h1 className="mt-3 text-3xl font-bold sm:text-4xl">Discover Nairobi's verified guides</h1>
        <p className="mt-3 max-w-2xl leading-7 text-teal-50">
          Explore guide profiles, interests and service areas to find local perspectives on Nairobi.
        </p>
      </section>

      <p className="mt-5 text-sm leading-6 text-stone-600">
        NaiTour reviews submitted identity evidence and relevant claimed credentials. Verification
        is not a guarantee of a guide's safety, conduct or suitability.
      </p>

      <form
        className="mt-7 grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5"
        onSubmit={submitSearch}
      >
        <label className="text-sm font-medium text-stone-700 lg:col-span-2">
          Search guides
          <input
            className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15"
            onChange={(event) => setDraft({ ...draft, q: event.target.value })}
            placeholder="Name, experience or interest"
            value={draft.q}
          />
        </label>
        {(
          [
            ["language", "Language", "e.g. Kiswahili"],
            ["specialization", "Specialization", "e.g. heritage"],
            ["serviceArea", "Service area", "e.g. Karen"],
          ] as const
        ).map(([key, label, placeholder]) => (
          <label className="text-sm font-medium text-stone-700" key={key}>
            {label}
            <input
              className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15"
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
              placeholder={placeholder}
              value={draft[key]}
            />
          </label>
        ))}
        <button
          className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 lg:col-span-5 lg:justify-self-start"
          type="submit"
        >
          Search guides
        </button>
      </form>

      <section aria-live="polite" className="mt-8">
        {loading ? (
          <div className="rounded-2xl bg-white p-10 text-center text-stone-600" role="status">
            <span className="naitour-skeleton mx-auto mb-3 block h-2 w-28 overflow-hidden rounded-full bg-stone-200" />
            Loading verified guide profiles...
          </div>
        ) : error ? (
          <div
            className="rounded-2xl border border-amber-200 bg-amber-50 p-7 text-center"
            role="alert"
          >
            <p className="font-semibold text-amber-950">Guide profiles could not be loaded</p>
            <p className="mt-2 text-sm text-amber-900">{error}</p>
            <button
              className="mt-4 rounded-lg border border-amber-800 px-4 py-2 font-semibold text-amber-950"
              onClick={() => setRetry((value) => value + 1)}
              type="button"
            >
              Try again
            </button>
          </div>
        ) : guides.length === 0 ? (
          <div className="rounded-2xl bg-white px-6 py-12 text-center shadow-sm">
            <h2 className="text-xl font-bold">No verified guides match yet</h2>
            <p className="mt-2 text-stone-600">
              Try a different search, or check back as more guides complete review.
            </p>
          </div>
        ) : (
          <>
            <p className="mb-4 text-sm text-stone-600" role="status">
              {pagination.totalItems} verified guide{pagination.totalItems === 1 ? "" : "s"}
            </p>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {guides.map((guide) => (
                <GuideCard guide={guide} key={guide.id} onNavigate={onNavigate} />
              ))}
            </div>
            {pagination.totalPages > 1 && (
              <nav
                aria-label="Guide results pages"
                className="mt-8 flex items-center justify-center gap-4"
              >
                <button
                  className="rounded-lg border border-stone-300 px-4 py-2 font-semibold disabled:opacity-50"
                  disabled={pagination.page <= 1}
                  onClick={() => changePage(pagination.page - 1)}
                  type="button"
                >
                  Previous
                </button>
                <span aria-live="polite" className="text-sm text-stone-600">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  className="rounded-lg border border-stone-300 px-4 py-2 font-semibold disabled:opacity-50"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => changePage(pagination.page + 1)}
                  type="button"
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </section>
    </main>
  );
}

function GuideDetailPage({
  guideId,
  onNavigate,
}: {
  guideId: string;
  onNavigate: Props["onNavigate"];
}) {
  const [guide, setGuide] = useState<PublicGuide | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchPublicGuide(guideId, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setGuide(value);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setError(caught instanceof Error ? caught.message : "Guide profile is unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [guideId, retry]);

  if (loading)
    return (
      <main
        className="guide-discovery mx-auto max-w-4xl px-5 py-12 text-center text-stone-600"
        role="status"
      >
        Loading guide profile...
      </main>
    );
  if (error || !guide)
    return (
      <main className="guide-discovery mx-auto max-w-4xl px-5 py-12">
        <section className="rounded-2xl bg-white p-8 text-center shadow-sm" role="alert">
          <h1 className="text-2xl font-bold">Guide profile unavailable</h1>
          <p className="mt-2 text-stone-600">{error || "This guide profile is not available."}</p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              className="rounded-lg border border-stone-300 px-4 py-2 font-semibold"
              onClick={() => setRetry((value) => value + 1)}
              type="button"
            >
              Try again
            </button>
            <button
              className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white"
              onClick={() => onNavigate("/guides")}
              type="button"
            >
              Browse guides
            </button>
          </div>
        </section>
      </main>
    );

  return (
    <main className="guide-discovery mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <button
        className="mb-5 text-sm font-semibold text-teal-900 underline underline-offset-4"
        onClick={() => onNavigate("/guides")}
        type="button"
      >
        Back to guides
      </button>
      <article className="rounded-3xl bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
          <GuidePhoto guide={guide} large />
          <div>
            <h1 className="text-3xl font-bold text-stone-900">{guide.displayName}</h1>
            <div className="mt-3">
              <VerifiedBadge />
            </div>
          </div>
        </div>
        <p className="mt-5 rounded-xl bg-teal-50 p-4 text-sm leading-6 text-teal-950">
          NaiTour reviews submitted identity evidence and relevant claimed credentials. Verification
          is not a guarantee of a guide's safety, conduct or suitability.
        </p>
        {guide.bio && (
          <section className="mt-8">
            <h2 className="text-lg font-bold">About</h2>
            <p className="mt-2 whitespace-pre-line leading-7 text-stone-700">{guide.bio}</p>
          </section>
        )}
        {guide.languages.length > 0 && (
          <section className="mt-7">
            <h2 className="text-lg font-bold">Languages</h2>
            <p className="mt-2 text-stone-700">{guide.languages.join(", ")}</p>
          </section>
        )}
        {guide.guidingSpecializations.length > 0 && (
          <section className="mt-7">
            <h2 className="text-lg font-bold">Specializations</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {guide.guidingSpecializations.map((item) => (
                <span
                  className="rounded-full bg-stone-100 px-3 py-1.5 text-sm text-stone-700"
                  key={item}
                >
                  {item}
                </span>
              ))}
            </div>
          </section>
        )}
        {guide.serviceAreas.length > 0 && (
          <section className="mt-7">
            <h2 className="text-lg font-bold">Service areas</h2>
            <p className="mt-2 text-stone-700">{guide.serviceAreas.join(", ")}</p>
          </section>
        )}
        {guide.experienceSummary && (
          <section className="mt-7">
            <h2 className="text-lg font-bold">Experience</h2>
            <p className="mt-2 whitespace-pre-line leading-7 text-stone-700">
              {guide.experienceSummary}
            </p>
          </section>
        )}
        {guide.businessContact &&
          (guide.businessContact.businessPhone || guide.businessContact.whatsappUrl) && (
            <section
              className="mt-7 rounded-2xl border border-teal-200 bg-teal-50 p-5"
              aria-labelledby="public-guide-contact-title"
            >
              <h2 id="public-guide-contact-title" className="text-lg font-bold text-teal-950">
                Public business contact
              </h2>
              <p className="mt-1 text-sm leading-6 text-teal-900">
                This guide chose to share these business contact details publicly.
              </p>
              <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold">
                {guide.businessContact.businessPhone && (
                  <a
                    className="text-teal-950 underline underline-offset-2"
                    href={`tel:${guide.businessContact.businessPhone}`}
                  >
                    {guide.businessContact.businessPhone}
                  </a>
                )}
                {guide.businessContact.whatsappUrl && (
                  <a
                    className="text-teal-950 underline underline-offset-2"
                    href={guide.businessContact.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Contact on WhatsApp
                  </a>
                )}
              </div>
            </section>
          )}
      </article>
      <PublicGuideServicePreview
        heading="Experiences offered by this guide"
        filters={{ guideId: guide.id }}
        viewAllHref={`/services?guideId=${encodeURIComponent(guide.id)}`}
        viewAllLabel="View all this guide’s experiences"
        emptyMessage="This guide has no currently published experiences to display. You can still explore other verified guides and services."
        onNavigate={onNavigate}
      />
    </main>
  );
}

export default function GuideDiscoveryPage({ onNavigate, guideId, search = "" }: Props) {
  return guideId ? (
    <GuideDetailPage guideId={guideId} onNavigate={onNavigate} />
  ) : (
    <GuideListPage onNavigate={onNavigate} search={search} />
  );
}
