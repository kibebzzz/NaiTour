import type { MapLocationItem } from "../api/tourism.ts";

export type Coordinates = { latitude: number; longitude: number };

export type NearbyAttraction = {
  attraction: MapLocationItem["attraction"];
  locations: MapLocationItem[];
  nearestLocation: MapLocationItem;
  distanceMeters: number | null;
};

export type NearbyRadiusKm = 5 | 10 | 25 | 50 | null;

export const nearbyRadiusOptions: readonly { label: string; value: NearbyRadiusKm }[] = [
  { label: "5 km", value: 5 },
  { label: "10 km", value: 10 },
  { label: "25 km", value: 25 },
  { label: "50 km", value: 50 },
  { label: "All distances", value: null },
];

const earthRadiusMeters = 6_371_000;

export function haversineDistanceMeters(from: Coordinates, to: Coordinates): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function groupNearbyAttractions(
  items: MapLocationItem[],
  origin: Coordinates | null,
  radiusKm: NearbyRadiusKm = null,
): NearbyAttraction[] {
  const groups = new Map<string, MapLocationItem[]>();
  for (const item of items) {
    const group = groups.get(item.attraction.id) ?? [];
    group.push(item);
    groups.set(item.attraction.id, group);
  }

  return [...groups.values()]
    .map((locations) => {
      const sortedLocations = origin
        ? [...locations].sort(
            (left, right) =>
              haversineDistanceMeters(origin, left.location) -
              haversineDistanceMeters(origin, right.location),
          )
        : [...locations].sort((left, right) =>
            left.location.name.localeCompare(right.location.name),
          );
      const nearestLocation = sortedLocations[0];
      const distanceMeters = origin
        ? haversineDistanceMeters(origin, nearestLocation.location)
        : null;
      const radiusMeters = radiusKm === null ? null : radiusKm * 1000;
      if (distanceMeters !== null && radiusMeters !== null && distanceMeters > radiusMeters) {
        return null;
      }
      // The list and map use the same radius: omit secondary points outside the chosen range.
      const visibleLocations =
        origin && radiusMeters !== null
          ? sortedLocations.filter(
              (item) => haversineDistanceMeters(origin, item.location) <= radiusMeters,
            )
          : sortedLocations;
      return {
        attraction: locations[0].attraction,
        locations: visibleLocations,
        nearestLocation,
        distanceMeters,
      };
    })
    .filter((group): group is NearbyAttraction => group !== null)
    .sort((left, right) => {
      if (left.distanceMeters === null || right.distanceMeters === null) {
        return left.attraction.name.localeCompare(right.attraction.name);
      }
      return left.distanceMeters - right.distanceMeters;
    });
}

export function createOsmDirectionsUrl(origin: Coordinates, destination: Coordinates): string {
  const url = new URL("https://www.openstreetmap.org/directions");
  url.searchParams.set("engine", "fossgis_osrm_car");
  url.searchParams.set(
    "route",
    `${origin.latitude},${origin.longitude};${destination.latitude},${destination.longitude}`,
  );
  return url.toString();
}

export function createOsmLocationUrl(destination: Coordinates): string {
  const url = new URL("https://www.openstreetmap.org/");
  url.searchParams.set("mlat", String(destination.latitude));
  url.searchParams.set("mlon", String(destination.longitude));
  url.hash = `map=16/${destination.latitude}/${destination.longitude}`;
  return url.toString();
}

export function escapeLeafletHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}
