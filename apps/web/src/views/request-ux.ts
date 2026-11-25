import type { TouristGuideRequestStatus } from "../api/tourist-guide-requests.ts";

export function canCreateTouristGuideRequest(
  role: "TOURIST" | "GUIDE" | "ADMIN" | undefined,
  sessionReady: boolean,
) {
  return sessionReady && role === "TOURIST";
}

export function canCancelTouristRequest(status: TouristGuideRequestStatus) {
  return status === "PENDING" || status === "ACCEPTED";
}

export function touristRequestExplorePaths(request: {
  service: { id: string | null };
  guide: { id: string | null };
}) {
  return {
    servicePath: request.service.id ? `/services/${encodeURIComponent(request.service.id)}` : null,
    guidePath: request.guide.id ? `/guides/${encodeURIComponent(request.guide.id)}` : null,
  };
}

export function canGuideRespondToRequest(status: TouristGuideRequestStatus) {
  return status === "PENDING";
}

export function canGuideClarifyRequest(
  status: TouristGuideRequestStatus,
  hasClarification: boolean,
) {
  return status === "ACCEPTED" && !hasClarification;
}

export function preferredDateBounds(now = new Date()) {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const latest = new Date(today);
  latest.setUTCDate(latest.getUTCDate() + 365);
  return { min: today.toISOString().slice(0, 10), max: latest.toISOString().slice(0, 10) };
}
