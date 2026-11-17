import { useState } from "react";
import type { ContentKind, TourismContent } from "../api/tourism.ts";

function priceText(content: TourismContent): string {
  const price = content.entryFee ?? content.price;
  if (price === null || price === undefined) return "Price details available";
  const amount = Number(price);
  if (!Number.isFinite(amount)) return "Price details available";
  try {
    return new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency: content.currency?.trim() || "KES",
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${content.currency?.trim() || "KES"} ${amount.toFixed(2)}`;
  }
}

export function ContentCard({ content, kind }: { content: TourismContent; kind: ContentKind }) {
  const [imageFailed, setImageFailed] = useState(false);
  const image = content.imageReferences[0];

  return (
    <a
      className="group overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-teal-700 focus:ring-offset-2"
      href={`/${kind}/${encodeURIComponent(content.slug)}`}
      data-naitour-link
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        window.history.pushState({}, "", event.currentTarget.href);
        window.dispatchEvent(new Event("naitour:navigate"));
        window.scrollTo({ top: 0, behavior: "auto" });
      }}
    >
      <div className="relative aspect-[16/10] overflow-hidden bg-gradient-to-br from-teal-100 via-amber-50 to-stone-200">
        {image && !imageFailed ? (
          <img
            alt={content.name}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
            loading="lazy"
            onError={() => setImageFailed(true)}
            src={image}
          />
        ) : (
          <div className="flex h-full items-end bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-amber-100 via-teal-50 to-stone-200 p-5">
            <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-semibold tracking-wide text-teal-900">
              NAITOUR · NAIROBI
            </span>
          </div>
        )}
        <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-teal-900 shadow-sm">
          {content.category.name}
        </span>
      </div>
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-bold leading-snug text-stone-900 group-hover:text-teal-800">
            {content.name}
          </h3>
          <span className="shrink-0 text-sm font-semibold text-teal-800">{priceText(content)}</span>
        </div>
        <p className="mt-2 line-clamp-2 text-sm leading-6 text-stone-600">{content.description}</p>
        <div className="mt-4 flex items-center justify-between gap-3 text-sm text-stone-500">
          <span className="truncate">{content.locationName || "Nairobi, Kenya"}</span>
          {content.durationMinutes ? (
            <span className="shrink-0">{content.durationMinutes} min</span>
          ) : null}
        </div>
      </div>
    </a>
  );
}

export function LoadingState({ label = "Finding places and experiences…" }: { label?: string }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label={label} aria-busy="true">
      {[0, 1, 2].map((item) => (
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white" key={item}>
          <div className="aspect-[16/10] animate-pulse bg-stone-200" />
          <div className="space-y-3 p-5">
            <div className="h-5 w-2/3 animate-pulse rounded bg-stone-200" />
            <div className="h-4 w-full animate-pulse rounded bg-stone-100" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-stone-100" />
          </div>
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-stone-300 bg-white/70 px-6 py-12 text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">
        A little room to explore
      </p>
      <h3 className="mt-3 text-xl font-bold text-stone-900">{title}</h3>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-stone-600">{message}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 px-6 py-8 text-center" role="alert">
      <h3 className="font-bold text-red-900">We couldn’t load this just now</h3>
      <p className="mt-2 text-sm leading-6 text-red-800">{message}</p>
      <button
        className="mt-4 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
        onClick={onRetry}
        type="button"
      >
        Try again
      </button>
    </div>
  );
}
