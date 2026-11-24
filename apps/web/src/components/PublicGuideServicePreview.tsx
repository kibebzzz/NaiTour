import { useEffect, useState } from "react";
import {
  fetchPublicGuideServices,
  formatPublicServicePrice,
  PublicGuideServiceApiError,
  type PublicGuideService,
  type PublicGuideServiceFilters,
} from "../api/public-guide-services.ts";

type PreviewFilters = Pick<PublicGuideServiceFilters, "attractionId" | "guideId">;

type Props = {
  heading: string;
  filters: PreviewFilters;
  viewAllHref: string;
  viewAllLabel: string;
  emptyMessage: string;
  onNavigate: (path: string) => void;
};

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

function ServiceCard({
  service,
  onNavigate,
}: {
  service: PublicGuideService;
  onNavigate: Props["onNavigate"];
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const initials = service.guide.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("en") ?? "")
    .join("");
  const servicePath = `/services/${encodeURIComponent(service.id)}`;
  const guidePath = `/guides/${encodeURIComponent(service.guide.id)}`;

  return (
    <article className="naitour-content-card flex h-full flex-col rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-bold leading-snug text-stone-900">
          <a
            className="rounded text-teal-950 underline-offset-4 hover:text-teal-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            href={servicePath}
            onClick={(event) => navigateLink(event, servicePath, onNavigate)}
          >
            {service.title}
          </a>
        </h3>
        <span className="shrink-0 text-sm font-bold text-teal-900">
          {formatPublicServicePrice(service.price)}
        </span>
      </div>
      <p className="mt-3 line-clamp-3 text-sm leading-6 text-stone-600">{service.description}</p>
      <div className="mt-3 flex flex-wrap gap-2 text-xs text-stone-600">
        {service.durationMinutes !== null && (
          <span className="rounded-full bg-stone-100 px-3 py-1.5">
            {service.durationMinutes} minutes
          </span>
        )}
        {service.serviceArea && (
          <span className="rounded-full bg-stone-100 px-3 py-1.5">{service.serviceArea}</span>
        )}
        {service.attraction && (
          <a
            className="rounded-full bg-stone-100 px-3 py-1.5 font-medium text-teal-900 underline-offset-2 hover:underline"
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
        )}
      </div>
      <div className="mt-auto flex items-center gap-3 border-t border-stone-100 pt-4 mt-5">
        {service.guide.profilePhotoUrl && !photoFailed ? (
          <img
            alt=""
            className="h-10 w-10 rounded-full object-cover ring-2 ring-teal-100"
            loading="lazy"
            onError={() => setPhotoFailed(true)}
            src={service.guide.profilePhotoUrl}
          />
        ) : (
          <span
            aria-hidden="true"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal-100 text-sm font-bold text-teal-900"
          >
            {initials}
          </span>
        )}
        <div className="min-w-0">
          <a
            className="block truncate text-sm font-semibold text-stone-900 underline-offset-2 hover:text-teal-800 hover:underline"
            href={guidePath}
            onClick={(event) => navigateLink(event, guidePath, onNavigate)}
          >
            {service.guide.displayName}
          </a>
          <p className="text-xs font-medium text-teal-800">Verified guide</p>
        </div>
        <a
          className="ml-auto shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-teal-900 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          href={servicePath}
          onClick={(event) => navigateLink(event, servicePath, onNavigate)}
        >
          Details
        </a>
      </div>
    </article>
  );
}

export default function PublicGuideServicePreview({
  heading,
  filters,
  viewAllHref,
  viewAllLabel,
  emptyMessage,
  onNavigate,
}: Props) {
  const [services, setServices] = useState<PublicGuideService[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchPublicGuideServices({ ...filters, page: 1, pageSize: 3, sort: "title" }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setServices(result.services);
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
  }, [filters.attractionId, filters.guideId, retry]);

  return (
    <section
      className="naitour-glass-context mt-8 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7"
      aria-labelledby="guide-service-preview-heading"
      aria-live="polite"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h2
          className="text-xl font-bold text-stone-900 sm:text-2xl"
          id="guide-service-preview-heading"
        >
          {heading}
        </h2>
        <a
          className="text-sm font-semibold text-teal-900 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          href={viewAllHref}
          onClick={(event) => navigateLink(event, viewAllHref, onNavigate)}
        >
          {viewAllLabel}
        </a>
      </div>
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" role="status">
          {[0, 1, 2].map((item) => (
            <div className="naitour-skeleton h-44 rounded-2xl bg-stone-100" key={item} />
          ))}
          <span className="sr-only">Loading published guide experiences</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5" role="alert">
          <p className="text-sm leading-6 text-amber-950">{error}</p>
          <button
            className="mt-3 rounded-lg border border-amber-800 px-3 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-800"
            onClick={() => setRetry((value) => value + 1)}
            type="button"
          >
            Retry loading experiences
          </button>
        </div>
      ) : services.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 px-5 py-7 text-sm leading-6 text-stone-600">
          {emptyMessage}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => (
            <ServiceCard key={service.id} service={service} onNavigate={onNavigate} />
          ))}
        </div>
      )}
    </section>
  );
}
