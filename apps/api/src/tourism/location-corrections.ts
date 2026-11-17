export type AttractionLocationCorrection = {
  slug: string;
  locationName: string;
  address: string | null;
  visitorAccessInformation: string | null;
};

export const nairobiAttractionLocationCorrections: AttractionLocationCorrection[] = [
  {
    slug: "nairobi-national-park",
    locationName: "Nairobi National Park, Nairobi",
    address: null,
    visitorAccessInformation: null,
  },
  {
    slug: "nairobi-safari-walk",
    locationName: "Lang'ata, Nairobi",
    address: "Lang'ata Road, past Lang'ata Army Barracks",
    visitorAccessInformation:
      "Kenya Wildlife Service describes access from Nyayo National Stadium via Lang'ata Road, slightly past the Lang'ata Army Barracks.",
  },
  {
    slug: "nairobi-animal-orphanage",
    locationName: "Lang'ata, Nairobi",
    address: "Lang'ata Road, past Lang'ata Army Barracks",
    visitorAccessInformation:
      "Kenya Wildlife Service describes access from Nyayo National Stadium via Lang'ata Road, just past the Lang'ata Army Barracks.",
  },
  {
    slug: "nairobi-national-museum",
    locationName: "Museum Hill, Nairobi",
    address: "Museum Hill Road",
    visitorAccessInformation: null,
  },
  {
    slug: "nairobi-gallery",
    locationName: "Nairobi CBD",
    address: "Kenyatta Avenue and Uhuru Highway roundabout, next to Nyayo House",
    visitorAccessInformation: null,
  },
  {
    slug: "karen-blixen-museum",
    locationName: "Karen, Nairobi",
    address: "Karen Road",
    visitorAccessInformation: null,
  },
  {
    slug: "nairobi-arboretum",
    locationName: "Nairobi Arboretum, Nairobi",
    address: "State House Road and Arboretum Drive",
    visitorAccessInformation:
      "The operator identifies two entrances: the main gate near Kenya Girl Guide Headquarters via State House Road and Arboretum Drive, and a lower gate in Kileleshwa.",
  },
  {
    slug: "karura-forest",
    locationName: "Northern Nairobi",
    address: "Limuru Road, Kiambu Road, UN Avenue, and Thigiri Lane",
    visitorAccessInformation:
      "The operator lists public access at Gate A off Limuru Road, Gate C on Kiambu Road, pedestrian Gate D off UN Avenue, pedestrian Gate E to Sigiria off Limuru Road, and Gate F at Thigiri Lane off Thigiri Ridge Road. Gate B is service-only and closed to the public.",
  },
  {
    slug: "giraffe-centre",
    locationName: "Lang'ata, Nairobi",
    address: "Nyumbi Road, off Duma Road",
    visitorAccessInformation: null,
  },
  {
    slug: "sheldrick-wildlife-trust-nairobi-nursery",
    locationName: "Nairobi National Park, Nairobi",
    address: "Magadi Road",
    visitorAccessInformation:
      "The Trust identifies access via the KWS Mbagathi Gate, also known as the KWS Workshop Gate, on Magadi Road.",
  },
];

export const nairobiActivityVenueLinks = [
  {
    activitySlug: "nairobi-national-park-game-drive",
    attractionSlug: "nairobi-national-park",
  },
  {
    activitySlug: "nairobi-animal-orphanage-guided-education-visit",
    attractionSlug: "nairobi-animal-orphanage",
  },
  {
    activitySlug: "nairobi-arboretum-self-guided-tree-walk",
    attractionSlug: "nairobi-arboretum",
  },
  { activitySlug: "karura-forest-walking-jogging", attractionSlug: "karura-forest" },
  { activitySlug: "karura-forest-trail-biking", attractionSlug: "karura-forest" },
  { activitySlug: "karura-forest-birdwatching", attractionSlug: "karura-forest" },
  {
    activitySlug: "karen-blixen-museum-guided-tour",
    attractionSlug: "karen-blixen-museum",
  },
  {
    activitySlug: "giraffe-centre-conservation-learning-visit",
    attractionSlug: "giraffe-centre",
  },
  {
    activitySlug: "sheldrick-nairobi-nursery-prebooked-visit",
    attractionSlug: "sheldrick-wildlife-trust-nairobi-nursery",
  },
] as const;

export const supportedLocationApostrophes = "\u0027\u2019\u2018\u02bc\uff07";

export function normalizeLocationSearchTerm(value: string): string {
  return value
    .replace(/[\u0027\u2019\u2018\u02bc\uff07]/g, "")
    .trim()
    .toLocaleLowerCase("en");
}

export function assertTestDatabaseName(databaseName: string): void {
  if (databaseName !== "naitour_test") {
    throw new Error("Tourism location corrections are restricted to naitour_test.");
  }
}
