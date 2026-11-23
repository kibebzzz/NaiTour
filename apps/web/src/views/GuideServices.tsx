import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  archiveGuideService,
  createGuideService,
  fetchGuideServices,
  submitGuideService,
  updateGuideService,
  type GuideService,
  type GuideServiceFields,
  type GuideServiceFilters,
  type GuideServiceStatus,
} from "../api/guide-services.ts";
import { fetchGuideApplication } from "../api/guide.ts";
import { fetchContent, type TourismContent } from "../api/tourism.ts";
import {
  canSubmitGuideService,
  emptyGuideServiceFields,
  getGuideServiceSubmissionBlockers,
  serviceFieldsFromRecord,
  splitServiceLanguages,
} from "./guide-services-ux.ts";

const statusStyle: Record<GuideServiceStatus, string> = {
  DRAFT: "bg-stone-100 text-stone-800",
  PENDING: "bg-amber-100 text-amber-900",
  PUBLISHED: "bg-teal-100 text-teal-900",
  REJECTED: "bg-rose-100 text-rose-900",
  SUSPENDED: "bg-red-100 text-red-900",
  ARCHIVED: "bg-stone-200 text-stone-700",
};

const statusHelp: Record<GuideServiceStatus, string> = {
  DRAFT: "Only you can see this draft. Save changes as you work.",
  PENDING: "Your service is locked while it awaits administrator review.",
  PUBLISHED: "This service is approved. Editing it returns it to a private draft for review.",
  REJECTED: "Review the feedback, update the draft, then resubmit when ready.",
  SUSPENDED: "This service is unavailable while suspended and cannot be edited here.",
  ARCHIVED: "This service is archived and cannot be edited or submitted.",
};

function isEditable(status: GuideServiceStatus | null) {
  return status === null || status === "DRAFT" || status === "REJECTED" || status === "PUBLISHED";
}

