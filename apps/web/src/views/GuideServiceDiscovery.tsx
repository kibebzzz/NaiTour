import { useEffect, useState, type FormEvent } from "react";
import {
  buildPublicGuideServiceQuery,
  fetchPublicGuideService,
  fetchPublicGuideServices,
  formatPublicServicePrice,
  parsePublicGuideServiceFilters,
  PublicGuideServiceApiError,
  type PublicGuideService,
  type PublicGuideServiceFilters,
} from "../api/public-guide-services.ts";
import { fetchCategories, type Category } from "../api/tourism.ts";
import {
  createTouristRequest,
  TouristGuideRequestApiError,
} from "../api/tourist-guide-requests.ts";
import TouristBookingRequest from "./TouristBookingRequest.tsx";
import { getAuthSession, type AuthSession } from "../api/session.ts";
import { canCreateTouristGuideRequest, preferredDateBounds } from "./request-ux.ts";

type Props = {
  onNavigate: (path: string) => void;
  serviceId?: string;
  search?: string;
  session?: AuthSession | null;
  authReady?: boolean;
  authUnavailable?: boolean;
  onRetryAuth?: () => void;
};

type ServiceFilters = Omit<PublicGuideServiceFilters, "page" | "pageSize">;

function navigateLink(
  event: React.MouseEvent<HTMLAnchorElement>,
  path: string,
  onNavigate: Props["onNavigate"],
) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  onNavigate(path);
}

function GuideAvatar({
  guide,
  large = false,
}: {
  guide: PublicGuideService["guide"];
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const size = large ? "h-20 w-20" : "h-12 w-12";
  const initials = guide.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("en") ?? "")
    .join("");
  return guide.profilePhotoUrl && !failed ? (
    <img
      alt={`${guide.displayName} approved profile photograph`}
      className={`${size} rounded-full object-cover ring-2 ring-teal-100`}
      loading="lazy"
      onError={() => setFailed(true)}
      src={guide.profilePhotoUrl}
    />
  ) : (
    <div
      aria-label={`${guide.displayName} profile photograph unavailable`}
      className={`${size} grid shrink-0 place-items-center rounded-full bg-teal-100 font-bold text-teal-900`}
      role="img"
    >
      {initials}
    </div>
  );
}

function ServicePrice({ price }: { price: string | null }) {
  return (
    <span className="shrink-0 text-sm font-bold text-teal-900">
      {formatPublicServicePrice(price)}
    </span>
  );
}

function ServiceCard({
  service,
  onNavigate,
}: {
  service: PublicGuideService;
  onNavigate: Props["onNavigate"];
}) {
  return (
    <article className="naitour-content-card flex h-full flex-col rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="inline-flex rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-900">
            Verified guide experience
          </span>
          <h2 className="mt-3 text-xl font-bold leading-snug text-stone-900">
            <a
              className="rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 hover:text-teal-800"
              href={`/services/${encodeURIComponent(service.id)}`}
              onClick={(event) =>
                navigateLink(event, `/services/${encodeURIComponent(service.id)}`, onNavigate)
              }
            >
              {service.title}
            </a>
          </h2>
        </div>
        <ServicePrice price={service.price} />
      </div>
      <p className="mt-3 line-clamp-3 text-sm leading-6 text-stone-600">{service.description}</p>
      <div className="mt-4 flex flex-wrap gap-2 text-xs text-stone-600">
        {service.serviceArea && (
          <span className="rounded-full bg-stone-100 px-3 py-1.5">{service.serviceArea}</span>
        )}
        {service.durationMinutes && (
          <span className="rounded-full bg-stone-100 px-3 py-1.5">
            {service.durationMinutes} minutes
          </span>
        )}
        {service.attraction && (
          <span className="rounded-full bg-stone-100 px-3 py-1.5">
            At {service.attraction.name}
          </span>
        )}
      </div>
      <div className="mt-auto flex items-center gap-3 border-t border-stone-100 pt-5 mt-5">
        <GuideAvatar guide={service.guide} />
        <div className="min-w-0">
          <p className="truncate font-semibold text-stone-900">{service.guide.displayName}</p>
          <p className="text-xs text-teal-800">Verified guide</p>
        </div>
        <a
          className="ml-auto rounded-lg px-2 py-1 text-sm font-semibold text-teal-900 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          href={`/services/${encodeURIComponent(service.id)}`}
          onClick={(event) =>
            navigateLink(event, `/services/${encodeURIComponent(service.id)}`, onNavigate)
          }
        >
          Details
        </a>
      </div>
    </article>
  );
}

function ServiceLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading guide services"
      className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
    >
      {[0, 1, 2].map((item) => (
        <div className="rounded-2xl border border-stone-200 bg-white p-6" key={item}>
          <div className="naitour-skeleton h-5 w-2/3 rounded bg-stone-200" />
          <div className="naitour-skeleton mt-5 h-4 w-full rounded bg-stone-100" />
          <div className="naitour-skeleton mt-3 h-4 w-4/5 rounded bg-stone-100" />
          <div className="naitour-skeleton mt-8 h-12 w-2/3 rounded-full bg-stone-100" />
        </div>
      ))}
      <span className="sr-only">Loading published guide services</span>
    </div>
  );
}

function ServiceError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <section className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center" role="alert">
      <h2 className="font-bold text-red-900">We couldn’t load guide services</h2>
      <p className="mt-2 text-sm leading-6 text-red-800">{message}</p>
      <button
        className="mt-4 rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
        onClick={retry}
        type="button"
      >
        Try again
      </button>
    </section>
  );
}

function GuideServiceListPage({ onNavigate, search = "" }: Props) {
  const initialFilters = parsePublicGuideServiceFilters(search);
  const [filters, setFilters] = useState<PublicGuideServiceFilters>(initialFilters);
  const [draft, setDraft] = useState<ServiceFilters>({
    q: initialFilters.q,
    language: initialFilters.language,
    serviceArea: initialFilters.serviceArea,
    attraction: initialFilters.attraction,
    attractionId: initialFilters.attractionId,
    categoryId: initialFilters.categoryId,
    guideId: initialFilters.guideId,
    sort: initialFilters.sort,
  });
  const [services, setServices] = useState<PublicGuideService[]>([]);
  const [pagination, setPagination] = useState({
    page: initialFilters.page ?? 1,
    pageSize: initialFilters.pageSize ?? 12,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [categoriesRetry, setCategoriesRetry] = useState(0);

  useEffect(() => {
    const next = parsePublicGuideServiceFilters(search);
    setFilters(next);
    setDraft({
      q: next.q,
      language: next.language,
      serviceArea: next.serviceArea,
      attraction: next.attraction,
      attractionId: next.attractionId,
      categoryId: next.categoryId,
      guideId: next.guideId,
      sort: next.sort,
    });
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setCategoriesLoading(true);
    setCategoriesError("");
    fetchCategories(controller.signal)
      .then(setCategories)
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setCategoriesError("Categories could not be loaded. Other service filters still work.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setCategoriesLoading(false);
      });
    return () => controller.abort();
  }, [categoriesRetry]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchPublicGuideServices(filters, controller.signal)
      .then((result) => {
        setServices(result.services);
        setPagination(result.pagination);
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(
          cause instanceof PublicGuideServiceApiError ? cause.message : "Please try again shortly.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, retry]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = buildPublicGuideServiceQuery({
      ...draft,
      page: 1,
      pageSize: filters.pageSize ?? 12,
    });
    onNavigate(`/services?${params.toString()}`);
    setFilters({ ...draft, page: 1, pageSize: filters.pageSize ?? 12 });
  }

  function changePage(page: number) {
    const next = { ...filters, page, pageSize: filters.pageSize ?? 12 };
    const params = buildPublicGuideServiceQuery(next);
    onNavigate(`/services?${params.toString()}`);
    setFilters(next);
  }

  function clearFilters() {
    const next: ServiceFilters = {
      ...(filters.attractionId ? { attractionId: filters.attractionId } : {}),
      ...(filters.guideId ? { guideId: filters.guideId } : {}),
      sort: "title",
    };
    const params = buildPublicGuideServiceQuery({
      ...next,
      page: 1,
      pageSize: filters.pageSize ?? 12,
    });
    onNavigate(next.attractionId || next.guideId ? `/services?${params.toString()}` : "/services");
    setDraft(next);
    setFilters({ ...next, page: 1, pageSize: 12 });
  }

  function clearContextFilters() {
    const next: ServiceFilters = { ...draft, attractionId: undefined, guideId: undefined };
    const params = buildPublicGuideServiceQuery({ ...next, page: 1, pageSize: 12 });
    onNavigate(`/services?${params.toString()}`);
    setDraft(next);
    setFilters({ ...next, page: 1, pageSize: 12 });
  }

  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12 lg:px-10">
      <section className="naitour-hero-enter rounded-3xl bg-teal-900 px-6 py-9 text-white sm:px-10 sm:py-12">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">
          Local knowledge, shared
        </p>
        <h1 className="mt-3 max-w-3xl text-3xl font-bold sm:text-4xl">
          Guide-led experiences around Nairobi
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-teal-50">
          Explore experiences published by guides whose current profiles have been reviewed by
          NaiTour. Guide verification reflects reviewed evidence; it does not guarantee a guide’s
          safety or conduct.
        </p>
      </section>

      <form
        className="mt-7 grid gap-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={applyFilters}
      >
        {(filters.attractionId || filters.guideId) && (
          <p className="rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-950 sm:col-span-2 lg:col-span-6">
            {filters.attractionId && "Showing services linked to the selected attraction."}
            {filters.attractionId && filters.guideId && " "}
            {filters.guideId && "Showing services offered by the selected guide."} Clear Filters
            keeps this context. Use the separate action to remove it.
          </p>
        )}
        <label className="lg:col-span-2">
          <span className="mb-1.5 block text-sm font-semibold text-stone-800">Search services</span>
          <input
            className="w-full rounded-xl border border-stone-300 px-3.5 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            maxLength={100}
            onChange={(event) => setDraft((value) => ({ ...value, q: event.target.value }))}
            placeholder="Title, guide, language or place"
            value={draft.q ?? ""}
          />
        </label>
        <label>
          <span className="mb-1.5 block text-sm font-semibold text-stone-800">Language</span>
          <input
            className="w-full rounded-xl border border-stone-300 px-3.5 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            maxLength={100}
            onChange={(event) => setDraft((value) => ({ ...value, language: event.target.value }))}
            placeholder="e.g. Kiswahili"
            value={draft.language ?? ""}
          />
        </label>
        <label>
          <span className="mb-1.5 block text-sm font-semibold text-stone-800">Service area</span>
          <input
            className="w-full rounded-xl border border-stone-300 px-3.5 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            maxLength={100}
            onChange={(event) =>
              setDraft((value) => ({ ...value, serviceArea: event.target.value }))
            }
            placeholder="e.g. Karen"
            value={draft.serviceArea ?? ""}
          />
        </label>
        <label>
          <span className="mb-1.5 block text-sm font-semibold text-stone-800">Attraction</span>
          <input
            className="w-full rounded-xl border border-stone-300 px-3.5 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            maxLength={100}
            onChange={(event) =>
              setDraft((value) => ({ ...value, attraction: event.target.value }))
            }
            placeholder="e.g. Karura Forest"
            value={draft.attraction ?? ""}
          />
        </label>
        <label>
          <span className="mb-1.5 block text-sm font-semibold text-stone-800">Category</span>
          <select
            className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            disabled={categoriesLoading || Boolean(categoriesError)}
            onChange={(event) =>
              setDraft((value) => ({ ...value, categoryId: event.target.value || undefined }))
            }
            value={draft.categoryId ?? ""}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          {categoriesLoading && (
            <span className="mt-1 block text-xs text-stone-500">Loading categories…</span>
          )}
          {categoriesError && (
            <span className="mt-1 block text-xs text-amber-800" role="status">
              {categoriesError}{" "}
              <button
                className="underline"
                onClick={() => setCategoriesRetry((value) => value + 1)}
                type="button"
              >
                Retry
              </button>
            </span>
          )}
        </label>
        <label className="sm:col-span-2 lg:col-span-2">
          <span className="mb-1.5 block text-sm font-semibold text-stone-800">Sort results</span>
          <select
            className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            onChange={(event) =>
              setDraft((value) => ({
                ...value,
                sort: event.target.value as ServiceFilters["sort"],
              }))
            }
            value={draft.sort ?? "title"}
          >
            <option value="title">Title</option>
            <option value="price-asc">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
            <option value="duration-asc">Duration: short to long</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-3 sm:col-span-2 lg:col-span-6">
          <button
            className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            type="submit"
          >
            Search services
          </button>
          <button
            className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 transition hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            onClick={clearFilters}
            type="button"
          >
            Clear filters
          </button>
          {(filters.attractionId || filters.guideId) && (
            <button
              className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 transition hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              onClick={clearContextFilters}
              type="button"
            >
              Clear attraction/guide context
            </button>
          )}
        </div>
      </form>

      <section aria-live="polite" className="mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-teal-800">
              Published services
            </p>
            <h2 className="mt-1 text-2xl font-bold text-stone-900">Explore with local guides</h2>
          </div>
          {!loading && !error && (
            <p className="text-sm text-stone-600">
              {pagination.totalItems} {pagination.totalItems === 1 ? "service" : "services"}
            </p>
          )}
        </div>
        {loading ? (
          <ServiceLoading />
        ) : error ? (
          <ServiceError message={error} retry={() => setRetry((value) => value + 1)} />
        ) : services.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white/70 px-6 py-12 text-center">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">
              More experiences ahead
            </p>
            <h2 className="mt-3 text-xl font-bold text-stone-900">
              No published services match yet
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-stone-600">
              Try a broader search or clear a filter. Only services approved for publication are
              shown here.
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {services.map((service) => (
                <ServiceCard key={service.id} onNavigate={onNavigate} service={service} />
              ))}
            </div>
            {pagination.totalPages > 1 && (
              <nav
                aria-label="Guide service pages"
                className="mt-8 flex items-center justify-center gap-4"
              >
                <button
                  className="rounded-xl border border-stone-300 px-4 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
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
                  className="rounded-xl border border-stone-300 px-4 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-50"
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

function GuideServiceDetailPage({
  onNavigate,
  serviceId,
  session,
  authReady = false,
  authUnavailable = false,
  onRetryAuth,
}: {
  onNavigate: Props["onNavigate"];
  serviceId: string;
  session?: AuthSession | null;
  authReady?: boolean;
  authUnavailable?: boolean;
  onRetryAuth?: () => void;
}) {
  const [service, setService] = useState<PublicGuideService | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [requestMessage, setRequestMessage] = useState("");
  const [preferredDate, setPreferredDate] = useState("");
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestError, setRequestError] = useState("");
  const dateBounds = preferredDateBounds();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchPublicGuideService(serviceId, controller.signal)
      .then(setService)
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(
          cause instanceof PublicGuideServiceApiError ? cause.message : "Please retry in a moment.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [serviceId, retry]);

  if (loading)
    return (
      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8" role="status" aria-busy="true">
        Loading guide service details…
      </main>
    );
  if (error || !service)
    return (
      <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        <button
          className="mb-5 text-sm font-semibold text-teal-900 underline underline-offset-4"
          onClick={() => onNavigate("/services")}
          type="button"
        >
          Back to guide services
        </button>
        <ServiceError
          message={error || "This service is no longer available."}
          retry={() => setRetry((value) => value + 1)}
        />
      </main>
    );

  const eligibleServiceId = service.id;

  function focusRequestForm() {
    document.getElementById("service-request-title")?.scrollIntoView({ block: "start" });
    document.getElementById("request-message")?.focus({ preventScroll: true });
  }

  function focusBookingForm() {
    document.getElementById("booking-request-section")?.scrollIntoView({ block: "start" });
  }

  async function sendRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreateTouristGuideRequest(session?.user.role, authReady) || requestBusy) return;
    const submittingUserId = session?.user.id;
    if (!submittingUserId || getAuthSession()?.user.id !== submittingUserId) {
      setRequestError(
        "Your account changed. Review the service and submit again from your current tourist session.",
      );
      return;
    }
    const message = requestMessage.trim();
    if (message.length < 1 || message.length > 2000) {
      setRequestError("Write a message of up to 2,000 characters before sending.");
      return;
    }
    setRequestBusy(true);
    setRequestError("");
    try {
      const request = await createTouristRequest({
        serviceId: eligibleServiceId,
        message,
        ...(preferredDate ? { preferredDate } : {}),
      });
      if (getAuthSession()?.user.id !== submittingUserId) return;
      onNavigate(`/tourist/requests/${encodeURIComponent(request.id)}`);
    } catch (cause) {
      if (cause instanceof TouristGuideRequestApiError && cause.code === "ACTIVE_REQUEST_EXISTS") {
        setRequestError(
          "You already have an active request for this service. Check My Requests for its status.",
        );
      } else {
        setRequestError(cause instanceof Error ? cause.message : "We could not send your request.");
      }
    } finally {
      setRequestBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
      <button
        className="mb-5 text-sm font-semibold text-teal-900 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
        onClick={() => onNavigate("/services")}
        type="button"
      >
        ← All guide services
      </button>
      <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="inline-flex rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-900">
              Published guide experience
            </p>
            <h1 className="mt-3 text-3xl font-bold text-stone-900 sm:text-4xl">{service.title}</h1>
          </div>
          <p className="text-xl font-bold text-teal-900">
            {formatPublicServicePrice(service.price)}
          </p>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {authUnavailable ? (
            <button
              className="rounded-xl border border-amber-700 px-5 py-3 font-semibold text-amber-950 hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-800"
              onClick={onRetryAuth}
              type="button"
            >
              Retry sign-in check
            </button>
          ) : !authReady ? (
            <p className="text-sm text-stone-600" role="status">
              Checking your sign-in before enabling requests…
            </p>
          ) : !session ? (
            <button
              className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              onClick={() => onNavigate("/login")}
              type="button"
            >
              Sign in to send a request
            </button>
          ) : session.user.role === "TOURIST" ? (
            <>
              <button
                className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                onClick={focusBookingForm}
                type="button"
              >
                Request booking
              </button>
              <button
                className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 transition hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                onClick={focusRequestForm}
                type="button"
              >
                Send a separate inquiry
              </button>
            </>
          ) : !session ? (
            <button
              className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              onClick={focusBookingForm}
              type="button"
            >
              Request booking
            </button>
          ) : null}
        </div>
        <p className="mt-6 whitespace-pre-line leading-7 text-stone-700">{service.description}</p>
        <dl className="mt-8 grid gap-4 rounded-2xl bg-stone-50 p-5 sm:grid-cols-2">
          {service.serviceArea && (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">
                Service area
              </dt>
              <dd className="mt-1 font-semibold text-stone-900">{service.serviceArea}</dd>
            </div>
          )}
          {service.durationMinutes && (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">Duration</dt>
              <dd className="mt-1 font-semibold text-stone-900">
                {service.durationMinutes} minutes
              </dd>
            </div>
          )}
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">Languages</dt>
            <dd className="mt-1 font-semibold text-stone-900">{service.languages.join(", ")}</dd>
          </div>
          {service.attraction && (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">
                Associated attraction
              </dt>
              <dd className="mt-1">
                <a
                  className="font-semibold text-teal-900 underline underline-offset-4"
                  href={`/attractions/${encodeURIComponent(service.attraction.slug)}`}
                  onClick={(event) =>
                    navigateLink(
                      event,
                      `/attractions/${encodeURIComponent(service.attraction!.slug)}`,
                      onNavigate,
                    )
                  }
                >
                  {service.attraction.name}
                </a>
              </dd>
            </div>
          )}
        </dl>
        {service.availabilityDescription && (
          <section className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <h2 className="font-bold text-amber-950">General availability information</h2>
            <p className="mt-2 leading-6 text-amber-900">{service.availabilityDescription}</p>
            <p className="mt-2 text-sm text-amber-900">
              This is general information only; live booking availability is not provided.
            </p>
          </section>
        )}
        <section className="mt-8 border-t border-stone-100 pt-7">
          <h2 className="text-lg font-bold text-stone-900">Your guide</h2>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <GuideAvatar guide={service.guide} large />
            <div className="min-w-0 flex-1">
              <p className="text-xl font-bold text-stone-900">{service.guide.displayName}</p>
              <p className="mt-1 text-sm font-semibold text-teal-800">Verified guide</p>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                NaiTour’s verification reflects submitted evidence reviewed by an administrator; it
                is not a guarantee of safety or conduct.
              </p>
            </div>
            <a
              className="rounded-xl border border-teal-800 px-4 py-2.5 font-semibold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              href={`/guides/${encodeURIComponent(service.guide.id)}`}
              onClick={(event) =>
                navigateLink(event, `/guides/${encodeURIComponent(service.guide.id)}`, onNavigate)
              }
            >
              View guide profile
            </a>
          </div>
        </section>
        <div id="booking-request-section">
          <TouristBookingRequest
            serviceId={service.id}
            listedPrice={service.price}
            session={session}
            authReady={authReady}
            authUnavailable={authUnavailable}
            onRetryAuth={onRetryAuth ?? (() => undefined)}
            onNavigate={onNavigate}
          />
        </div>
        <section
          id="service-request-form"
          className="mt-8 border-t border-stone-100 pt-7"
          aria-labelledby="service-request-title"
        >
          <h2 id="service-request-title" className="text-xl font-bold text-stone-900">
            Contact this guide
          </h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            Send a request about this service. It is not a booking or reservation, and no payment is
            taken.
          </p>
          {authUnavailable ? (
            <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950" role="alert">
              <p>We could not confirm your session, so request actions are paused.</p>
              {onRetryAuth && (
                <button
                  className="mt-3 rounded-lg border border-amber-900 px-3 py-2 font-semibold"
                  onClick={onRetryAuth}
                  type="button"
                >
                  Retry session check
                </button>
              )}
            </div>
          ) : !authReady ? (
            <p className="mt-4 rounded-xl bg-stone-50 p-4 text-sm text-stone-700" role="status">
              Checking your sign-in before enabling private actions…
            </p>
          ) : !session ? (
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
                onClick={() => onNavigate("/login")}
                type="button"
              >
                Sign in as a tourist
              </button>
              <button
                className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50"
                onClick={() => onNavigate("/register")}
                type="button"
              >
                Create a tourist account
              </button>
            </div>
          ) : !canCreateTouristGuideRequest(session.user.role, authReady) ? (
            <p className="mt-4 rounded-xl bg-stone-50 p-4 text-sm leading-6 text-stone-700">
              Guide requests are sent from a TOURIST account. Sign out and sign in as a tourist to
              contact this guide.
            </p>
          ) : (
            <form className="mt-5 space-y-4" onSubmit={(event) => void sendRequest(event)}>
              <label className="block text-sm font-semibold text-stone-800">
                Message to the guide
                <textarea
                  id="request-message"
                  className="mt-2 min-h-32 w-full rounded-xl border border-stone-300 p-3 font-normal focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                  maxLength={2000}
                  required
                  value={requestMessage}
                  onChange={(event) => {
                    setRequestMessage(event.target.value);
                    setRequestError("");
                  }}
                />
                <span className="mt-1 block text-xs font-normal text-stone-500">
                  Up to 2,000 characters.
                </span>
              </label>
              <label className="block text-sm font-semibold text-stone-800">
                Preferred date <span className="font-normal text-stone-500">(optional)</span>
                <input
                  className="mt-2 block rounded-xl border border-stone-300 px-3 py-2.5 font-normal focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                  type="date"
                  min={dateBounds.min}
                  max={dateBounds.max}
                  value={preferredDate}
                  onChange={(event) => {
                    setPreferredDate(event.target.value);
                    setRequestError("");
                  }}
                />
                <span className="mt-1 block text-xs font-normal text-stone-500">
                  This is a preference only; it does not check availability.
                </span>
              </label>
              {requestError && (
                <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900" role="alert">
                  {requestError}
                  {requestError.includes("active request") && (
                    <button
                      className="ml-1 font-semibold underline"
                      onClick={() => onNavigate("/tourist/requests")}
                      type="button"
                    >
                      Open My Requests
                    </button>
                  )}
                </p>
              )}
              <button
                className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={requestBusy || !requestMessage.trim()}
                type="submit"
              >
                {requestBusy ? "Sending request…" : "Send request"}
              </button>
            </form>
          )}
        </section>
      </article>
    </main>
  );
}

export default function GuideServiceDiscoveryPage(props: Props) {
  return props.serviceId ? (
    <GuideServiceDetailPage
      onNavigate={props.onNavigate}
      serviceId={props.serviceId}
      session={props.session}
      authReady={props.authReady}
      authUnavailable={props.authUnavailable}
      onRetryAuth={props.onRetryAuth}
    />
  ) : (
    <GuideServiceListPage {...props} />
  );
}
