import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  deleteGuideVerificationDocument,
  downloadGuideVerificationDocument,
  fetchGuideProfilePhotos,
  fetchGuideApplication,
  fetchGuideVerificationDocuments,
  replaceGuideVerificationDocument,
  saveGuideApplication,
  splitApplicationList,
  submitGuideApplication,
  uploadGuideProfilePhoto,
  uploadGuideVerificationDocument,
  type GuideApplication,
  type GuideApplicationFields,
  type GuideProfilePhoto,
  type GuideVerificationDocument,
  type GuideVerificationStatus,
} from "../api/guide.ts";
import {
  fetchGuideBusinessContact,
  updateGuideBusinessContact,
  type GuideBusinessContact,
} from "../api/tourist-guide-requests.ts";
import {
  canSubmitGuideApplication,
  createProfilePhotoPreviewManager,
  getGuideSubmissionBlockers,
  type LocalProfilePhotoPreview,
  validateProfilePhotoFile,
} from "./guide-application-ux.ts";

const emptyFields: GuideApplicationFields = {
  displayName: "",
  bio: "",
  languages: [],
  guidingSpecializations: [],
  serviceAreas: [],
  experienceSummary: "",
};

const statusStyles: Record<GuideVerificationStatus, string> = {
  DRAFT: "bg-stone-100 text-stone-800",
  PENDING: "bg-amber-100 text-amber-900",
  VERIFIED: "bg-teal-100 text-teal-900",
  REJECTED: "bg-rose-100 text-rose-900",
  SUSPENDED: "bg-red-100 text-red-900",
};

