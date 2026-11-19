type PublicEntranceFields = {
  id: string;
  identifier: string;
  name: string;
  latitude: { toNumber(): number };
  longitude: { toNumber(): number };
  visitorAccessNotes: string | null;
  accuracyMeters: number | null;
  verifiedAt: Date | null;
};

export function toPublicEntrance(entrance: PublicEntranceFields) {
  return {
    locationType: "VERIFIED_ENTRANCE" as const,
    id: entrance.id,
    identifier: entrance.identifier,
    name: entrance.name,
    latitude: entrance.latitude.toNumber(),
    longitude: entrance.longitude.toNumber(),
    visitorAccessNotes: entrance.visitorAccessNotes,
    accuracyMeters: entrance.accuracyMeters,
    verifiedAt: entrance.verifiedAt,
  };
}

type PublicGeneralLocationFields = {
  id: string;
  latitude: { toNumber(): number };
  longitude: { toNumber(): number };
  accuracyMeters: number | null;
  sourceUrl: string;
  publisher: string;
  sourceCheckedAt: Date;
};

export function toPublicGeneralAttractionLocation(location: PublicGeneralLocationFields) {
  return {
    locationType: "GENERAL_ATTRACTION_POINT" as const,
    id: location.id,
    name: "Approximate attraction point",
    latitude: location.latitude.toNumber(),
    longitude: location.longitude.toNumber(),
    visitorAccessNotes: null,
    accuracyMeters: location.accuracyMeters,
    source: {
      url: location.sourceUrl,
      publisher: location.publisher,
      checkedAt: location.sourceCheckedAt.toISOString().slice(0, 10),
    },
  };
}
