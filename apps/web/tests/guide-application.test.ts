import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  deleteGuideVerificationDocument,
  downloadGuideVerificationDocument,
  fetchGuideProfilePhotos,
  fetchGuideApplication,
  fetchGuideVerificationDocuments,
  missingGuideApplicationFields,
  replaceGuideVerificationDocument,
  saveGuideApplication,
  splitApplicationList,
  submitGuideApplication,
  uploadGuideProfilePhoto,
  uploadGuideVerificationDocument,
} from "../src/api/guide.ts";
import { getAuthSession, setAuthSession, type AuthSession } from "../src/api/session.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  setAuthSession(null);
});

const testSession: AuthSession = {
  accessToken: "memory-only-token",
  user: {
    id: "guide-id",
    email: "guide@example.test",
    role: "GUIDE",
    profile: { displayName: "Nairobi Local Guide" },
  },
};

const completeFields = {
  displayName: "Nairobi Local Guide",
  bio: "I lead thoughtful walking experiences through Nairobi's history, culture, and nature.",
  languages: ["English", "Kiswahili"],
  guidingSpecializations: ["Culture"],
  serviceAreas: ["Nairobi CBD"],
  experienceSummary: "I have several years of experience guiding community tours.",
};

describe("guide application frontend helpers", () => {
  it("reports missing required application fields", () => {
    assert.deepEqual(
      missingGuideApplicationFields({
        ...completeFields,
        bio: "short",
        languages: [],
        serviceAreas: [],
      }),
      ["Biography (at least 30 characters)", "At least one language", "At least one service area"],
    );
    assert.deepEqual(missingGuideApplicationFields(completeFields), []);
  });

  it("parses comma-separated profile lists without blank or duplicate entries", () => {
    assert.deepEqual(splitApplicationList(" English, Kiswahili, english, , "), [
      "English",
      "Kiswahili",
    ]);
  });

  it("keeps the access token in the authorization header for private requests", async () => {
    let seenUrl = "";
    let seenAuthorization = "";
    globalThis.fetch = async (input, init) => {
      seenUrl = String(input);
      seenAuthorization = new Headers(init?.headers).get("Authorization") ?? "";
      return new Response(
        JSON.stringify({
          application: {
            ...completeFields,
            phone: null,
            verificationStatus: "DRAFT",
            submittedAt: null,
            verifiedAt: null,
            history: [],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    setAuthSession(testSession);
    await fetchGuideApplication();
    assert.equal(seenUrl, "/api/v1/guide/application");
    assert.equal(seenAuthorization, "Bearer memory-only-token");
  });

  it("uses the private application endpoints for saving and submitting", async () => {
    const requests: Array<{ url: string; method: string }> = [];
    globalThis.fetch = async (input, init) => {
      requests.push({ url: String(input), method: init?.method ?? "GET" });
      return new Response(
        JSON.stringify({
          application: {
            ...completeFields,
            phone: null,
            verificationStatus: "PENDING",
            submittedAt: "2026-11-19T10:00:00.000Z",
            verifiedAt: null,
            history: [],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    setAuthSession(testSession);
    await saveGuideApplication(completeFields);
    await submitGuideApplication();
    assert.deepEqual(requests, [
      { url: "/api/v1/guide/application", method: "PATCH" },
      { url: "/api/v1/guide/application/submit", method: "POST" },
    ]);
  });

  it("uses the current in-memory session for guide requests", () => {
    setAuthSession(testSession);
    assert.equal(getAuthSession()?.accessToken, "memory-only-token");
  });

  it("sends private uploads through authenticated multipart endpoints without setting a public filename or JSON content type", async () => {
    const requests: Array<{
      url: string;
      method: string;
      contentType: string | null;
      body: FormData | undefined;
    }> = [];
    globalThis.fetch = async (input, init) => {
      const body = init?.body instanceof FormData ? init.body : undefined;
      requests.push({
        url: String(input),
        method: init?.method ?? "GET",
        contentType: new Headers(init?.headers).get("Content-Type"),
        body,
      });
      const payload = String(input).endsWith("profile-photo")
        ? { photo: { id: "photo-id", reviewStatus: "PENDING" } }
        : { document: { id: "doc-id", documentType: "IDENTITY", reviewStatus: "PENDING" } };
      return new Response(JSON.stringify(payload), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    };
    setAuthSession(testSession);
    const file = new File([Buffer.from("synthetic media")], "../../private-id.pdf", {
      type: "application/pdf",
    });

    await uploadGuideProfilePhoto(file);
    await uploadGuideVerificationDocument("IDENTITY", file);
    await replaceGuideVerificationDocument("doc-id", file);

    assert.deepEqual(
      requests.map(({ url, method, contentType }) => ({ url, method, contentType })),
      [
        { url: "/api/v1/guide/profile-photo", method: "POST", contentType: null },
        { url: "/api/v1/guide/verification-documents", method: "POST", contentType: null },
        { url: "/api/v1/guide/verification-documents/doc-id", method: "PUT", contentType: null },
      ],
    );
    assert.equal(requests[0].body?.get("file"), file);
    assert.equal(requests[1].body?.get("documentType"), "IDENTITY");
    assert.equal(requests[1].body?.get("file"), file);
    assert.equal(getAuthSession()?.accessToken, "memory-only-token");
  });

  it("uses owner-scoped media listing, deletion, and authorized binary retrieval endpoints", async () => {
    const seen: Array<{ url: string; method: string }> = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      seen.push({ url, method });
      if (url.endsWith("/content")) {
        return new Response(new Blob(["synthetic bytes"], { type: "application/pdf" }), {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        });
      }
      if (url.endsWith("/profile-photo")) {
        return new Response(JSON.stringify({ photos: [], publicPhotoUrl: null }), { status: 200 });
      }
      if (url.includes("verification-documents")) {
        return new Response(JSON.stringify({ id: "doc-id", reviewStatus: "PURGED" }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ documents: [], page: 1, pageSize: 50, total: 0 }), {
        status: 200,
      });
    };
    setAuthSession(testSession);
    await fetchGuideProfilePhotos();
    await fetchGuideVerificationDocuments();
    await deleteGuideVerificationDocument("doc-id");
    const blob = await downloadGuideVerificationDocument("doc-id");
    assert.equal(await blob.text(), "synthetic bytes");
    assert.deepEqual(seen, [
      { url: "/api/v1/guide/profile-photo", method: "GET" },
      { url: "/api/v1/guide/verification-documents?page=1&pageSize=50", method: "GET" },
      { url: "/api/v1/guide/verification-documents/doc-id", method: "DELETE" },
      { url: "/api/v1/guide/verification-documents/doc-id/content", method: "GET" },
    ]);
  });
});
