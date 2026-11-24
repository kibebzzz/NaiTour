import { describe, expect, it } from "vitest";
import {
  toAcceptedRequestBusinessContact,
  toPublicGuideBusinessContact,
} from "./contact-serializers.ts";

const enabledPublic = {
  businessPhone: "+254712345678",
  whatsappPhone: "+254722345678",
  sharingEnabled: true,
  visibility: "PUBLIC" as const,
};

describe("business contact serialization", () => {
  it("returns contact only for an opted-in PUBLIC setting", () => {
    expect(toPublicGuideBusinessContact(enabledPublic)).toEqual({
      businessPhone: "+254712345678",
      whatsappPhone: "+254722345678",
      whatsappUrl: "https://wa.me/254722345678",
    });
    expect(toPublicGuideBusinessContact({ ...enabledPublic, visibility: "PRIVATE" })).toBeNull();
    expect(toPublicGuideBusinessContact({ ...enabledPublic, sharingEnabled: false })).toBeNull();
  });

  it("returns AFTER_ACCEPTANCE contact only through the accepted-request serializer", () => {
    const afterAcceptance = { ...enabledPublic, visibility: "AFTER_ACCEPTANCE" as const };
    expect(toPublicGuideBusinessContact(afterAcceptance)).toBeNull();
    expect(toAcceptedRequestBusinessContact(afterAcceptance)?.businessPhone).toBe("+254712345678");
    expect(
      toAcceptedRequestBusinessContact({ ...afterAcceptance, sharingEnabled: false }),
    ).toBeNull();
    expect(toAcceptedRequestBusinessContact(null)).toBeNull();
  });

  it("does not expose empty contact settings", () => {
    expect(
      toPublicGuideBusinessContact({
        businessPhone: null,
        whatsappPhone: null,
        sharingEnabled: true,
        visibility: "PUBLIC",
      }),
    ).toBeNull();
  });
});
