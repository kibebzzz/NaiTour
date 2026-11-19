import type { GeneralLocationImportRecord } from "../tourism/general-location-import.ts";

// These are general attraction points sourced from the reviewed OSM features below.
// The importer always writes locationType=GENERAL_ATTRACTION_POINT. No entrance is
// created or implied. accuracyMeters is intentionally omitted because the sources
// do not provide a supported accuracy measurement.
export const generalAttractionLocationManifest: GeneralLocationImportRecord[] = [
  {
    attractionSlug: "giraffe-centre",
    latitude: -1.37652,
    longitude: 36.7446,
    sourceUrl: "https://www.openstreetmap.org/way/87639183",
    publisher: "OpenStreetMap contributors",
    sourceCheckedAt: "2026-11-19",
    supportedFacts: ["ATTRACTION_IDENTITY", "GENERAL_LOCATION", "COORDINATES"],
  },
  {
    attractionSlug: "karen-blixen-museum",
    latitude: -1.35197,
    longitude: 36.71251,
    sourceUrl: "https://www.openstreetmap.org/way/509224486",
    publisher: "OpenStreetMap contributors",
    sourceCheckedAt: "2026-11-19",
    supportedFacts: ["ATTRACTION_IDENTITY", "GENERAL_LOCATION", "COORDINATES"],
  },
  {
    attractionSlug: "nairobi-national-museum",
    latitude: -1.274,
    longitude: 36.81498,
    sourceUrl: "https://www.openstreetmap.org/way/95122002",
    publisher: "OpenStreetMap contributors",
    sourceCheckedAt: "2026-11-19",
    supportedFacts: ["ATTRACTION_IDENTITY", "GENERAL_LOCATION", "COORDINATES"],
  },
  {
    attractionSlug: "nairobi-gallery",
    latitude: -1.28677,
    longitude: 36.8179,
    sourceUrl: "https://www.openstreetmap.org/way/434721209",
    publisher: "OpenStreetMap contributors",
    sourceCheckedAt: "2026-11-19",
    supportedFacts: ["ATTRACTION_IDENTITY", "GENERAL_LOCATION", "COORDINATES"],
  },
  {
    attractionSlug: "nairobi-safari-walk",
    latitude: -1.3368,
    longitude: 36.77731,
    sourceUrl: "https://www.openstreetmap.org/way/76833395",
    publisher: "OpenStreetMap contributors",
    sourceCheckedAt: "2026-11-19",
    supportedFacts: ["ATTRACTION_IDENTITY", "GENERAL_LOCATION", "COORDINATES"],
  },
];
