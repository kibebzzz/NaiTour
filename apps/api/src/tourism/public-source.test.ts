import { describe, expect, it } from "vitest";
import { getOfficialVisitorInformationUrl } from "./public-source.ts";

describe("getOfficialVisitorInformationUrl", () => {
  it("allows a reviewed official KWS visitor page", () => {
    expect(getOfficialVisitorInformationUrl("https://kws.go.ke/park/nairobi-safari-walk/")).toBe(
      "https://kws.go.ke/park/nairobi-safari-walk/",
    );
  });

  it.each([
    "http://kws.go.ke/park/nairobi-safari-walk/",
    "https://kws.go.ke.example.test/park/nairobi-safari-walk/",
    "https://visitor:secret@kws.go.ke/park/nairobi-safari-walk/",
    "https://unreviewed.example.test/visitor-information",
    "not a URL",
  ])("rejects unsafe or unreviewed URL %s", (sourceUrl) => {
    expect(getOfficialVisitorInformationUrl(sourceUrl)).toBeNull();
  });
});