export default function GuideServicesPage() {
  const [services, setServices] = useState<GuideService[]>([]);
  const [selected, setSelected] = useState<GuideService | null>(null);
  const [fields, setFields] = useState<GuideServiceFields>(emptyGuideServiceFields);
  const [languageInput, setLanguageInput] = useState("");
  const [verificationStatus, setVerificationStatus] = useState<
    "DRAFT" | "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED" | null
  >(null);
  const [attractions, setAttractions] = useState<TourismContent[]>([]);
  const [loading, setLoading] = useState(true);
  const [attractionsLoading, setAttractionsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [queryDraft, setQueryDraft] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<GuideServiceStatus | "">("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const reloadServices = useCallback(
    async (overrides: Partial<GuideServiceFilters> = {}) => {
      setLoading(true);
      setError("");
      try {
        const result = await fetchGuideServices({
          page,
          pageSize: 10,
          q: query,
          status: statusFilter || undefined,
          ...overrides,
        });
        setServices(result.services);
        setTotalPages(Math.max(1, result.pagination.totalPages));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Unable to load your services.");
      } finally {
        setLoading(false);
      }
    },
    [page, query, statusFilter],
  );

  useEffect(() => {
    let active = true;
    fetchGuideApplication()
      .then((application) => {
        if (active) setVerificationStatus(application.verificationStatus);
      })
      .catch((caught: unknown) => {
        if (active)
          setError(caught instanceof Error ? caught.message : "Unable to load guide status.");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setAttractionsLoading(true);
    fetchContent("attractions", { page: 1, pageSize: 50 })
      .then((result) => {
        if (active) setAttractions(result.items);
      })
      .catch(() => {
        if (active) setAttractions([]);
      })
      .finally(() => {
        if (active) setAttractionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void reloadServices();
  }, [reloadServices]);

  const blockers = useMemo(() => getGuideServiceSubmissionBlockers(fields), [fields]);
  const status = selected?.status ?? null;
  const editable = isEditable(status);

  function startNew() {
    setSelected(null);
    setFields(emptyGuideServiceFields);
    setLanguageInput("");
    setError("");
    setNotice("");
  }

  function chooseService(service: GuideService) {
    setSelected(service);
    setFields(serviceFieldsFromRecord(service));
    setLanguageInput(service.languages.join(", "));
    setError("");
    setNotice("");
  }

  function setField<K extends keyof GuideServiceFields>(key: K, value: GuideServiceFields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
    setError("");
    setNotice("");
  }

  function resetServiceListFilters() {
    setQueryDraft("");
    setQuery("");
    setStatusFilter("");
    setPage(1);
  }

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!editable || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const normalized = {
        ...fields,
        serviceArea: fields.serviceArea?.trim() || null,
        availabilityDescription: fields.availabilityDescription?.trim() || null,
        price: fields.price?.trim() || null,
        languages: splitServiceLanguages(languageInput),
      };
      const updated = selected
        ? await updateGuideService(selected.id, normalized)
        : await createGuideService({
            ...normalized,
            title: fields.title.trim(),
            description: fields.description.trim(),
          });
      const wasPublished = selected?.status === "PUBLISHED";
      setSelected(updated);
      setFields(serviceFieldsFromRecord(updated));
      setLanguageInput(updated.languages.join(", "));
      setNotice(
        wasPublished
          ? "Saved as a draft. Changes need administrator review before publication returns."
          : "Service draft saved.",
      );
      resetServiceListFilters();
      await reloadServices({ page: 1, q: "", status: undefined });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We could not save this service.");
    } finally {
      setSaving(false);
    }
  }

  async function submitForReview() {
    if (!selected || !canSubmitGuideService(fields, verificationStatus) || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const submitted = await submitGuideService(selected.id);
      setSelected(submitted);
      setFields(serviceFieldsFromRecord(submitted));
      setNotice("Service submitted. Editing is locked while an administrator reviews it.");
      resetServiceListFilters();
      await reloadServices({ page: 1, q: "", status: undefined });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We could not submit this service.");
    } finally {
      setSaving(false);
    }
  }

  async function archive() {
    if (
      !selected ||
      saving ||
      !window.confirm("Archive this service? It will no longer be editable or submit-ready.")
    )
      return;
    setSaving(true);
    setError("");
    try {
      const archived = await archiveGuideService(selected.id);
      setSelected(archived);
      setNotice("Service archived.");
      await reloadServices();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We could not archive this service.");
    } finally {
      setSaving(false);
    }
  }

  function updatePrice(value: string) {
    const trimmed = value.trim();
    setField("price", trimmed === "" ? null : trimmed);
  }

  const canSubmit =
    selected !== null &&
    (selected.status === "DRAFT" || selected.status === "REJECTED") &&
    canSubmitGuideService(fields, verificationStatus);

  return (
    <main
      className="mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-12 lg:px-10"
      aria-labelledby="guide-services-title"
    >
      <header className="rounded-3xl bg-teal-900 px-6 py-8 text-white sm:px-9 sm:py-10">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-200">
          Guide workspace
        </p>
        <h1 id="guide-services-title" className="mt-2 text-3xl font-bold sm:text-4xl">
          My Services
        </h1>
        <p className="mt-3 max-w-3xl leading-7 text-teal-50">
          Save private drafts at any time. Only currently verified guides can submit services for
          administrator review.
        </p>
        <p className="mt-4 text-sm text-teal-100">
          Guide verification: <strong>{verificationStatus ?? "Loading"}</strong>
        </p>
      </header>

      {error && (
        <p className="mt-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-900" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-5 rounded-xl bg-teal-50 p-4 text-sm text-teal-900" role="status">
          {notice}
        </p>
      )}

      <div className="mt-7 grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
        <section
          className="rounded-3xl bg-white p-5 shadow-sm sm:p-6"
          aria-labelledby="service-list-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="service-list-title" className="text-xl font-bold">
              Your service drafts and reviews
            </h2>
            <button
              type="button"
              onClick={startNew}
              className="rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            >
              New service
            </button>
          </div>
          <form
            className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
              setQuery(queryDraft.trim());
            }}
          >
            <label className="sr-only" htmlFor="service-search">
              Search your services
            </label>
            <input
              id="service-search"
              value={queryDraft}
              onChange={(event) => setQueryDraft(event.target.value)}
              placeholder="Search service titles"
              className="rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15"
            />
            <button
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-semibold hover:bg-stone-50"
              type="submit"
            >
              Search
            </button>
          </form>
          <label className="mt-3 block text-sm text-stone-700">
            Filter by status
            <select
              value={statusFilter}
              onChange={(event) => {
                setPage(1);
                setStatusFilter(event.target.value as GuideServiceStatus | "");
              }}
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15"
            >
              <option value="">All statuses</option>
              {(
                ["DRAFT", "PENDING", "PUBLISHED", "REJECTED", "SUSPENDED", "ARCHIVED"] as const
              ).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          {loading ? (
            <p className="mt-6 text-sm text-stone-600" role="status">
              Loading your services…
            </p>
          ) : services.length === 0 ? (
            <p className="mt-6 rounded-2xl bg-stone-50 p-5 text-sm leading-6 text-stone-600">
              No services match this view yet. Start with a private draft; you can save it before
              guide verification.
            </p>
          ) : (
            <ul className="mt-5 space-y-3">
              {services.map((service) => (
                <li key={service.id}>
                  <button
                    type="button"
                    onClick={() => chooseService(service)}
                    aria-pressed={selected?.id === service.id}
                    className={`w-full rounded-2xl border p-4 text-left transition hover:border-teal-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${selected?.id === service.id ? "border-teal-700 bg-teal-50" : "border-stone-200 bg-white"}`}
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-stone-900">{service.title}</span>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle[service.status]}`}
                      >
                        {service.status}
                      </span>
                    </span>
                    <span className="mt-1 block text-sm text-stone-600">
                      {service.serviceArea || "Service area not added"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex items-center justify-between border-t border-stone-200 pt-4 text-sm">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className="rounded-lg px-3 py-2 font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-stone-600">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
              className="rounded-lg px-3 py-2 font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </section>

        <section
          className="rounded-3xl bg-white p-5 shadow-sm sm:p-6"
          aria-labelledby="service-editor-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="service-editor-title" className="text-xl font-bold">
              {selected ? "Service details" : "Create a service draft"}
            </h2>
            {status && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${statusStyle[status]}`}
              >
                {status}
              </span>
            )}
          </div>
          {status && <p className="mt-2 text-sm leading-6 text-stone-600">{statusHelp[status]}</p>}
          <form className="mt-5 space-y-4" onSubmit={save}>
            <label className="block text-sm font-medium text-stone-800">
              Service title
              <input
                required
                maxLength={120}
                value={fields.title}
                disabled={!editable || saving}
                onChange={(event) => setField("title", event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
              />
            </label>
            <label className="block text-sm font-medium text-stone-800">
              Description
              <textarea
                maxLength={5000}
                rows={5}
                value={fields.description}
                disabled={!editable || saving}
                onChange={(event) => setField("description", event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
              />
              <span className="mt-1 block text-xs font-normal text-stone-500">
                At least 30 characters are required before submission.
              </span>
            </label>
            <label className="block text-sm font-medium text-stone-800">
              Service area
              <input
                maxLength={160}
                value={fields.serviceArea ?? ""}
                disabled={!editable || saving}
                onChange={(event) => setField("serviceArea", event.target.value)}
                placeholder="For example, Nairobi CBD"
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
              />
            </label>
            <label className="block text-sm font-medium text-stone-800">
              Associated published attraction (optional)
              <select
                value={fields.attractionId ?? ""}
                disabled={!editable || saving || attractionsLoading}
                onChange={(event) => setField("attractionId", event.target.value || null)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
              >
                <option value="">No attraction association</option>
                {attractions.map((attraction) => (
                  <option key={attraction.id} value={attraction.id}>
                    {attraction.name}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs font-normal text-stone-500">
                Only published attractions in active categories are offered here.
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-stone-800">
                Duration in minutes (optional)
                <input
                  type="number"
                  min={1}
                  max={525600}
                  value={fields.durationMinutes ?? ""}
                  disabled={!editable || saving}
                  onChange={(event) =>
                    setField(
                      "durationMinutes",
                      event.target.value ? Number(event.target.value) : null,
                    )
                  }
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
                />
              </label>
              <label className="block text-sm font-medium text-stone-800">
                Price in KES (optional)
                <input
                  inputMode="decimal"
                  value={fields.price ?? ""}
                  disabled={!editable || saving}
                  onChange={(event) => updatePrice(event.target.value)}
                  placeholder="Leave blank if not set"
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
                />
                <span className="mt-1 block text-xs font-normal text-stone-500">
                  Use up to two decimal places.
                </span>
              </label>
            </div>
            <label className="block text-sm font-medium text-stone-800">
              Languages
              <input
                value={languageInput}
                disabled={!editable || saving}
                onChange={(event) => {
                  setLanguageInput(event.target.value);
                  setField("languages", splitServiceLanguages(event.target.value));
                }}
                placeholder="English, Kiswahili"
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
              />
            </label>
            <label className="block text-sm font-medium text-stone-800">
              Availability information (optional)
              <textarea
                maxLength={500}
                rows={2}
                value={fields.availabilityDescription ?? ""}
                disabled={!editable || saving}
                onChange={(event) => setField("availabilityDescription", event.target.value)}
                placeholder="General scheduling note only; this does not reserve a time."
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-stone-100"
              />
            </label>
            {!selected && (
              <p className="rounded-xl bg-stone-50 p-3 text-xs leading-5 text-stone-600">
                Saving creates a private DRAFT. It does not publish the service or make it visible
                to tourists.
              </p>
            )}
            <div className="flex flex-wrap gap-3 border-t border-stone-200 pt-5">
              {editable && (
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save draft"}
                </button>
              )}
              {selected && (selected.status === "DRAFT" || selected.status === "REJECTED") && (
                <button
                  type="button"
                  onClick={() => void submitForReview()}
                  disabled={!canSubmit || saving}
                  className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? "Submitting…" : "Submit for review"}
                </button>
              )}
              {selected &&
                (selected.status === "DRAFT" ||
                  selected.status === "REJECTED" ||
                  selected.status === "PUBLISHED") && (
                  <button
                    type="button"
                    onClick={() => void archive()}
                    disabled={saving}
                    className="rounded-xl border border-rose-300 px-5 py-3 font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                  >
                    Archive
                  </button>
                )}
            </div>
            {selected && (selected.status === "DRAFT" || selected.status === "REJECTED") && (
              <div className="rounded-xl bg-stone-50 p-4 text-sm leading-6 text-stone-700">
                {verificationStatus !== "VERIFIED" ? (
                  <p>
                    Current guide verification is required before this service can be submitted.
                    Your draft can still be saved.
                  </p>
                ) : blockers.length > 0 ? (
                  <>
                    <p>Complete these items before submission:</p>
                    <ul className="mt-2 list-disc pl-5">
                      {blockers.map((blocker) => (
                        <li key={blocker}>{blocker}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>
                    Ready to submit. Submission locks service edits until an administrator decides.
                  </p>
                )}
              </div>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}