export function GuideBusinessContactEditor() {
  const [contact, setContact] = useState<GuideBusinessContact | null>(null);
  const [businessPhone, setBusinessPhone] = useState("");
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [sharingEnabled, setSharingEnabled] = useState(false);
  const [visibility, setVisibility] = useState<GuideBusinessContact["visibility"]>("PRIVATE");
  const [loading, setLoading] = useState(true);
  const [contactReady, setContactReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    fetchGuideBusinessContact()
      .then((saved) => {
        if (!active) return;
        setContact(saved);
        setBusinessPhone(saved.businessPhone ?? "");
        setWhatsappPhone(saved.whatsappPhone ?? "");
        setSharingEnabled(saved.sharingEnabled);
        setVisibility(saved.visibility);
        setContactReady(true);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error ? cause.message : "Unable to load business contact settings.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [retry]);

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const hasNumber = Boolean(businessPhone.trim() || whatsappPhone.trim());
    if (sharingEnabled && !hasNumber) {
      setError("Add a business phone or WhatsApp number before enabling sharing.");
      return;
    }
    const validInternational = (value: string) =>
      !value.trim() || /^\+[1-9]\d{7,14}$/.test(value.replace(/[\s().-]/g, ""));
    if (!validInternational(businessPhone) || !validInternational(whatsappPhone)) {
      setError(
        "Use an international phone number with its country code, for example +254712345678.",
      );
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await updateGuideBusinessContact({
        businessPhone: businessPhone.trim() || null,
        whatsappPhone: whatsappPhone.trim() || null,
        sharingEnabled,
        visibility,
      });
      setContact(saved);
      setBusinessPhone(saved.businessPhone ?? "");
      setWhatsappPhone(saved.whatsappPhone ?? "");
      setSharingEnabled(saved.sharingEnabled);
      setVisibility(saved.visibility);
      setNotice("Business contact settings saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to save business contact settings.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="mt-10 border-t border-stone-200 pt-8"
      aria-labelledby="business-contact-heading"
    >
      <h2 id="business-contact-heading" className="text-xl font-bold text-stone-900">
        Business contact preferences
      </h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600">
        These are optional business contact details. NaiTour does not copy your private account
        phone number here. Sharing is off unless you enable it.
      </p>
      {loading && (
        <p className="mt-4 text-sm text-stone-600" role="status">
          Loading contact preferences…
        </p>
      )}
      {error && (
        <div className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-900" role="alert">
          <p>{error}</p>
          {!contactReady && (
            <button
              className="mt-2 font-semibold underline"
              onClick={() => {
                setLoading(true);
                setError("");
                setRetry((value) => value + 1);
              }}
              type="button"
            >
              Retry loading contact preferences
            </button>
          )}
        </div>
      )}
      {notice && (
        <p className="mt-4 rounded-xl bg-teal-50 p-3 text-sm text-teal-900" role="status">
          {notice}
        </p>
      )}
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => void saveContact(event)}
      >
        <label className="block text-sm font-medium text-stone-800">
          Business phone <span className="font-normal text-stone-500">(optional)</span>
          <input
            autoComplete="tel"
            className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3"
            inputMode="tel"
            maxLength={40}
            placeholder="+254712345678"
            value={businessPhone}
            onChange={(event) => setBusinessPhone(event.target.value)}
          />
        </label>
        <label className="block text-sm font-medium text-stone-800">
          WhatsApp number <span className="font-normal text-stone-500">(optional)</span>
          <input
            autoComplete="tel"
            className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3"
            inputMode="tel"
            maxLength={40}
            placeholder="+254712345678"
            value={whatsappPhone}
            onChange={(event) => setWhatsappPhone(event.target.value)}
          />
        </label>
        <label className="block text-sm font-medium text-stone-800">
          Visibility
          <select
            className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-4 py-3"
            value={visibility}
            onChange={(event) =>
              setVisibility(event.target.value as GuideBusinessContact["visibility"])
            }
          >
            <option value="PRIVATE">Private</option>
            <option value="AFTER_ACCEPTANCE">After an accepted request</option>
            <option value="PUBLIC">Public on my verified guide profile</option>
          </select>
        </label>
        <div className="flex items-end">
          <label className="flex items-start gap-3 rounded-xl bg-stone-50 p-4 text-sm leading-5 text-stone-700">
            <input
              className="mt-1 h-4 w-4 accent-teal-800"
              type="checkbox"
              checked={sharingEnabled}
              onChange={(event) => setSharingEnabled(event.target.checked)}
            />
            <span>
              <span className="font-semibold text-stone-900">Enable contact sharing</span>
              <br />
              Off by default. Your selected details may be visible to people as described above.
            </span>
          </label>
        </div>
        <p className="sm:col-span-2 text-xs leading-5 text-stone-500">
          Private hides your contact from tourists. After acceptance shares it only with the tourist
          on an accepted request. Public makes it visible to anyone viewing your public verified
          profile. Contact can be copied once shown; changing this setting cannot retract copies
          already made.
        </p>
        {contact && (
          <p className="sm:col-span-2 text-xs text-stone-500">
            Last saved:{" "}
            {contact.updatedAt ? new Date(contact.updatedAt).toLocaleString() : "not saved yet"}
          </p>
        )}
        <button
          className="w-fit rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-60"
          disabled={loading || saving || !contactReady}
          type="submit"
        >
          {saving ? "Saving contact…" : "Save contact preferences"}
        </button>
      </form>
    </section>
  );
}

function applicationFields(application: GuideApplication): GuideApplicationFields {
  return {
    displayName: application.displayName,
    bio: application.bio ?? "",
    languages: application.languages,
    guidingSpecializations: application.guidingSpecializations,
    serviceAreas: application.serviceAreas,
    experienceSummary: application.experienceSummary ?? "",
  };
}

function applicationListInputs(fields: GuideApplicationFields) {
  return {
    languages: fields.languages.join(", "),
    guidingSpecializations: fields.guidingSpecializations.join(", "),
    serviceAreas: fields.serviceAreas.join(", "),
  };
}

export default function GuideApplicationPage({
  isAuthenticated,
  onNavigate,
}: {
  isAuthenticated: boolean;
  onNavigate: (path: string) => void;
}) {
  const [application, setApplication] = useState<GuideApplication | null>(null);
  const [fields, setFields] = useState<GuideApplicationFields>(emptyFields);
  const [listInputs, setListInputs] = useState(applicationListInputs(emptyFields));
  const [loading, setLoading] = useState(isAuthenticated);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [photos, setPhotos] = useState<GuideProfilePhoto[]>([]);
  const [publicPhotoUrl, setPublicPhotoUrl] = useState<string | null>(null);
  const [documents, setDocuments] = useState<GuideVerificationDocument[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaReady, setMediaReady] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [mediaNotice, setMediaNotice] = useState("");
  const [newDocumentType, setNewDocumentType] =
    useState<GuideVerificationDocument["documentType"]>("IDENTITY");
  const [selectedPhoto, setSelectedPhoto] = useState<LocalProfilePhotoPreview | null>(null);
  const photoPreviewManager = useRef<ReturnType<typeof createProfilePhotoPreviewManager> | null>(
    null,
  );
  if (!photoPreviewManager.current) {
    photoPreviewManager.current = createProfilePhotoPreviewManager();
  }

  useEffect(() => () => photoPreviewManager.current?.dispose(), []);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    setLoading(true);
    fetchGuideApplication()
      .then((result) => {
        if (!active) return;
        setApplication(result);
        const loadedFields = applicationFields(result);
        setFields(loadedFields);
        setListInputs(applicationListInputs(loadedFields));
      })
      .catch((caught: unknown) => {
        if (active)
          setError(caught instanceof Error ? caught.message : "Unable to load your application.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    setMediaLoading(true);
    Promise.all([fetchGuideProfilePhotos(), fetchGuideVerificationDocuments()])
      .then(([photoResult, documentResult]) => {
        if (!active) return;
        setPhotos(photoResult.photos);
        setPublicPhotoUrl(photoResult.publicPhotoUrl);
        setDocuments(documentResult.documents);
        setMediaReady(true);
      })
      .catch((caught: unknown) => {
        if (active) {
          setMediaError(
            caught instanceof Error ? caught.message : "Unable to load your private uploads.",
          );
        }
      })
      .finally(() => {
        if (active) setMediaLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (!isAuthenticated) {
    return (
      <main
        className="mx-auto max-w-3xl px-5 py-12 sm:px-8"
        aria-labelledby="guide-application-title"
      >
        <section className="rounded-3xl bg-white p-7 shadow-sm sm:p-10">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-800">
            Guide profile
          </p>
          <h1 id="guide-application-title" className="mt-3 text-3xl font-bold">
            Sign in as a guide
          </h1>
          <p className="mt-3 leading-7 text-stone-600">
            Your guide application is private. Sign in to view or update it.
          </p>
          <button
            className="mt-6 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
            onClick={() => onNavigate("/login")}
            type="button"
          >
            Sign in
          </button>
        </section>
      </main>
    );
  }

  const status = application?.verificationStatus ?? "DRAFT";
  const editable = status === "DRAFT" || status === "REJECTED" || status === "VERIFIED";
  const submissionBlockers = getGuideSubmissionBlockers(fields, documents);
  const submissionReady = canSubmitGuideApplication(
    status,
    submissionBlockers,
    mediaReady && !mediaLoading,
    saving || mediaBusy,
  );
  const latestRejection = application?.history.find(
    (event) => event.eventType === "APPLICATION_REJECTED",
  );

  function updateField<K extends keyof GuideApplicationFields>(
    key: K,
    value: GuideApplicationFields[K],
  ) {
    setFields((current) => ({ ...current, [key]: value }));
    setError("");
    setNotice("");
  }

  function updateListInput(
    key: keyof typeof listInputs,
    field: "languages" | "guidingSpecializations" | "serviceAreas",
    value: string,
  ) {
    setListInputs((current) => ({ ...current, [key]: value }));
    updateField(field, splitApplicationList(value));
  }

  async function save(submit = false) {
    if (!isAuthenticated) return;
    if (submit && !submissionReady) return;
    const verifiedProfileChanged =
      status === "VERIFIED" &&
      JSON.stringify(fields) !==
        JSON.stringify(application ? applicationFields(application) : emptyFields);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await saveGuideApplication(fields);
      setApplication(updated);
      const savedFields = applicationFields(updated);
      setFields(savedFields);
      setListInputs(applicationListInputs(savedFields));
      if (submit) {
        const submitted = await submitGuideApplication();
        setApplication(submitted);
        const submittedFields = applicationFields(submitted);
        setFields(submittedFields);
        setListInputs(applicationListInputs(submittedFields));
        setNotice("Your application has been submitted for administrator review.");
      } else {
        setNotice(
          verifiedProfileChanged
            ? "Saved. Your profile is now a draft and needs review again before the verified badge returns."
            : "Your guide application has been saved.",
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We could not save your application.");
    } finally {
      setSaving(false);
    }
  }

  async function refreshPrivateMedia() {
    setMediaReady(false);
    const [photoResult, documentResult] = await Promise.all([
      fetchGuideProfilePhotos(),
      fetchGuideVerificationDocuments(),
    ]);
    setPhotos(photoResult.photos);
    setPublicPhotoUrl(photoResult.publicPhotoUrl);
    setDocuments(documentResult.documents);
    setMediaReady(true);
  }

  async function retryPrivateMedia() {
    setMediaLoading(true);
    setMediaError("");
    try {
      await refreshPrivateMedia();
    } catch (caught) {
      setMediaReady(false);
      setMediaError(
        caught instanceof Error ? caught.message : "Unable to reload your private uploads.",
      );
    } finally {
      setMediaLoading(false);
    }
  }

  async function refreshApplicationAfterEvidenceChange() {
    const updated = await fetchGuideApplication();
    setApplication(updated);
  }

  function selectPhoto(file: File) {
    const validationMessage = validateProfilePhotoFile(file);
    if (validationMessage) {
      setMediaError(validationMessage);
      return;
    }
    try {
      const preview = photoPreviewManager.current?.select(file);
      if (!preview) return;
      setSelectedPhoto(preview);
      setMediaError("");
      setMediaNotice("");
    } catch {
      setSelectedPhoto(null);
      setMediaError("This browser could not preview the selected photograph.");
    }
  }

  function cancelSelectedPhoto() {
    photoPreviewManager.current?.clear();
    setSelectedPhoto(null);
  }

  async function uploadPhoto() {
    const file = selectedPhoto?.file;
    if (!file || validateProfilePhotoFile(file)) return;
    setMediaBusy(true);
    setMediaError("");
    setMediaNotice("");
    try {
      await uploadGuideProfilePhoto(file);
      await refreshPrivateMedia();
      cancelSelectedPhoto();
      setMediaNotice("Photograph uploaded. It remains private until an administrator approves it.");
    } catch (caught) {
      setMediaError(caught instanceof Error ? caught.message : "Unable to upload the photograph.");
    } finally {
      setMediaBusy(false);
    }
  }

  async function uploadDocument(file: File, replaceId?: string) {
    if (file.size > 10 * 1024 * 1024) {
      setMediaError("Verification documents must be no larger than 10 MB.");
      return;
    }
    if (
      status === "VERIFIED" &&
      !window.confirm(
        "Changing verification evidence returns your guide application to draft and requires administrator review again. Continue?",
      )
    ) {
      return;
    }
    setMediaBusy(true);
    setMediaError("");
    setMediaNotice("");
    try {
      if (replaceId) await replaceGuideVerificationDocument(replaceId, file);
      else await uploadGuideVerificationDocument(newDocumentType, file);
      await Promise.all([refreshPrivateMedia(), refreshApplicationAfterEvidenceChange()]);
      setMediaNotice("Document uploaded securely and is waiting for administrator review.");
    } catch (caught) {
      setMediaError(caught instanceof Error ? caught.message : "Unable to upload the document.");
    } finally {
      setMediaBusy(false);
    }
  }

  async function removeDocument(document: GuideVerificationDocument) {
    if (
      !window.confirm(
        status === "VERIFIED"
          ? "Deleting this evidence returns your guide application to draft and requires administrator review again. Delete it?"
          : "Delete this verification document? The private file will be removed.",
      )
    ) {
      return;
    }
    setMediaBusy(true);
    setMediaError("");
    setMediaNotice("");
    try {
      await deleteGuideVerificationDocument(document.id);
      await Promise.all([refreshPrivateMedia(), refreshApplicationAfterEvidenceChange()]);
      setMediaNotice("The private verification document was deleted.");
    } catch (caught) {
      setMediaError(caught instanceof Error ? caught.message : "Unable to delete the document.");
    } finally {
      setMediaBusy(false);
    }
  }

  async function downloadDocument(document: GuideVerificationDocument) {
    setMediaBusy(true);
    setMediaError("");
    try {
      const blob = await downloadGuideVerificationDocument(document.id);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = objectUrl;
      anchor.download =
        document.documentType === "IDENTITY"
          ? "identity-document"
          : document.documentType === "PROFESSIONAL_LICENSE"
            ? "professional-license"
            : "qualification-certificate";
      anchor.rel = "noopener";
      anchor.style.display = "none";
      window.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (caught) {
      setMediaError(caught instanceof Error ? caught.message : "Unable to retrieve the document.");
    } finally {
      setMediaBusy(false);
    }
  }

  return (
    <main
      className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14"
      aria-labelledby="guide-application-title"
    >
      <section className="rounded-3xl bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-800">
              Guide profile
            </p>
            <h1 id="guide-application-title" className="mt-3 text-3xl font-bold">
              Your guide application
            </h1>
            <p className="mt-3 max-w-2xl leading-7 text-stone-600">
              {status === "VERIFIED"
                ? "Your verified guide profile is public. Update your background and the areas where you guide here."
                : "Share your background and the areas where you guide. Your application stays private while it is reviewed."}
            </p>
            <button
              className="mt-4 rounded-xl border border-teal-800 px-4 py-2.5 text-sm font-semibold text-teal-900 transition hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              onClick={() => onNavigate("/guide/contact")}
              type="button"
            >
              Manage business contact
            </button>
          </div>
          {application && (
            <span
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${statusStyles[status]}`}
              aria-label={`Verification status: ${status.toLowerCase()}`}
            >
              {status === "VERIFIED"
                ? "Verified"
                : status.charAt(0) + status.slice(1).toLowerCase()}
            </span>
          )}
        </div>

        {loading && (
          <p className="mt-8 rounded-xl bg-stone-50 p-4 text-sm text-stone-600" role="status">
            Loading your guide application…
          </p>
        )}
        {error && (
          <p className="mt-6 rounded-xl bg-rose-50 p-4 text-sm text-rose-900" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p
            className="mt-6 rounded-xl bg-teal-50 p-4 text-sm text-teal-900"
            role="status"
            aria-live="polite"
          >
            {notice}
          </p>
        )}

        {!loading && application && (
          <>
            {status === "PENDING" && (
              <p
                className="mt-6 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950"
                role="status"
              >
                Your application is under review. These details are locked until a decision is made.
              </p>
            )}
            {status === "REJECTED" && (
              <p
                className="mt-6 rounded-xl bg-rose-50 p-4 text-sm leading-6 text-rose-950"
                role="status"
              >
                Your application needs updates before it can be reviewed again.{" "}
                {latestRejection?.feedback ??
                  "Review the requested changes and resubmit when ready."}
              </p>
            )}
            {status === "SUSPENDED" && (
              <p
                className="mt-6 rounded-xl bg-red-50 p-4 text-sm leading-6 text-red-950"
                role="status"
              >
                Your verification is suspended. Contact NaiTour support for next steps; profile
                details are locked while the status is suspended.
              </p>
            )}
            {status === "VERIFIED" && (
              <p
                className="mt-6 rounded-xl bg-teal-50 p-4 text-sm leading-6 text-teal-950"
                role="status"
              >
                Your profile is verified. Saving changes to public profile details returns it to
                draft until an administrator reviews it again.
              </p>
            )}

            <section
              className="mt-8 border-t border-stone-200 pt-8"
              data-guide-section="profile"
              aria-labelledby="guide-profile-information-title"
            >
              <h2 id="guide-profile-information-title" className="text-xl font-bold text-stone-900">
                Personal and professional profile
              </h2>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                Fields marked required must be complete before you can submit for verification.
              </p>
              <form
                className="mt-8 space-y-6"
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <label className="block text-sm font-medium text-stone-800">
                  Public display name <span className="text-rose-700">(required)</span>
                  <input
                    className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    maxLength={80}
                    onChange={(event) => updateField("displayName", event.target.value)}
                    required
                    value={fields.displayName}
                    disabled={!editable}
                  />
                </label>
                <label className="block text-sm font-medium text-stone-800">
                  Biography <span className="text-rose-700">(required)</span>
                  <textarea
                    className="mt-2 min-h-32 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    maxLength={1000}
                    minLength={30}
                    onChange={(event) => updateField("bio", event.target.value)}
                    required
                    value={fields.bio ?? ""}
                    disabled={!editable}
                  />
                  <span className="mt-1 block text-xs font-normal text-stone-500">
                    Use at least 30 characters to submit.
                  </span>
                </label>
                <label className="block text-sm font-medium text-stone-800">
                  Languages spoken <span className="text-rose-700">(required)</span>
                  <input
                    className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    required
                    onChange={(event) =>
                      updateListInput("languages", "languages", event.target.value)
                    }
                    placeholder="English, Kiswahili"
                    value={listInputs.languages}
                    disabled={!editable}
                  />
                </label>
                <label className="block text-sm font-medium text-stone-800">
                  Guiding specializations <span className="text-rose-700">(required)</span>
                  <input
                    className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    required
                    onChange={(event) =>
                      updateListInput(
                        "guidingSpecializations",
                        "guidingSpecializations",
                        event.target.value,
                      )
                    }
                    placeholder="Culture, nature walks"
                    value={listInputs.guidingSpecializations}
                    disabled={!editable}
                  />
                </label>
                <label className="block text-sm font-medium text-stone-800">
                  Service areas <span className="text-rose-700">(required)</span>
                  <input
                    className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    required
                    onChange={(event) =>
                      updateListInput("serviceAreas", "serviceAreas", event.target.value)
                    }
                    placeholder="Nairobi CBD, Karen"
                    value={listInputs.serviceAreas}
                    disabled={!editable}
                  />
                </label>
                <label className="block text-sm font-medium text-stone-800">
                  Relevant guiding experience <span className="text-rose-700">(required)</span>
                  <textarea
                    className="mt-2 min-h-28 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    maxLength={1000}
                    minLength={20}
                    onChange={(event) => updateField("experienceSummary", event.target.value)}
                    required
                    value={fields.experienceSummary ?? ""}
                    disabled={!editable}
                  />
                  <span className="mt-1 block text-xs font-normal text-stone-500">
                    Use at least 20 characters to submit.
                  </span>
                </label>

                {editable && (
                  <div className="flex flex-col gap-3 border-t border-stone-200 pt-6 sm:flex-row sm:items-center">
                    <button
                      className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={saving}
                      type="submit"
                    >
                      {saving ? "Saving profile..." : "Save Profile"}
                    </button>
                    <p className="self-center text-sm text-stone-600">
                      Saves profile information only; it does not submit your application.
                    </p>
                  </div>
                )}
              </form>
            </section>

            <GuideBusinessContactEditor />

            <div className="mt-10 border-t border-stone-200 pt-8">
              {mediaLoading && (
                <p className="mt-5 rounded-xl bg-stone-50 p-4 text-sm text-stone-600" role="status">
                  Loading your private uploads…
                </p>
              )}
              {mediaBusy && (
                <p
                  className="mt-5 rounded-xl bg-stone-50 p-4 text-sm text-stone-700"
                  role="status"
                  aria-live="polite"
                >
                  NaiTour is processing your secure file request. Please keep this page open.
                </p>
              )}
              {mediaError && (
                <p className="mt-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-900" role="alert">
                  {mediaError}
                </p>
              )}
              {mediaNotice && (
                <p
                  className="mt-5 rounded-xl bg-teal-50 p-4 text-sm text-teal-900"
                  role="status"
                  aria-live="polite"
                >
                  {mediaNotice}
                </p>
              )}

              <div className="mt-7 space-y-8">
                <section data-guide-section="photo" aria-labelledby="guide-photo-title">
                  <h2 id="guide-photo-title" className="font-semibold text-stone-900">
                    Profile photograph
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-stone-600">
                    Use a JPEG, PNG, or WebP image up to 5 MB. NaiTour normalizes the image and
                    removes embedded metadata. Replacements stay private until separately approved;
                    your current approved photograph remains the public photo in the meantime.
                  </p>
                  {publicPhotoUrl && (
                    <div className="mt-4 inline-flex flex-col items-center gap-2">
                      <img
                        className="h-24 w-24 rounded-full border border-stone-200 object-cover"
                        src={publicPhotoUrl}
                        alt="Your currently approved public profile photograph"
                        loading="lazy"
                      />
                      <span className="text-xs font-medium text-teal-800">
                        Approved public photo
                      </span>
                    </div>
                  )}
                  {selectedPhoto && (
                    <div className="mt-4 inline-flex flex-col items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50 p-4">
                      <img
                        className="h-28 w-28 rounded-full border border-white object-cover shadow-sm"
                        src={selectedPhoto.url}
                        alt="Local preview of the selected profile photograph"
                      />
                      <span className="text-xs font-semibold text-teal-900">
                        Selected locally; not uploaded or public
                      </span>
                    </div>
                  )}
                  <label className="mt-4 inline-flex cursor-pointer items-center rounded-xl bg-teal-800 px-4 py-3 font-semibold text-white hover:bg-teal-900 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal-800">
                    {selectedPhoto ? "Choose a different photo" : "Choose a profile photo"}
                    <input
                      className="sr-only"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={mediaBusy || mediaLoading}
                      aria-label="Choose or replace profile photograph"
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        if (file) selectPhoto(file);
                        event.currentTarget.value = "";
                      }}
                    />
                  </label>
                  {selectedPhoto && (
                    <div className="mt-3 flex flex-wrap gap-3">
                      <button
                        className="rounded-xl bg-teal-800 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60"
                        type="button"
                        disabled={mediaBusy || mediaLoading}
                        onClick={() => void uploadPhoto()}
                      >
                        {mediaBusy ? "Uploading photo..." : "Upload selected photo"}
                      </button>
                      <button
                        className="rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
                        type="button"
                        disabled={mediaBusy}
                        onClick={cancelSelectedPhoto}
                      >
                        Cancel selection
                      </button>
                    </div>
                  )}
                  <ul
                    className="mt-4 space-y-2 text-sm text-stone-700"
                    aria-label="Photo review status"
                  >
                    {photos.length === 0 ? (
                      <li>No photograph uploaded.</li>
                    ) : (
                      photos.slice(0, 5).map((photo) => (
                        <li className="rounded-lg border border-stone-200 p-3" key={photo.id}>
                          <span>
                            {photo.isCurrentPublicPhoto
                              ? "Approved public photo (currently public)"
                              : photo.reviewStatus === "PENDING"
                                ? "Uploaded photo awaiting administrator review (private)"
                                : `Photo: ${photo.reviewStatus.replaceAll("_", " ").toLowerCase()}`}
                          </span>
                          {photo.reviewStatus === "REJECTED" && photo.applicantFeedback && (
                            <p className="mt-1 text-sm text-rose-800">
                              Administrator feedback: {photo.applicantFeedback}
                            </p>
                          )}
                        </li>
                      ))
                    )}
                  </ul>
                </section>
                <section data-guide-section="documents" aria-labelledby="guide-documents-title">
                  <h2 id="guide-documents-title" className="font-semibold text-stone-900">
                    Private verification documents
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-stone-600">
                    Upload a PDF, JPEG, or PNG up to 10 MB. Filenames are not retained. At least one
                    pending or approved identity document is required before submission. Licenses
                    and qualifications are optional unless they support a professional claim.
                    Document changes are locked while an application is pending or suspended.
                  </p>
                  {(status === "PENDING" || status === "SUSPENDED") && (
                    <p
                      className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950"
                      role="status"
                    >
                      Document changes are unavailable while your application is{" "}
                      {status.toLowerCase()}.
                    </p>
                  )}
                  <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                    <label className="sr-only" htmlFor="guide-document-type">
                      Verification document type
                    </label>
                    <select
                      id="guide-document-type"
                      className="min-h-12 rounded-xl border border-stone-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-700/30"
                      value={newDocumentType}
                      disabled={mediaBusy || status === "PENDING" || status === "SUSPENDED"}
                      onChange={(event) =>
                        setNewDocumentType(
                          event.target.value as GuideVerificationDocument["documentType"],
                        )
                      }
                    >
                      <option value="IDENTITY">Identity document</option>
                      <option value="PROFESSIONAL_LICENSE">Professional license</option>
                      <option value="QUALIFICATION">Qualification certificate</option>
                    </select>
                    <label
                      className={`inline-flex cursor-pointer items-center justify-center rounded-xl border border-stone-300 px-4 py-3 text-center text-sm font-semibold text-stone-800 hover:bg-stone-50 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal-800 ${mediaBusy || status === "PENDING" || status === "SUSPENDED" ? "cursor-not-allowed opacity-60" : ""}`}
                    >
                      {mediaBusy ? "Processing upload…" : "Upload document"}
                      <input
                        className="sr-only"
                        type="file"
                        accept="application/pdf,image/jpeg,image/png"
                        disabled={mediaBusy || status === "PENDING" || status === "SUSPENDED"}
                        aria-label="Upload verification document"
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          if (file) void uploadDocument(file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </label>
                  </div>
                  <ul className="mt-5 space-y-3" aria-label="Your private verification documents">
                    {documents.length === 0 ? (
                      <li className="text-sm text-stone-600">
                        No verification documents uploaded.
                      </li>
                    ) : (
                      documents.map((document) => {
                        const canEdit =
                          status !== "PENDING" &&
                          status !== "SUSPENDED" &&
                          document.reviewStatus !== "PURGED" &&
                          document.reviewStatus !== "PURGE_PENDING" &&
                          document.reviewStatus !== "SUPERSEDED";
                        return (
                          <li className="rounded-xl border border-stone-200 p-3" key={document.id}>
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="text-sm font-semibold text-stone-900">
                                  {document.documentType.replaceAll("_", " ").toLowerCase()}
                                </p>
                                <p className="mt-1 text-xs text-stone-600">
                                  Status: {document.reviewStatus.replaceAll("_", " ").toLowerCase()}
                                </p>
                                {document.reviewStatus === "REJECTED" &&
                                  document.applicantFeedback && (
                                    <p className="mt-2 max-w-prose text-sm text-rose-800">
                                      Administrator feedback: {document.applicantFeedback}
                                    </p>
                                  )}
                              </div>
                              {canEdit && (
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    className="rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-60"
                                    type="button"
                                    disabled={mediaBusy}
                                    onClick={() => void downloadDocument(document)}
                                  >
                                    Download
                                  </button>
                                  <label
                                    className={`cursor-pointer rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50 ${mediaBusy ? "cursor-not-allowed opacity-60" : ""}`}
                                  >
                                    Replace
                                    <input
                                      className="sr-only"
                                      type="file"
                                      accept="application/pdf,image/jpeg,image/png"
                                      disabled={mediaBusy}
                                      aria-label={`Replace ${document.documentType.toLowerCase().replaceAll("_", " ")} document`}
                                      onChange={(event) => {
                                        const file = event.currentTarget.files?.[0];
                                        if (file) void uploadDocument(file, document.id);
                                        event.currentTarget.value = "";
                                      }}
                                    />
                                  </label>
                                  <button
                                    className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-60"
                                    type="button"
                                    disabled={mediaBusy}
                                    onClick={() => void removeDocument(document)}
                                  >
                                    Delete
                                  </button>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })
                    )}
                  </ul>
                </section>
              </div>
            </div>
            <section
              className="mt-10 border-t border-stone-200 pt-8"
              data-guide-section="final-review"
              aria-labelledby="guide-final-review-title"
            >
              <h2 id="guide-final-review-title" className="text-xl font-bold text-stone-900">
                Final review and application submission
              </h2>
              {(status === "DRAFT" || status === "REJECTED") && (
                <>
                  <p className="mt-2 text-sm leading-6 text-stone-600">
                    Check that your profile details are complete and that an identity document is
                    listed above. Professional licenses and qualifications are optional unless they
                    support a claim in your application.
                  </p>
                  {!mediaReady && (
                    <div
                      className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950"
                      role="status"
                    >
                      <p>
                        NaiTour must load your document status before submission can be enabled.
                      </p>
                      {!mediaLoading && (
                        <button
                          className="mt-3 rounded-lg border border-amber-900 px-3 py-2 font-semibold hover:bg-amber-100"
                          type="button"
                          onClick={() => void retryPrivateMedia()}
                        >
                          Retry loading documents
                        </button>
                      )}
                    </div>
                  )}
                  {submissionBlockers.length > 0 && (
                    <p
                      className="mt-4 rounded-xl bg-stone-50 p-4 text-sm leading-6 text-stone-700"
                      role="status"
                    >
                      Before submitting, complete: {submissionBlockers.join("; ")}.
                    </p>
                  )}
                  <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                    Submitting changes your status to Pending and locks profile editing and
                    verification-document changes until an administrator makes a decision. Your
                    profile photograph is reviewed separately.
                  </p>
                  <button
                    className="mt-5 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={!submissionReady}
                    onClick={() => void save(true)}
                    type="button"
                  >
                    {saving ? "Submitting application..." : "Submit Application for Verification"}
                  </button>
                </>
              )}
              {status === "PENDING" && (
                <p
                  className="mt-3 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950"
                  role="status"
                >
                  Your application is pending administrator review. Profile editing and
                  verification-document changes remain locked until a decision is made.
                </p>
              )}
              {status === "VERIFIED" && (
                <p
                  className="mt-3 rounded-xl bg-teal-50 p-4 text-sm leading-6 text-teal-950"
                  role="status"
                >
                  Your application is verified. Save any profile changes above to return it to
                  Draft; the submission action will then be available after required details and
                  identity evidence are confirmed.
                </p>
              )}
              {status === "SUSPENDED" && (
                <p
                  className="mt-3 rounded-xl bg-red-50 p-4 text-sm leading-6 text-red-950"
                  role="status"
                >
                  A suspended application cannot be submitted. Contact NaiTour support for next
                  steps.
                </p>
              )}
            </section>
          </>
        )}
      </section>
    </main>
  );
}
