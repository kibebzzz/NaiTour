import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  AdminTourismApiError,
  createAdminActivity,
  createAdminAttraction,
  createAdminCategory,
  createEntrance,
  createEntranceSource,
  createGeneralLocation,
  entranceAction,
  entranceSourceAction,
  fetchAdminActivities,
  fetchAdminAttractions,
  fetchAdminCategories,
  fetchAdminEntrances,
  fetchEntranceSources,
  fetchGeneralLocation,
  setGeneralLocationActive,
  updateAdminActivity,
  updateAdminAttraction,
  updateAdminCategory,
  updateEntrance,
  updateEntranceSource,
  updateGeneralLocation,
  type AdminActivity,
  type AdminAttraction,
  type AdminPage,
  type Category,
  type ContentStatus,
  type Entrance,
  type EntranceSource,
  type GeneralLocation,
} from "../api/admin-tourism.ts";
import AdminWorkspaceNav from "../components/AdminWorkspaceNav.tsx";

type Props = { onNavigate: (path: string) => void };
type Tab = "categories" | "attractions" | "activities" | "entrances" | "locations";
type LoadState<T> =
  { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: T };

const panelClass =
  "rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-700 dark:bg-stone-900 sm:p-6";
const inputClass =
  "mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 outline-none transition focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 dark:border-stone-600 dark:bg-stone-950 dark:text-stone-100";
const primaryButton =
  "rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-60";
const secondaryButton =
  "rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800";
const dangerButton =
  "rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-900 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-100";
const labelClass = "block text-sm font-semibold text-stone-800 dark:text-stone-100";

function messageFor(error: unknown) {
  if (error instanceof AdminTourismApiError && error.status === 401)
    return "Your administrator session expired. Sign in again to continue.";
  if (error instanceof AdminTourismApiError && error.status === 403)
    return "This account is not authorized to manage tourism records.";
  return error instanceof Error
    ? error.message
    : "The request could not be completed. Please retry.";
}
function humanize(value: string) {
  return value
    .toLocaleLowerCase("en")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toLocaleUpperCase("en"));
}
function StatusPill({
  children,
  tone = "teal",
}: {
  children: ReactNode;
  tone?: "teal" | "stone" | "red" | "green";
}) {
  const tones = {
    teal: "bg-teal-50 text-teal-900 dark:bg-teal-950 dark:text-teal-100",
    stone: "bg-stone-100 text-stone-800 dark:bg-stone-800 dark:text-stone-100",
    red: "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100",
    green: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  };
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${tones[tone]}`}>
      {children}
    </span>
  );
}
function Feedback({ error, success }: { error: string; success: string }) {
  return (
    <>
      {error && (
        <p
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100"
          role="alert"
        >
          {error}
        </p>
      )}
      {success && (
        <p
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
          role="status"
        >
          {success}
        </p>
      )}
    </>
  );
}
function PanelLoad<T>({
  state,
  retry,
  children,
}: {
  state: LoadState<T>;
  retry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (state.kind === "loading")
    return (
      <div
        className={`${panelClass} text-sm text-stone-600 dark:text-stone-300`}
        role="status"
        aria-busy="true"
      >
        Loading tourism records…
      </div>
    );
  if (state.kind === "error")
    return (
      <div className={`${panelClass} border-red-200`} role="alert">
        <p className="text-sm text-red-800 dark:text-red-200">{state.message}</p>
        <button className={`${secondaryButton} mt-4`} type="button" onClick={retry}>
          Retry
        </button>
      </div>
    );
  return children(state.data);
}
function Pagination({
  page,
  pageSize,
  totalItems,
  onPage,
}: {
  page: number;
  pageSize: number;
  totalItems: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(totalItems / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-4 text-sm text-stone-600 dark:border-stone-700 dark:text-stone-300">
      <span>
        Page {page} of {pages} · {totalItems} records
      </span>
      <div className="flex gap-2">
        <button
          className={secondaryButton}
          type="button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
          className={secondaryButton}
          type="button"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
function AdminFrame({
  title,
  description,
  onNavigate,
  children,
}: {
  title: string;
  description: string;
  onNavigate: (path: string) => void;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-800 dark:text-teal-300">
        Administrator workspace
      </p>
      <div className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold text-stone-900 dark:text-stone-100 sm:text-4xl">
            {title}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600 dark:text-stone-300">
            {description}
          </p>
        </div>
        <button className={secondaryButton} onClick={() => onNavigate("/")} type="button">
          Explore NaiTour
        </button>
      </div>
      <AdminWorkspaceNav activePath="/admin/tourism" onNavigate={onNavigate} />
      <div className="mt-7">{children}</div>
    </main>
  );
}
function useCategories() {
  const [state, setState] = useState<LoadState<Category[]>>({ kind: "loading" });
  const load = useCallback(async () => {
    try {
      setState({ kind: "ready", data: await fetchAdminCategories() });
    } catch (error) {
      setState({ kind: "error", message: messageFor(error) });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { state, load, categories: state.kind === "ready" ? state.data : [] };
}
function SourcesList({
  sources,
}: {
  sources: Array<{
    sourceUrl: string;
    publisher: string;
    verifiedAt: string;
    supportedFacts: string[];
  }>;
}) {
  if (sources.length === 0)
    return (
      <p className="text-sm text-stone-500 dark:text-stone-400">
        No provenance records are available in this listing.
      </p>
    );
  return (
    <ul className="mt-2 space-y-2">
      {sources.map((source, index) => (
        <li
          className="break-words text-xs text-stone-600 dark:text-stone-300"
          key={`${source.sourceUrl}-${index}`}
        >
          <a
            className="font-semibold text-teal-800 underline dark:text-teal-300"
            href={source.sourceUrl}
            target="_blank"
            rel="noreferrer"
          >
            {source.publisher}
          </a>{" "}
          · checked {source.verifiedAt.slice(0, 10)} ·{" "}
          {source.supportedFacts.map(humanize).join(", ")}
        </li>
      ))}
    </ul>
  );
}

function CategoriesPanel({
  categories,
  reload,
}: {
  categories: Category[];
  reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<Category | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  function begin(category?: Category) {
    setFormOpen(true);
    setEditing(category ?? null);
    setName(category?.name ?? "");
    setSlug(category?.slug ?? "");
    setDescription(category?.description ?? "");
    setError("");
    setSuccess("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (editing)
        await updateAdminCategory(editing.id, { name, slug, description: description || null });
      else await createAdminCategory({ name, slug, description: description || null });
      await reload();
      setSuccess(
        editing
          ? "Category changes saved."
          : "Category created. Confirm its activation state before publishing related content.",
      );
      setFormOpen(false);
      setEditing(null);
      setName("");
      setSlug("");
      setDescription("");
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  async function toggle(category: Category) {
    const next = !category.isActive;
    if (
      !next &&
      !window.confirm(
        `Deactivate “${category.name}”? Public discovery will hide content in this category and open related inquiries may be cancelled.`,
      )
    )
      return;
    setError("");
    setSuccess("");
    try {
      await updateAdminCategory(category.id, { isActive: next });
      await reload();
      setSuccess(`Category ${next ? "activated" : "deactivated"}.`);
    } catch (cause) {
      setError(messageFor(cause));
    }
  }
  return (
    <div className="space-y-5">
      <Feedback error={error} success={success} />
      <section className={panelClass}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">Categories</h2>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
              Activation state controls public discovery eligibility. New categories use the
              existing backend default.
            </p>
          </div>
          <button className={primaryButton} type="button" onClick={() => begin()}>
            Add category
          </button>
        </div>
        {formOpen ? (
          <form
            className="mt-5 grid gap-3 rounded-xl border border-stone-200 p-4 dark:border-stone-700 sm:grid-cols-2"
            onSubmit={save}
          >
            <h3 className="font-bold text-stone-900 dark:text-stone-100 sm:col-span-2">
              {editing ? "Edit category" : "New category"}
            </h3>
            <label className={labelClass}>
              Name
              <input
                className={inputClass}
                maxLength={100}
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className={labelClass}>
              Slug
              <input
                className={inputClass}
                maxLength={120}
                required
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
              />
              <span className="mt-1 block text-xs font-normal text-stone-500">
                Lowercase letters, numbers and hyphens.
              </span>
            </label>
            <label className={`${labelClass} sm:col-span-2`}>
              Description (optional)
              <textarea
                className={inputClass}
                maxLength={500}
                rows={2}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button className={primaryButton} type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save category"}
              </button>
              <button className={secondaryButton} type="button" onClick={() => setFormOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : null}
        <div className="mt-5 divide-y divide-stone-200 dark:divide-stone-700">
          {categories.length === 0 ? (
            <p className="py-6 text-sm text-stone-600 dark:text-stone-300">No categories found.</p>
          ) : (
            categories.map((category) => (
              <article
                className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                key={category.id}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-stone-900 dark:text-stone-100">
                      {category.name}
                    </h3>
                    <StatusPill tone={category.isActive ? "green" : "stone"}>
                      {category.isActive ? "ACTIVE" : "INACTIVE"}
                    </StatusPill>
                  </div>
                  <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                    {category.slug}
                    {category.description ? ` · ${category.description}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button className={secondaryButton} type="button" onClick={() => begin(category)}>
                    Edit
                  </button>
                  <button
                    className={category.isActive ? dangerButton : primaryButton}
                    type="button"
                    onClick={() => void toggle(category)}
                  >
                    {category.isActive ? "Deactivate" : "Activate"}
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

type ContentKind = "attractions" | "activities";
function AttractionLocationSummary({ attractionId }: { attractionId: string }) {
  const [state, setState] = useState<
    LoadState<{
      verified: number;
      pending: number;
      rejected: number;
      archived: number;
      general: GeneralLocation | null;
    }>
  >({ kind: "loading" });
  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const [entrances, general] = await Promise.all([
        fetchAdminEntrances(attractionId, 1, 100),
        fetchGeneralLocation(attractionId),
      ]);
      setState({
        kind: "ready",
        data: {
          verified: entrances.items.filter((item) => item.verificationStatus === "VERIFIED").length,
          pending: entrances.items.filter((item) => item.verificationStatus === "PENDING").length,
          rejected: entrances.items.filter((item) => item.verificationStatus === "REJECTED").length,
          archived: entrances.items.filter((item) => item.verificationStatus === "ARCHIVED").length,
          general,
        },
      });
    } catch (error) {
      setState({ kind: "error", message: messageFor(error) });
    }
  }, [attractionId]);
  useEffect(() => {
    void load();
  }, [load]);
  if (state.kind === "loading")
    return (
      <p className="text-sm text-stone-600 dark:text-stone-300" role="status">
        Loading location verification state…
      </p>
    );
  if (state.kind === "error")
    return (
      <div role="alert" className="text-sm text-red-800 dark:text-red-200">
        <p>{state.message}</p>
        <button className="mt-2 underline" type="button" onClick={() => void load()}>
          Retry location summary
        </button>
      </div>
    );
  return (
    <dl className="grid gap-2 text-sm text-stone-700 dark:text-stone-200 sm:grid-cols-2">
      <div>
        <dt className="font-semibold">Verified visitor entrances</dt>
        <dd>{state.data.verified}</dd>
      </div>
      <div>
        <dt className="font-semibold">Other entrance records</dt>
        <dd>
          {state.data.pending} pending · {state.data.rejected} rejected · {state.data.archived}{" "}
          archived
        </dd>
      </div>
      <div className="sm:col-span-2">
        <dt className="font-semibold">General attraction point</dt>
        <dd>
          {state.data.general
            ? `${state.data.general.isActive ? "Active" : "Inactive"} GENERAL_ATTRACTION_POINT at ${state.data.general.latitude.toFixed(6)}, ${state.data.general.longitude.toFixed(6)}. This is not a verified entrance.`
            : "None recorded. This does not indicate that an entrance is verified."}
        </dd>
      </div>
    </dl>
  );
}

