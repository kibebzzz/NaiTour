import type { GuideBusinessContactVisibility } from "../generated/prisma/client.ts";

export type GuideBusinessContactRecord = {
  businessPhone: string | null;
  whatsappPhone: string | null;
  sharingEnabled: boolean;
  visibility: GuideBusinessContactVisibility;
};

function contactValue(contact: GuideBusinessContactRecord | null) {
  if (!contact?.sharingEnabled || (!contact.businessPhone && !contact.whatsappPhone)) return null;
  return {
    businessPhone: contact.businessPhone,
    whatsappPhone: contact.whatsappPhone,
    whatsappUrl: contact.whatsappPhone
      ? `https://wa.me/${contact.whatsappPhone.replace("+", "")}`
      : null,
  };
}

export function toPublicGuideBusinessContact(contact: GuideBusinessContactRecord | null) {
  if (contact?.visibility !== "PUBLIC") return null;
  return contactValue(contact);
}

export function toAcceptedRequestBusinessContact(contact: GuideBusinessContactRecord | null) {
  if (!(contact?.visibility === "AFTER_ACCEPTANCE" || contact?.visibility === "PUBLIC"))
    return null;
  return contactValue(contact);
}
