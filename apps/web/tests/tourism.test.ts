import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  fetchContentDetail,
  formatTourismPrice,
  isSafeOfficialVisitorInformationUrl,
} from "../src/api/tourism.ts";

const originalFetch = globalThis.fetch;
const motionStyles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("discovery motion accessibility", () => {
  it("keeps scroll reveals visible until an observed section enters", () => {
    assert.match(
      motionStyles,
      /\.naitour-reveal\[data-motion-state="entering"\]\s*\{\s*animation:\s*naitour-section-arrive/,
    );
    assert.doesNotMatch(
      motionStyles,
      /\.naitour-reveal\s*\{[^}]*\b(?:opacity|visibility):\s*(?:0|hidden)/,
    );
  });

  it("disables nonessential motion for reduced-motion users", () => {
    assert.match(motionStyles, /@media \(prefers-reduced-motion: no-preference\)/);
    assert.match(
      motionStyles,
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.naitour-reveal\[data-motion-state="entering"\][\s\S]*?animation:\s*none !important/,
    );
  });

  it("limits card hover movement to fine hover pointers", () => {
    assert.match(
      motionStyles,
      /@media \(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\)/,
    );
  });
});

describe("tourism discovery presentation data", () => {
  it("states that an unset or invalid amount is not listed", () => {
    assert.equal(
      formatTourismPrice({ entryFee: null, price: null, currency: "KES" }),
      "Price not listed",
    );
    assert.equal(
      formatTourismPrice({ entryFee: "not-a-price", currency: "KES" }),
      "Price not listed",
    );
  });

  it("formats a listed amount in the record currency", () => {
    assert.match(formatTourismPrice({ entryFee: "550.00", currency: "KES" }), /550\.00/);
    assert.match(formatTourismPrice({ price: "25.00", currency: "USD" }), /25\.00/);
  });

  it("accepts only HTTPS information links without credentials", () => {
    assert.equal(
      isSafeOfficialVisitorInformationUrl("https://kws.go.ke/visitor-information"),
      true,
    );
    assert.equal(isSafeOfficialVisitorInformationUrl("javascript:alert(1)"), false);
    assert.equal(isSafeOfficialVisitorInformationUrl("https://user:pass@kws.go.ke/visitor"), false);
  });

  it("keeps only public detail fields and sanitizes an unsafe source URL", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          attraction: {
            id: "test-id",
            slug: "test-attraction",
            name: "Test attraction",
            description: "Public description",
            locationName: "Nairobi",
            imageReferences: [],
            currency: "KES",
            category: { id: "category-id", slug: "test", name: "Test" },
            officialVisitorInformationUrl: "javascript:alert(1)",
            sources: [{ publisher: "private metadata", supportedFacts: ["internal fact"] }],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const attraction = await fetchContentDetail("attractions", "test-attraction");
    assert.equal(attraction.officialVisitorInformationUrl, null);
    assert.equal("sources" in attraction, false);
    assert.equal("supportedFacts" in attraction, false);
  });
});