function ContentPanel({
  kind,
  categories,
  reloadCategories,
}: {
  kind: ContentKind;
  categories: Category[];
  reloadCategories: () => Promise<void>;
}) {
  const isAttraction = kind === "attractions";
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [status, setStatus] = useState<"ALL" | ContentStatus>("ALL");
  const [categorySlug, setCategorySlug] = useState("ALL");
  const attractionOptions = useAttractionOptions();
  const [attractionSearch, setAttractionSearch] = useState("");
  const [state, setState] = useState<LoadState<AdminPage<AdminAttraction | AdminActivity>>>({
    kind: "loading",
  });
  const [editor, setEditor] = useState<AdminAttraction | AdminActivity | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({
    slug: "",
    name: "",
    description: "",
    locationName: "",
    categoryId: "",
    imageReferences: "",
    currency: "KES",
    status: "DRAFT" as ContentStatus,
    address: "",
    visitorAccessInformation: "",
    operatingHours: "",
    entryFee: "",
    attractionId: "",
    meetingPoint: "",
    price: "",
    durationMinutes: "",
  });
  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const input = {
        page,
        pageSize: 20,
        ...(appliedQuery ? { q: appliedQuery } : {}),
        ...(status === "ALL" ? {} : { status }),
        ...(categorySlug === "ALL" ? {} : { category: categorySlug }),
      };
      const result = isAttraction
        ? await fetchAdminAttractions(input)
        : await fetchAdminActivities(input);
      setState({ kind: "ready", data: result });
    } catch (cause) {
      setState({ kind: "error", message: messageFor(cause) });
    }
  }, [page, appliedQuery, status, categorySlug, isAttraction]);
  useEffect(() => {
    void load();
  }, [load]);
  function begin(record?: AdminAttraction | AdminActivity) {
    setEditor(record ?? "new");
    setError("");
    setSuccess("");
    const attraction = record && "entryFee" in record ? record : null;
    const activity = record && "durationMinutes" in record ? record : null;
    setForm({
      slug: record?.slug ?? "",
      name: record?.name ?? "",
      description: record?.description ?? "",
      locationName: record?.locationName ?? "",
      categoryId:
        record?.category.id ??
        categories.find((item) => item.isActive)?.id ??
        categories[0]?.id ??
        "",
      imageReferences: record?.imageReferences.join("\n") ?? "",
      currency: record?.currency ?? "KES",
      status: record?.status ?? "DRAFT",
      address: attraction?.address ?? "",
      visitorAccessInformation: attraction?.visitorAccessInformation ?? "",
      operatingHours: attraction?.operatingHours
        ? JSON.stringify(attraction.operatingHours, null, 2)
        : "",
      entryFee: attraction?.entryFee ?? "",
      attractionId: activity?.attraction?.id ?? "",
      meetingPoint: activity?.meetingPoint ?? "",
      price: activity?.price ?? "",
      durationMinutes: activity?.durationMinutes?.toString() ?? "",
    });
  }
  function updateForm<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form.categoryId) {
      setError("Select a category before saving.");
      return;
    }
    if (
      form.status === "PUBLISHED" &&
      !categories.find((item) => item.id === form.categoryId)?.isActive
    ) {
      setError("A published record must belong to an active category.");
      return;
    }
    if (
      editor === "new" &&
      form.status === "PUBLISHED" &&
      !window.confirm(
        "Create this record as PUBLISHED? It will be visible in public discovery if all publication requirements are met.",
      )
    )
      return;
    if (
      editor !== "new" &&
      form.status !== (editor as AdminAttraction | AdminActivity).status &&
      !window.confirm(
        `Change publication status to ${form.status}? This affects public discovery eligibility.`,
      )
    )
      return;
    let operatingHours: Record<string, string> | undefined;
    if (isAttraction && form.operatingHours.trim()) {
      try {
        const parsed: unknown = JSON.parse(form.operatingHours);
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed) ||
          !Object.values(parsed).every((value) => typeof value === "string")
        )
          throw new Error();
        operatingHours = parsed as Record<string, string>;
      } catch {
        setError("Operating hours must be a JSON object with string values.");
        return;
      }
    }
    const images = form.imageReferences
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (images.length > 12) {
      setError("Add no more than 12 image URLs.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const common = {
        slug: form.slug,
        name: form.name,
        description: form.description,
        locationName: form.locationName || null,
        categoryId: form.categoryId,
        imageReferences: images,
        currency: form.currency,
        status: form.status,
      };
      if (isAttraction) {
        const payload = {
          ...common,
          address: form.address || null,
          visitorAccessInformation: form.visitorAccessInformation || null,
          operatingHours,
          entryFee: form.entryFee === "" ? null : Number(form.entryFee),
        };
        if (editor === "new") await createAdminAttraction(payload);
        else await updateAdminAttraction((editor as AdminAttraction).id, payload);
      } else {
        const payload = {
          ...common,
          attractionId: form.attractionId || null,
          meetingPoint: form.meetingPoint || null,
          price: form.price === "" ? null : Number(form.price),
          durationMinutes: form.durationMinutes === "" ? null : Number(form.durationMinutes),
        };
        if (editor === "new") await createAdminActivity(payload);
        else await updateAdminActivity((editor as AdminActivity).id, payload);
      }
      if (editor === "new") {
        setQuery("");
        setAppliedQuery("");
        setStatus("ALL");
        setCategorySlug("ALL");
        setPage(1);
      }
      await load();
      await reloadCategories();
      setSuccess(`${isAttraction ? "Attraction" : "Activity"} saved successfully.`);
      setEditor(null);
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  async function applySearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }
  return (
    <div className="space-y-5">
      <Feedback error={error} success={success} />
      <section className={panelClass}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
              {isAttraction ? "Attractions" : "Activities"}
            </h2>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
              Search, edit and control publication state using the validated ADMIN content APIs.
            </p>
          </div>
          <button className={primaryButton} type="button" onClick={() => begin()}>
            {isAttraction ? "Add attraction" : "Add activity"}
          </button>
        </div>
        <form
          className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(10rem,1fr)_auto_auto_auto]"
          onSubmit={applySearch}
        >
          <label className={labelClass}>
            Search
            <input
              className={inputClass}
              maxLength={120}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name or description"
            />
          </label>
          <label className={labelClass}>
            Status
            <select
              className={inputClass}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as typeof status);
                setPage(1);
              }}
            >
              <option value="ALL">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </label>
          <label className={labelClass}>
            Category
            <select
              className={inputClass}
              value={categorySlug}
              onChange={(event) => {
                setCategorySlug(event.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">All categories</option>
              {categories.map((item) => (
                <option key={item.id} value={item.slug}>
                  {item.name}
                  {item.isActive ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </label>
          <button className={`${primaryButton} self-end`} type="submit">
            Search
          </button>
        </form>
        {editor !== null && (
          <form
            className="mt-5 grid gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4 dark:border-teal-900 dark:bg-teal-950/20 sm:grid-cols-2"
            onSubmit={(event) => void save(event)}
          >
            <div className="sm:col-span-2">
              <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                {editor === "new"
                  ? `Create ${isAttraction ? "attraction" : "activity"}`
                  : `Edit ${isAttraction ? "attraction" : "activity"}`}
              </h3>
              <p className="mt-1 text-xs text-stone-600 dark:text-stone-300">
                A general map point is not a verified visitor entrance. Manage entrance evidence in
                the separate review section.
              </p>
            </div>
            <label className={labelClass}>
              Name
              <input
                className={inputClass}
                maxLength={160}
                required
                value={form.name}
                onChange={(event) => updateForm("name", event.target.value)}
              />
            </label>
            <label className={labelClass}>
              Slug
              <input
                className={inputClass}
                maxLength={160}
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                required
                value={form.slug}
                onChange={(event) => updateForm("slug", event.target.value)}
              />
            </label>
            <label className={labelClass}>
              Category
              <select
                className={inputClass}
                required
                value={form.categoryId}
                onChange={(event) => updateForm("categoryId", event.target.value)}
              >
                <option value="">Select category</option>
                {categories.map((item) => (
                  <option
                    key={item.id}
                    value={item.id}
                    disabled={!item.isActive && (editor === "new" || form.status === "PUBLISHED")}
                  >
                    {item.name}
                    {item.isActive ? "" : " (inactive)"}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Status
              <select
                className={inputClass}
                value={form.status}
                onChange={(event) => updateForm("status", event.target.value as ContentStatus)}
              >
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Published</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </label>
            <label className={`${labelClass} sm:col-span-2`}>
              Description
              <textarea
                className={inputClass}
                maxLength={10000}
                minLength={1}
                required
                rows={4}
                value={form.description}
                onChange={(event) => updateForm("description", event.target.value)}
              />
            </label>
            <label className={labelClass}>
              Area / location name
              <input
                className={inputClass}
                maxLength={160}
                value={form.locationName}
                onChange={(event) => updateForm("locationName", event.target.value)}
              />
            </label>
            <label className={labelClass}>
              Image URLs (one per line)
              <textarea
                className={inputClass}
                rows={2}
                value={form.imageReferences}
                onChange={(event) => updateForm("imageReferences", event.target.value)}
              />
              <span className="text-xs font-normal text-stone-500">
                Up to 12 HTTPS or HTTP URLs; backend validates them.
              </span>
            </label>
            {isAttraction ? (
              <>
                <label className={labelClass}>
                  Verified address (optional)
                  <input
                    className={inputClass}
                    maxLength={300}
                    value={form.address}
                    onChange={(event) => updateForm("address", event.target.value)}
                  />
                </label>
                <label className={labelClass}>
                  Visitor access information
                  <textarea
                    className={inputClass}
                    maxLength={1000}
                    rows={2}
                    value={form.visitorAccessInformation}
                    onChange={(event) => updateForm("visitorAccessInformation", event.target.value)}
                  />
                </label>
                <label className={labelClass}>
                  Entry fee (KES, optional)
                  <input
                    className={inputClass}
                    type="number"
                    min="0"
                    max="1000000000"
                    step="0.01"
                    value={form.entryFee}
                    onChange={(event) => updateForm("entryFee", event.target.value)}
                  />
                </label>
                <label className={labelClass}>
                  Operating hours (JSON object)
                  <textarea
                    className={`${inputClass} font-mono`}
                    rows={3}
                    value={form.operatingHours}
                    onChange={(event) => updateForm("operatingHours", event.target.value)}
                  />
                  <span className="text-xs font-normal text-stone-500">
                    Leave blank when unknown. If provided, use a JSON object with string values.
                  </span>
                </label>
              </>
            ) : (
              <>
                <label className={labelClass}>
                  Search attractions for this link
                  <input
                    className={inputClass}
                    maxLength={120}
                    value={attractionSearch}
                    onChange={(event) => setAttractionSearch(event.target.value)}
                    placeholder="Attraction name"
                  />
                </label>
                <button
                  className={`${secondaryButton} self-end`}
                  type="button"
                  onClick={() => void attractionOptions.load(attractionSearch)}
                >
                  Find attraction
                </button>
                <label className={labelClass}>
                  Linked attraction (optional)
                  <select
                    className={inputClass}
                    value={form.attractionId}
                    onChange={(event) => updateForm("attractionId", event.target.value)}
                  >
                    <option value="">Standalone activity</option>
                    {editor !== "new" &&
                      "attraction" in editor &&
                      editor.attraction &&
                      !attractionOptions.attractions.some(
                        (item) => item.id === editor.attraction?.id,
                      ) && <option value={editor.attraction.id}>{editor.attraction.name}</option>}
                    {attractionOptions.attractions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs font-normal text-stone-500">
                    Only existing attractions can be linked. The ADMIN API checks the relationship.
                  </span>
                </label>
                <label className={labelClass}>
                  Meeting point
                  <input
                    className={inputClass}
                    maxLength={300}
                    value={form.meetingPoint}
                    onChange={(event) => updateForm("meetingPoint", event.target.value)}
                  />
                </label>
                <label className={labelClass}>
                  Price (KES, optional)
                  <input
                    className={inputClass}
                    type="number"
                    min="0"
                    max="1000000000"
                    step="0.01"
                    value={form.price}
                    onChange={(event) => updateForm("price", event.target.value)}
                  />
                </label>
                <label className={labelClass}>
                  Duration in minutes
                  <input
                    className={inputClass}
                    type="number"
                    min="1"
                    max="100000"
                    step="1"
                    value={form.durationMinutes}
                    onChange={(event) => updateForm("durationMinutes", event.target.value)}
                  />
                </label>
              </>
            )}
            <label className={labelClass}>
              Currency
              <input
                className={inputClass}
                maxLength={3}
                pattern="[A-Za-z]{3}"
                required
                value={form.currency}
                onChange={(event) => updateForm("currency", event.target.value.toUpperCase())}
              />
            </label>
            <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
              <button className={primaryButton} disabled={busy} type="submit">
                {busy ? "Saving…" : "Save record"}
              </button>
              <button
                className={secondaryButton}
                type="button"
                onClick={() => {
                  setEditor(null);
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
            {editor !== "new" && (
              <div className="sm:col-span-2">
                <h4 className="text-sm font-bold text-stone-800 dark:text-stone-100">
                  Existing provenance
                </h4>
                <SourcesList sources={(editor as AdminAttraction | AdminActivity).sources} />
              </div>
            )}
            {isAttraction && editor !== "new" && (
              <section className="rounded-lg border border-stone-200 bg-white/70 p-3 dark:border-stone-700 dark:bg-stone-900/70 sm:col-span-2">
                <h4 className="mb-2 text-sm font-bold text-stone-900 dark:text-stone-100">
                  Current map records
                </h4>
                <AttractionLocationSummary attractionId={(editor as AdminAttraction).id} />
              </section>
            )}
          </form>
        )}
        <PanelLoad state={state} retry={() => void load()}>
          {(data) => (
            <div className="mt-5 space-y-3">
              {data.items.length === 0 ? (
                <p className="rounded-xl bg-stone-50 p-5 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                  No {isAttraction ? "attractions" : "activities"} match these filters.
                </p>
              ) : (
                data.items.map((record) => (
                  <article
                    className="rounded-xl border border-stone-200 p-4 dark:border-stone-700"
                    key={record.id}
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-stone-900 dark:text-stone-100">
                            {record.name}
                          </h3>
                          <StatusPill
                            tone={
                              record.status === "PUBLISHED"
                                ? "green"
                                : record.status === "ARCHIVED"
                                  ? "red"
                                  : "stone"
                            }
                          >
                            {record.status}
                          </StatusPill>
                        </div>
                        <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                          {record.slug} · {record.category.name}
                          {record.locationName ? ` · ${record.locationName}` : ""}
                          {!isAttraction && "attraction" in record && record.attraction
                            ? ` · linked to ${record.attraction.name}`
                            : ""}
                        </p>
                        {isAttraction && "entryFee" in record && (
                          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                            {record.entryFee === null
                              ? "Price not listed"
                              : `${record.currency} ${record.entryFee}`}{" "}
                            · {record.sources.length} source records · General map locations and
                            verified entrances are managed separately.
                          </p>
                        )}
                      </div>
                      <button
                        className={secondaryButton}
                        type="button"
                        onClick={() => begin(record)}
                      >
                        Edit
                      </button>
                    </div>
                    {isAttraction && "sources" in record && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-sm font-semibold text-teal-800 dark:text-teal-300">
                          View provenance ({record.sources.length})
                        </summary>
                        <SourcesList sources={record.sources} />
                      </details>
                    )}
                  </article>
                ))
              )}
              <Pagination
                page={data.pagination.page}
                pageSize={data.pagination.pageSize}
                totalItems={data.pagination.totalItems}
                onPage={setPage}
              />
            </div>
          )}
        </PanelLoad>
      </section>
    </div>
  );
}

function AttractionPicker({
  attractions,
  selected,
  onSelect,
  onSearch,
}: {
  attractions: AdminAttraction[];
  selected: string;
  onSelect: (id: string) => void;
  onSearch: (query: string) => void;
}) {
  const [query, setQuery] = useState("");
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
      <label className={labelClass}>
        Find attraction
        <input
          className={inputClass}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search attraction name"
          maxLength={120}
        />
      </label>
      <button
        className={`${secondaryButton} self-end`}
        type="button"
        onClick={() => onSearch(query)}
      >
        Find
      </button>
      <label className={`${labelClass} sm:col-span-2`}>
        Selected attraction
        <select
          className={inputClass}
          value={selected}
          onChange={(event) => onSelect(event.target.value)}
        >
          <option value="">Choose an attraction</option>
          {attractions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.status}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
function useAttractionOptions() {
  const [state, setState] = useState<LoadState<AdminAttraction[]>>({ kind: "loading" });
  const load = useCallback(async (q = "") => {
    setState({ kind: "loading" });
    try {
      const result = await fetchAdminAttractions({
        page: 1,
        pageSize: 50,
        ...(q.trim() ? { q: q.trim() } : {}),
      });
      setState({ kind: "ready", data: result.items });
    } catch (error) {
      setState({ kind: "error", message: messageFor(error) });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { attractions: state.kind === "ready" ? state.data : [], state, load };
}

function EntrancesPanel() {
  const options = useAttractionOptions();
  const [attractionId, setAttractionId] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState<AdminPage<Entrance>>>({ kind: "loading" });
  const [sourceState, setSourceState] = useState<LoadState<EntranceSource[]>>({
    kind: "ready",
    data: [],
  });
  const [selected, setSelected] = useState<Entrance | null>(null);
  const [sourceEdit, setSourceEdit] = useState<EntranceSource | null>(null);
  const [creatingEntrance, setCreatingEntrance] = useState(false);
  const [creatingSource, setCreatingSource] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [entranceForm, setEntranceForm] = useState({
    identifier: "",
    name: "",
    latitude: "",
    longitude: "",
    visitorAccessNotes: "",
    accuracyMeters: "",
  });
  const [sourceForm, setSourceForm] = useState({
    sourceUrl: "",
    publisher: "",
    verifiedAt: new Date().toISOString().slice(0, 10),
    supportedFacts: ["ENTRANCE_IDENTITY", "COORDINATES"] as string[],
  });
  const loadEntrances = useCallback(async () => {
    if (!attractionId) {
      setState({
        kind: "ready",
        data: { items: [], pagination: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } },
      });
      return;
    }
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", data: await fetchAdminEntrances(attractionId, page, 50) });
    } catch (cause) {
      setState({ kind: "error", message: messageFor(cause) });
    }
  }, [attractionId, page]);
  useEffect(() => {
    void loadEntrances();
  }, [loadEntrances]);
  const loadSources = useCallback(async (id: string) => {
    setSourceState({ kind: "loading" });
    try {
      setSourceState({ kind: "ready", data: await fetchEntranceSources(id) });
    } catch (cause) {
      setSourceState({ kind: "error", message: messageFor(cause) });
    }
  }, []);
  function beginEntrance(entrance?: Entrance) {
    setSelected(entrance ?? null);
    setCreatingEntrance(!entrance);
    setEntranceForm({
      identifier: entrance?.identifier ?? "",
      name: entrance?.name ?? "",
      latitude: entrance?.latitude.toString() ?? "",
      longitude: entrance?.longitude.toString() ?? "",
      visitorAccessNotes: entrance?.visitorAccessNotes ?? "",
      accuracyMeters: entrance?.accuracyMeters?.toString() ?? "",
    });
    setError("");
  }
  async function saveEntrance(event: FormEvent) {
    event.preventDefault();
    if (!attractionId) return;
    if (
      selected?.verificationStatus === "VERIFIED" &&
      !window.confirm(
        "Editing this verified entrance will reset it to PENDING and return approved sources to review. Continue?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const payload = {
        identifier: entranceForm.identifier,
        name: entranceForm.name,
        latitude: Number(entranceForm.latitude),
        longitude: Number(entranceForm.longitude),
        visitorAccessNotes: entranceForm.visitorAccessNotes || null,
        accuracyMeters: entranceForm.accuracyMeters ? Number(entranceForm.accuracyMeters) : null,
      };
      if (creatingEntrance) await createEntrance(attractionId, payload);
      else if (selected) await updateEntrance(selected.id, payload);
      setSuccess(
        "Entrance candidate saved. Coordinates are kept separate from general attraction points.",
      );
      setSelected(null);
      setCreatingEntrance(false);
      await loadEntrances();
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  function beginSource(source?: EntranceSource) {
    if (!selected) return;
    setSourceEdit(source ?? null);
    setCreatingSource(!source);
    setSourceForm({
      sourceUrl: source?.sourceUrl ?? "",
      publisher: source?.publisher ?? "",
      verifiedAt: source?.verifiedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
      supportedFacts: source?.supportedFacts ?? ["ENTRANCE_IDENTITY", "COORDINATES"],
    });
    setError("");
  }
  async function saveSource(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    if (
      selected.verificationStatus === "VERIFIED" &&
      !window.confirm("Changing evidence invalidates the entrance's verification. Continue?")
    )
      return;
    setBusy(true);
    setError("");
    try {
      const payload = { ...sourceForm, supportedFacts: sourceForm.supportedFacts };
      if (creatingSource) await createEntranceSource(selected.id, payload);
      else if (sourceEdit) await updateEntranceSource(selected.id, sourceEdit.id, payload);
      setSuccess("Evidence saved as pending review. Review source support before approval.");
      setSourceEdit(null);
      setCreatingSource(false);
      await loadSources(selected.id);
      await loadEntrances();
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  async function runAction(
    action: "verify" | "reject" | "unverify" | "archive",
    entrance: Entrance,
  ) {
    const needsNote = action === "reject";
    if (needsNote && !reviewNote.trim()) {
      setError("Enter a review reason before rejecting this entrance.");
      return;
    }
    if (!window.confirm(`${humanize(action)} entrance “${entrance.name}”?`)) return;
    setBusy(true);
    setError("");
    try {
      await entranceAction(
        entrance.id,
        action,
        needsNote || (action === "unverify" && reviewNote.trim())
          ? { reviewNotes: reviewNote.trim() || undefined }
          : {},
      );
      setSuccess(`Entrance ${action} request completed.`);
      setReviewNote("");
      await loadEntrances();
      if (selected?.id === entrance.id) {
        setSelected((current) =>
          current
            ? {
                ...current,
                verificationStatus:
                  action === "verify"
                    ? "VERIFIED"
                    : action === "archive"
                      ? "ARCHIVED"
                      : action === "reject"
                        ? "REJECTED"
                        : "PENDING",
              }
            : null,
        );
        await loadSources(entrance.id);
      }
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  async function runSourceAction(action: "approve" | "reject" | "archive", source: EntranceSource) {
    if (!selected) return;
    if (action === "reject" && !reviewNote.trim()) {
      setError("Enter a reason before rejecting evidence.");
      return;
    }
    if (!window.confirm(`${humanize(action)} this evidence source?`)) return;
    setBusy(true);
    setError("");
    try {
      await entranceSourceAction(
        selected.id,
        source.id,
        action,
        action === "reject" ? { reviewNotes: reviewNote.trim() } : {},
      );
      setSuccess(`Source ${action} request completed.`);
      setReviewNote("");
      await loadSources(selected.id);
      await loadEntrances();
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  const approvedFacts = new Set(
    sourceState.kind === "ready"
      ? sourceState.data
          .filter((source) => source.status === "APPROVED")
          .flatMap((source) => source.supportedFacts)
      : [],
  );
  const canVerify =
    approvedFacts.has("ENTRANCE_IDENTITY") &&
    approvedFacts.has("COORDINATES") &&
    (!selected?.visitorAccessNotes || approvedFacts.has("VISITOR_ACCESS"));
  return (
    <div className="space-y-5">
      <Feedback error={error} success={success} />
      <section className={panelClass}>
        <div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
            Entrance verification
          </h2>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
            Review entrances for one attraction at a time. Verification requires approved evidence
            for entrance identity and coordinates, plus access evidence when notes are present.
          </p>
        </div>
        <div className="mt-5">
          <AttractionPicker
            attractions={options.attractions}
            selected={attractionId}
            onSelect={(id) => {
              setAttractionId(id);
              setSelected(null);
              setPage(1);
            }}
            onSearch={(q) => void options.load(q)}
          />
        </div>
        {options.state.kind === "error" && (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {options.state.message}
          </p>
        )}
        {attractionId && (
          <div className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-stone-900 dark:text-stone-100">Entrance candidates</h3>
              <button className={primaryButton} type="button" onClick={() => beginEntrance()}>
                Add entrance candidate
              </button>
            </div>
            <PanelLoad state={state} retry={() => void loadEntrances()}>
              {(data) =>
                data.items.length === 0 ? (
                  <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                    No entrance candidates for this attraction.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.items.map((entrance) => (
                      <article
                        className="rounded-xl border border-stone-200 p-4 dark:border-stone-700"
                        key={entrance.id}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="font-bold text-stone-900 dark:text-stone-100">
                                {entrance.name}
                              </h4>
                              <StatusPill
                                tone={
                                  entrance.verificationStatus === "VERIFIED"
                                    ? "green"
                                    : entrance.verificationStatus === "REJECTED" ||
                                        entrance.verificationStatus === "ARCHIVED"
                                      ? "red"
                                      : "stone"
                                }
                              >
                                {entrance.verificationStatus}
                              </StatusPill>
                            </div>
                            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                              {entrance.identifier} · {entrance.latitude.toFixed(6)},{" "}
                              {entrance.longitude.toFixed(6)} · {entrance._count.sources} source(s)
                            </p>
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                              This is a candidate entrance coordinate. Review its evidence before
                              verification.
                            </p>
                          </div>
                          <button
                            className={secondaryButton}
                            type="button"
                            disabled={entrance.verificationStatus === "ARCHIVED"}
                            onClick={() => {
                              beginEntrance(entrance);
                              void loadSources(entrance.id);
                            }}
                          >
                            Review
                          </button>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {entrance.verificationStatus !== "ARCHIVED" && (
                            <button
                              className={dangerButton}
                              disabled={busy}
                              type="button"
                              onClick={() => void runAction("archive", entrance)}
                            >
                              Archive
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                    <Pagination
                      page={data.pagination.page}
                      pageSize={data.pagination.pageSize}
                      totalItems={data.pagination.totalItems}
                      onPage={setPage}
                    />
                  </div>
                )
              }
            </PanelLoad>
          </div>
        )}
        {(creatingEntrance ||
          (selected &&
            !sourceEdit &&
            !creatingSource &&
            selected.verificationStatus !== "ARCHIVED")) && (
          <form
            className="mt-5 grid gap-3 rounded-xl border border-stone-200 p-4 dark:border-stone-700 sm:grid-cols-2"
            onSubmit={(event) => void saveEntrance(event)}
          >
            <h3 className="font-bold text-stone-900 dark:text-stone-100 sm:col-span-2">
              {creatingEntrance ? "New entrance candidate" : `Edit ${selected?.name ?? "entrance"}`}
            </h3>
            <label className={labelClass}>
              Identifier
              <input
                className={inputClass}
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                maxLength={80}
                required
                value={entranceForm.identifier}
                onChange={(event) =>
                  setEntranceForm({ ...entranceForm, identifier: event.target.value })
                }
              />
            </label>
            <label className={labelClass}>
              Display name
              <input
                className={inputClass}
                maxLength={160}
                required
                value={entranceForm.name}
                onChange={(event) => setEntranceForm({ ...entranceForm, name: event.target.value })}
              />
            </label>
            <label className={labelClass}>
              Latitude
              <input
                className={inputClass}
                type="number"
                min="-90"
                max="90"
                step="0.000001"
                required
                value={entranceForm.latitude}
                onChange={(event) =>
                  setEntranceForm({ ...entranceForm, latitude: event.target.value })
                }
              />
            </label>
            <label className={labelClass}>
              Longitude
              <input
                className={inputClass}
                type="number"
                min="-180"
                max="180"
                step="0.000001"
                required
                value={entranceForm.longitude}
                onChange={(event) =>
                  setEntranceForm({ ...entranceForm, longitude: event.target.value })
                }
              />
            </label>
            <label className={labelClass}>
              Coordinate accuracy in metres
              <input
                className={inputClass}
                type="number"
                min="1"
                max="100000"
                step="1"
                value={entranceForm.accuracyMeters}
                onChange={(event) =>
                  setEntranceForm({ ...entranceForm, accuracyMeters: event.target.value })
                }
              />
            </label>
            <label className={labelClass}>
              Visitor access notes
              <textarea
                className={inputClass}
                maxLength={1000}
                rows={2}
                value={entranceForm.visitorAccessNotes}
                onChange={(event) =>
                  setEntranceForm({ ...entranceForm, visitorAccessNotes: event.target.value })
                }
              />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button className={primaryButton} disabled={busy} type="submit">
                Save candidate
              </button>
              <button
                className={secondaryButton}
                type="button"
                onClick={() => {
                  setCreatingEntrance(false);
                  setSelected(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        {selected && !creatingEntrance && (
          <section className="mt-5 rounded-xl border border-teal-200 bg-teal-50/40 p-4 dark:border-teal-900 dark:bg-teal-950/20">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-stone-900 dark:text-stone-100">
                  Source provenance · {selected.name}
                </h3>
                <p className="mt-1 text-xs text-stone-600 dark:text-stone-300">
                  Source facts are administrator-reviewed assertions; do not approve unsupported
                  evidence.
                </p>
              </div>
              <button
                className={primaryButton}
                disabled={selected.verificationStatus === "ARCHIVED"}
                type="button"
                onClick={() => beginSource()}
              >
                Add source
              </button>
            </div>
            <div className="mt-3">
              {(creatingSource || sourceEdit) && (
                <form
                  className="mb-4 grid gap-3 rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-700 dark:bg-stone-900 sm:grid-cols-2"
                  onSubmit={(event) => void saveSource(event)}
                >
                  <h4 className="font-bold text-stone-900 dark:text-stone-100 sm:col-span-2">
                    {creatingSource ? "Add source evidence" : "Edit source evidence"}
                  </h4>
                  <label className={labelClass}>
                    HTTPS source URL
                    <input
                      className={inputClass}
                      type="url"
                      required
                      value={sourceForm.sourceUrl}
                      onChange={(event) =>
                        setSourceForm({ ...sourceForm, sourceUrl: event.target.value })
                      }
                    />
                  </label>
                  <label className={labelClass}>
                    Publisher
                    <input
                      className={inputClass}
                      maxLength={160}
                      required
                      value={sourceForm.publisher}
                      onChange={(event) =>
                        setSourceForm({ ...sourceForm, publisher: event.target.value })
                      }
                    />
                  </label>
                  <label className={labelClass}>
                    Source checked date
                    <input
                      className={inputClass}
                      type="date"
                      required
                      value={sourceForm.verifiedAt}
                      onChange={(event) =>
                        setSourceForm({ ...sourceForm, verifiedAt: event.target.value })
                      }
                    />
                  </label>
                  <fieldset className="sm:col-span-2">
                    <legend className={labelClass}>Facts supported by this source</legend>
                    <div className="mt-2 flex flex-wrap gap-4">
                      {["ENTRANCE_IDENTITY", "COORDINATES", "VISITOR_ACCESS"].map((fact) => (
                        <label
                          className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-200"
                          key={fact}
                        >
                          <input
                            type="checkbox"
                            checked={sourceForm.supportedFacts.includes(fact)}
                            onChange={() =>
                              setSourceForm((current) => ({
                                ...current,
                                supportedFacts: current.supportedFacts.includes(fact)
                                  ? current.supportedFacts.filter((item) => item !== fact)
                                  : [...current.supportedFacts, fact],
                              }))
                            }
                          />
                          {humanize(fact)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="flex gap-2 sm:col-span-2">
                    <button
                      className={primaryButton}
                      type="submit"
                      disabled={busy || sourceForm.supportedFacts.length === 0}
                    >
                      {busy ? "Saving…" : "Save evidence"}
                    </button>
                    <button
                      className={secondaryButton}
                      type="button"
                      onClick={() => {
                        setSourceEdit(null);
                        setCreatingSource(false);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              {sourceState.kind === "ready" && sourceState.data.length > 0 && (
                <label className={`${labelClass} mb-3 block`}>
                  Reviewer note (required when rejecting evidence or an entrance)
                  <input
                    className={inputClass}
                    maxLength={1000}
                    value={reviewNote}
                    onChange={(event) => setReviewNote(event.target.value)}
                  />
                </label>
              )}
              {sourceState.kind === "loading" ? (
                <p role="status" className="text-sm">
                  Loading sources…
                </p>
              ) : sourceState.kind === "error" ? (
                <div role="alert">
                  <p className="text-sm text-red-700">{sourceState.message}</p>
                  <button
                    className={secondaryButton}
                    type="button"
                    onClick={() => void loadSources(selected.id)}
                  >
                    Retry sources
                  </button>
                </div>
              ) : sourceState.data.length === 0 ? (
                <p className="text-sm text-stone-600 dark:text-stone-300">
                  No evidence sources yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {sourceState.data.map((source) => (
                    <article
                      className="rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-700 dark:bg-stone-900"
                      key={source.id}
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <a
                          href={source.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="break-all text-sm font-semibold text-teal-800 underline dark:text-teal-300"
                        >
                          {source.publisher}
                        </a>
                        <StatusPill
                          tone={
                            source.status === "APPROVED"
                              ? "green"
                              : source.status === "REJECTED" || source.status === "ARCHIVED"
                                ? "red"
                                : "stone"
                          }
                        >
                          {source.status}
                        </StatusPill>
                      </div>
                      <p className="mt-1 break-all text-xs text-stone-600 dark:text-stone-300">
                        {source.sourceUrl}
                      </p>
                      <p className="text-xs text-stone-600 dark:text-stone-300">
                        Source checked {source.verifiedAt.slice(0, 10)} · supports{" "}
                        {source.supportedFacts.map(humanize).join(", ")}
                      </p>
                      {source.reviewNotes && (
                        <p className="mt-2 text-xs text-stone-600 dark:text-stone-300">
                          Reviewer note: {source.reviewNotes}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          className={secondaryButton}
                          type="button"
                          disabled={
                            source.status === "ARCHIVED" ||
                            selected.verificationStatus === "ARCHIVED"
                          }
                          onClick={() => beginSource(source)}
                        >
                          Edit evidence
                        </button>
                        {source.status === "PENDING" && (
                          <>
                            <button
                              className={primaryButton}
                              disabled={busy}
                              type="button"
                              onClick={() => void runSourceAction("approve", source)}
                            >
                              Approve source
                            </button>
                            <button
                              className={dangerButton}
                              disabled={busy}
                              type="button"
                              onClick={() => void runSourceAction("reject", source)}
                            >
                              Reject source
                            </button>
                          </>
                        )}
                        {source.status !== "ARCHIVED" && (
                          <button
                            className={dangerButton}
                            disabled={busy || selected.verificationStatus === "ARCHIVED"}
                            type="button"
                            onClick={() => void runSourceAction("archive", source)}
                          >
                            Archive source
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
            {selected.verificationStatus === "PENDING" && (
              <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                <label className={labelClass}>
                  Review note (required for rejection)
                  <input
                    className={inputClass}
                    maxLength={1000}
                    value={reviewNote}
                    onChange={(event) => setReviewNote(event.target.value)}
                  />
                </label>
                <button
                  className={dangerButton}
                  disabled={busy}
                  type="button"
                  onClick={() => void runAction("reject", selected)}
                >
                  Reject entrance
                </button>
                <button
                  className={primaryButton}
                  disabled={busy || !canVerify}
                  type="button"
                  onClick={() => void runAction("verify", selected)}
                >
                  Verify entrance
                </button>
              </div>
            )}
            {selected.verificationStatus === "PENDING" && !canVerify && (
              <p className="mt-2 text-sm text-amber-800 dark:text-amber-200" role="status">
                Verification is unavailable until approved sources support entrance identity and
                coordinates
                {selected.visitorAccessNotes ? ", and visitor access notes" : ""}.
              </p>
            )}
            {selected.verificationStatus === "VERIFIED" && (
              <div className="mt-3">
                <label className={labelClass}>
                  Optional note for unverification
                  <input
                    className={inputClass}
                    maxLength={1000}
                    value={reviewNote}
                    onChange={(event) => setReviewNote(event.target.value)}
                  />
                </label>
                <button
                  className={`${secondaryButton} mt-2`}
                  disabled={busy}
                  type="button"
                  onClick={() => void runAction("unverify", selected)}
                >
                  Unverify entrance
                </button>
              </div>
            )}
          </section>
        )}
      </section>
    </div>
  );
}

function GeneralLocationsPanel() {
  const options = useAttractionOptions();
  const [attractionId, setAttractionId] = useState("");
  const [state, setState] = useState<LoadState<GeneralLocation | null>>({
    kind: "ready",
    data: null,
  });
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({
    latitude: "",
    longitude: "",
    accuracyMeters: "",
    sourceUrl: "",
    publisher: "",
    sourceCheckedAt: new Date().toISOString().slice(0, 10),
    supportedFacts: ["GENERAL_LOCATION", "COORDINATES"] as string[],
  });
  const load = useCallback(async () => {
    if (!attractionId) {
      setState({ kind: "ready", data: null });
      return;
    }
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", data: await fetchGeneralLocation(attractionId) });
    } catch (cause) {
      setState({ kind: "error", message: messageFor(cause) });
    }
  }, [attractionId]);
  useEffect(() => {
    void load();
  }, [load]);
  function edit(location: GeneralLocation | null) {
    setFormOpen(true);
    setError("");
    setForm({
      latitude: location?.latitude.toString() ?? "",
      longitude: location?.longitude.toString() ?? "",
      accuracyMeters: location?.accuracyMeters?.toString() ?? "",
      sourceUrl: location?.sourceUrl ?? "",
      publisher: location?.publisher ?? "",
      sourceCheckedAt:
        location?.sourceCheckedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
      supportedFacts: location?.supportedFacts ?? ["GENERAL_LOCATION", "COORDINATES"],
    });
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!attractionId) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const payload = {
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        accuracyMeters: form.accuracyMeters ? Number(form.accuracyMeters) : null,
        sourceUrl: form.sourceUrl,
        publisher: form.publisher,
        sourceCheckedAt: form.sourceCheckedAt,
        supportedFacts: form.supportedFacts,
      };
      if (state.kind === "ready" && state.data) await updateGeneralLocation(state.data.id, payload);
      else await createGeneralLocation(attractionId, payload);
      await load();
      setSuccess(
        "General attraction point saved with its provenance. It remains distinct from verified entrances.",
      );
      setFormOpen(false);
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  async function toggle(location: GeneralLocation) {
    const active = !location.isActive;
    if (!window.confirm(`${active ? "Activate" : "Deactivate"} this general attraction point?`))
      return;
    setBusy(true);
    setError("");
    try {
      await setGeneralLocationActive(location.id, active);
      await load();
      setSuccess(`General location ${active ? "activated" : "deactivated"}.`);
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  function factToggle(fact: string) {
    setForm((current) => ({
      ...current,
      supportedFacts: current.supportedFacts.includes(fact)
        ? current.supportedFacts.filter((item) => item !== fact)
        : [...current.supportedFacts, fact],
    }));
  }
  return (
    <div className="space-y-5">
      <Feedback error={error} success={success} />
      <section className={panelClass}>
        <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
          General map locations
        </h2>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
          Manage an attraction-level point separately from specific verified visitor entrances.
          General points are never promoted to entrance evidence.
        </p>
        <div className="mt-5">
          <AttractionPicker
            attractions={options.attractions}
            selected={attractionId}
            onSelect={(id) => {
              setAttractionId(id);
              setFormOpen(false);
            }}
            onSearch={(q) => void options.load(q)}
          />
        </div>
        {options.state.kind === "error" && (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {options.state.message}
          </p>
        )}
        {attractionId && (
          <PanelLoad state={state} retry={() => void load()}>
            {(location) =>
              location ? (
                <article className="mt-5 rounded-xl border border-stone-200 p-4 dark:border-stone-700">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-stone-900 dark:text-stone-100">
                          GENERAL_ATTRACTION_POINT
                        </h3>
                        <StatusPill tone={location.isActive ? "green" : "stone"}>
                          {location.isActive ? "ACTIVE" : "INACTIVE"}
                        </StatusPill>
                      </div>
                      <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                        {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
                        {location.accuracyMeters ? ` · accuracy ${location.accuracyMeters} m` : ""}
                      </p>
                      <a
                        className="mt-1 block break-all text-sm text-teal-800 underline dark:text-teal-300"
                        href={location.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {location.publisher} · checked {location.sourceCheckedAt.slice(0, 10)}
                      </a>
                      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                        Supported facts: {location.supportedFacts.map(humanize).join(", ")}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        className={secondaryButton}
                        type="button"
                        onClick={() => edit(location)}
                      >
                        Correct location
                      </button>
                      <button
                        className={location.isActive ? dangerButton : primaryButton}
                        type="button"
                        disabled={busy}
                        onClick={() => void toggle(location)}
                      >
                        {location.isActive ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </div>
                </article>
              ) : (
                <div className="mt-5 rounded-xl bg-stone-50 p-5 dark:bg-stone-800">
                  <p className="text-sm text-stone-700 dark:text-stone-200">
                    No general attraction point is recorded for this attraction.
                  </p>
                  <button
                    className={`${primaryButton} mt-3`}
                    type="button"
                    onClick={() => edit(null)}
                  >
                    Add general point
                  </button>
                </div>
              )
            }
          </PanelLoad>
        )}
        {formOpen && attractionId && (
          <form
            className="mt-5 grid gap-3 rounded-xl border border-teal-200 p-4 dark:border-teal-900 sm:grid-cols-2"
            onSubmit={(event) => void save(event)}
          >
            <h3 className="font-bold text-stone-900 dark:text-stone-100 sm:col-span-2">
              {state.kind === "ready" && state.data
                ? "Correct general point"
                : "Create general point"}
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-300 sm:col-span-2">
              Enter coordinates only when supported by the cited source. Creating or editing this
              point does not create a verified entrance.
            </p>
            <label className={labelClass}>
              Latitude
              <input
                className={inputClass}
                type="number"
                min="-90"
                max="90"
                step="0.000001"
                required
                value={form.latitude}
                onChange={(event) => setForm({ ...form, latitude: event.target.value })}
              />
            </label>
            <label className={labelClass}>
              Longitude
              <input
                className={inputClass}
                type="number"
                min="-180"
                max="180"
                step="0.000001"
                required
                value={form.longitude}
                onChange={(event) => setForm({ ...form, longitude: event.target.value })}
              />
            </label>
            <label className={labelClass}>
              Accuracy in metres (optional)
              <input
                className={inputClass}
                type="number"
                min="1"
                max="100000"
                step="1"
                value={form.accuracyMeters}
                onChange={(event) => setForm({ ...form, accuracyMeters: event.target.value })}
              />
            </label>
            <label className={labelClass}>
              Source URL
              <input
                className={inputClass}
                type="url"
                required
                value={form.sourceUrl}
                onChange={(event) => setForm({ ...form, sourceUrl: event.target.value })}
              />
            </label>
            <label className={labelClass}>
              Publisher
              <input
                className={inputClass}
                maxLength={160}
                required
                value={form.publisher}
                onChange={(event) => setForm({ ...form, publisher: event.target.value })}
              />
            </label>
            <label className={labelClass}>
              Source checked date
              <input
                className={inputClass}
                type="date"
                required
                value={form.sourceCheckedAt}
                onChange={(event) => setForm({ ...form, sourceCheckedAt: event.target.value })}
              />
            </label>
            <fieldset className="sm:col-span-2">
              <legend className={labelClass}>
                Supported source facts (general location and coordinates required)
              </legend>
              <div className="mt-2 flex flex-wrap gap-4">
                {["ATTRACTION_IDENTITY", "GENERAL_LOCATION", "COORDINATES"].map((fact) => (
                  <label
                    className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-200"
                    key={fact}
                  >
                    <input
                      type="checkbox"
                      checked={form.supportedFacts.includes(fact)}
                      onChange={() => factToggle(fact)}
                    />
                    {humanize(fact)}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex gap-2 sm:col-span-2">
              <button
                className={primaryButton}
                disabled={
                  busy ||
                  !form.supportedFacts.includes("GENERAL_LOCATION") ||
                  !form.supportedFacts.includes("COORDINATES")
                }
                type="submit"
              >
                {busy ? "Saving…" : "Save general point"}
              </button>
              <button className={secondaryButton} type="button" onClick={() => setFormOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

export default function AdminTourismPage({ onNavigate }: Props) {
  const [tab, setTab] = useState<Tab>("categories");
  const { state, load, categories } = useCategories();
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "categories", label: "Categories" },
    { id: "attractions", label: "Attractions" },
    { id: "activities", label: "Activities" },
    { id: "entrances", label: "Entrance Verification" },
    { id: "locations", label: "General Map Locations" },
  ];
  const categoryError = state.kind === "error";
  return (
    <AdminFrame
      title="Tourism management"
      description="Manage catalog content, publication states and location evidence through the existing validated administrator APIs."
      onNavigate={onNavigate}
    >
      <div className="space-y-5">
        <nav
          aria-label="Tourism management sections"
          className="grid grid-cols-2 gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-sm dark:border-stone-700 dark:bg-stone-900 sm:grid-cols-3 lg:grid-cols-5"
        >
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={`min-h-12 rounded-xl px-3 py-2 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${tab === id ? "bg-teal-800 text-white" : "text-stone-800 hover:bg-teal-50 dark:text-stone-100 dark:hover:bg-stone-800"}`}
            >
              {label}
            </button>
          ))}
        </nav>
        {categoryError && (
          <div className={panelClass} role="alert">
            <p className="text-sm text-red-800 dark:text-red-200">{state.message}</p>
            <button className={`${secondaryButton} mt-3`} type="button" onClick={() => void load()}>
              Retry categories
            </button>
          </div>
        )}
        {state.kind === "loading" ? (
          <div className={panelClass} role="status" aria-busy="true">
            Loading categories…
          </div>
        ) : tab === "categories" ? (
          <CategoriesPanel categories={categories} reload={load} />
        ) : tab === "attractions" ? (
          <ContentPanel kind="attractions" categories={categories} reloadCategories={load} />
        ) : tab === "activities" ? (
          <ContentPanel kind="activities" categories={categories} reloadCategories={load} />
        ) : tab === "entrances" ? (
          <EntrancesPanel />
        ) : (
          <GeneralLocationsPanel />
        )}
      </div>
    </AdminFrame>
  );
}
