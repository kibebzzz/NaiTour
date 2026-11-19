import { useEffect, useMemo, useState } from "react";
import { fetchAllMapLocations, fetchMapLocations, type MapLocationItem } from "../api/tourism.ts";
import LazyLeafletMap from "../components/LazyLeafletMap.tsx";
import { MapComponentBoundary } from "../components/MapComponentBoundary.tsx";
import { ErrorState, LoadingState } from "../components/ContentCard.tsx";
import {
  createOsmDirectionsUrl,
  createOsmLocationUrl,
  groupNearbyAttractions,
  type Coordinates,
  type NearbyRadiusKm,
  nearbyRadiusOptions,
} from "../maps/geo.ts";

type Props = { onNavigate: (path: string) => void };
const pageSize = 100;

function geolocationMessage(code: number): string {
  if (code === 1)
    return "Location permission was denied. You can still browse the map and location list.";
  if (code === 2) return "Your location is unavailable right now. Try again or browse the list.";
  if (code === 3)
    return "The location request timed out. Try again when your device has a clearer signal.";
  return "Your location could not be read. You can still browse the map and location list.";
}

function formatDistance(meters: number): string {
  return meters < 1000
    ? `${Math.round(meters)} m straight-line`
    : `${(meters / 1000).toFixed(1)} km straight-line`;
}

export function MapDiscovery({ onNavigate }: Props) {
  const [mapLocations, setMapLocations] = useState<MapLocationItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize, totalItems: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [location, setLocation] = useState<Coordinates | null>(null);
  const [locationError, setLocationError] = useState("");
  const [requestingLocation, setRequestingLocation] = useState(false);
  const [loadingNearbyCatalog, setLoadingNearbyCatalog] = useState(false);
  const [nearbyRadiusKm, setNearbyRadiusKm] = useState<NearbyRadiusKm>(25);
  const [directionsTarget, setDirectionsTarget] = useState<MapLocationItem | null>(null);
  const [locationShareConfirmed, setLocationShareConfirmed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchMapLocations(1, pageSize, controller.signal)
      .then((result) => {
        setMapLocations(result.items);
        setPagination(result.pagination);
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError(
          caught instanceof Error ? caught.message : "The map locations could not be loaded.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retryCount]);

  const nearby = useMemo(
    () => groupNearbyAttractions(mapLocations, location, location ? nearbyRadiusKm : null),
    [mapLocations, location, nearbyRadiusKm],
  );
  const visibleLocations = useMemo(() => nearby.flatMap((group) => group.locations), [nearby]);

  async function loadMore() {
    if (loadingMore || pagination.page >= pagination.totalPages) return;
    const nextPage = pagination.page + 1;
    setLoadingMore(true);
    setMoreError("");
    try {
      const result = await fetchMapLocations(nextPage, pageSize);
      setMapLocations((current) => {
        const known = new Set(current.map(({ location: point }) => point.id));
        return [...current, ...result.items.filter(({ location: point }) => !known.has(point.id))];
      });
      setPagination(result.pagination);
    } catch (caught) {
      setMoreError(
        caught instanceof Error ? caught.message : "More attraction locations could not be loaded.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  function requestLocation() {
    setLocationError("");
    setDirectionsTarget(null);
    setLocationShareConfirmed(false);
    if (!navigator.geolocation) {
      setLocationError(
        "This browser does not support location services. You can still browse the map and list.",
      );
      return;
    }
    if (!location) setNearbyRadiusKm(25);
    setRequestingLocation(true);
    const locateVisitor = () => {
      try {
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            setLocation({ latitude: coords.latitude, longitude: coords.longitude });
            setRequestingLocation(false);
          },
          (error) => {
            setLocation(null);
            setLocationError(geolocationMessage(error.code));
            setRequestingLocation(false);
          },
          { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
        );
      } catch {
        setLocation(null);
        setRequestingLocation(false);
        setLocationError(
          "This browser could not start its location service. You can still browse the map and list.",
        );
      }
    };

    if (!error && mapLocations.length >= pagination.totalItems) {
      locateVisitor();
      return;
    }

    setLoadingNearbyCatalog(true);
    void fetchAllMapLocations()
      .then((result) => {
        setMapLocations(result.items);
        setPagination(result.pagination);
        setError("");
        setMoreError("");
        setLoadingNearbyCatalog(false);
        locateVisitor();
      })
      .catch((caught: unknown) => {
        setLocation(null);
        setLoadingNearbyCatalog(false);
        setRequestingLocation(false);
        setLocationError(
          caught instanceof Error
            ? `A complete attraction-location list is required for nearby search. ${caught.message}`
            : "Nearby locations could not be fully loaded. You can still browse the map and list.",
        );
      });
  }

  function selectDirectionsTarget(item: MapLocationItem) {
    setDirectionsTarget(item);
    setLocationShareConfirmed(false);
  }

  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12 lg:px-10">
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-800">Explore by map</p>
        <h1 className="mt-3 text-3xl font-bold text-stone-900 sm:text-4xl">
          Explore attraction locations around Nairobi
        </h1>
        <p className="mt-4 leading-7 text-stone-600">
          Pins identify administrator-verified visitor entrances. Amber markers show a sourced
          general attraction point only when no verified entrance is available; those points are
          clearly marked as approximate. Attractions without map coordinates remain available in
          text discovery.
        </p>
      </header>

      <section className="mt-7 rounded-2xl border border-teal-100 bg-white p-5 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <h2 className="font-semibold text-stone-900">Discover what is near you</h2>
          <p className="mt-1 max-w-xl text-sm leading-6 text-stone-600">
            Your browser asks for permission only after you choose Near Me. Your coordinates stay in
            this page and are not sent to NaiTour.
          </p>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3 sm:mt-0">
          {location ? (
            <label
              className="grid gap-1 text-sm font-semibold text-stone-700"
              htmlFor="nearby-radius"
            >
              Distance radius (straight-line)
              <select
                className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                id="nearby-radius"
                onChange={(event) => {
                  const selected = event.currentTarget.value;
                  setNearbyRadiusKm(
                    selected === "all" ? null : (Number(selected) as Exclude<NearbyRadiusKm, null>),
                  );
                }}
                value={nearbyRadiusKm === null ? "all" : String(nearbyRadiusKm)}
              >
                {nearbyRadiusOptions.map((option) => (
                  <option
                    key={option.label}
                    value={option.value === null ? "all" : String(option.value)}
                  >
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:cursor-wait disabled:opacity-60"
            disabled={requestingLocation || loading || loadingMore || loadingNearbyCatalog}
            onClick={requestLocation}
            type="button"
          >
            {loadingNearbyCatalog
              ? "Loading attraction locations…"
              : requestingLocation
                ? "Finding your location…"
                : location
                  ? "Refresh Near Me"
                  : "Near Me"}
          </button>
        </div>
      </section>
      {loadingNearbyCatalog ? (
        <p className="mt-3 text-sm text-teal-900" role="status">
          Loading every map page before nearby filtering so eligible attractions are not omitted.
        </p>
      ) : null}
      {locationError ? (
        <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900" role="status">
          {locationError}
        </p>
      ) : null}
      {location ? (
        <p className="mt-3 text-sm text-teal-900" role="status">
          {nearbyRadiusKm === null
            ? "All distances selected. Attractions remain sorted nearest-first by straight-line distance to their closest mapped point."
            : `Showing attractions whose closest mapped point is within ${nearbyRadiusKm} km, sorted nearest-first by straight-line distance.`}{" "}
          The radius applies to map markers and the list; these are not road or driving distances.
          All attraction-location pages are loaded.
          <button
            className="ml-2 font-semibold underline underline-offset-2"
            onClick={() => {
              setLocation(null);
              setDirectionsTarget(null);
              setLocationShareConfirmed(false);
            }}
            type="button"
          >
            Clear location
          </button>
        </p>
      ) : null}

      <section className="mt-8" aria-labelledby="attraction-map-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-stone-900" id="attraction-map-heading">
              Attraction map
            </h2>
            {!loading && !error ? (
              <p className="mt-1 text-sm text-stone-600">
                Showing {location ? visibleLocations.length : mapLocations.length} of{" "}
                {pagination.totalItems} mapped locations
                {location && nearbyRadiusKm !== null ? ` within ${nearbyRadiusKm} km` : ""}.
              </p>
            ) : null}
          </div>
          <p className="text-xs text-stone-500">Map tiles load only while this map is open.</p>
        </div>

        {loading ? (
          <div className="rounded-2xl bg-white p-8" aria-live="polite">
            <LoadingState label="Loading verified map locations…" />
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-white p-6">
            <ErrorState message={error} onRetry={() => setRetryCount((count) => count + 1)} />
            <p className="mt-4 text-sm text-stone-600">
              You can still explore published attractions by name while the map service is
              unavailable.
            </p>
            <button
              className="mt-3 font-semibold text-teal-800 underline"
              onClick={() => onNavigate("/attractions")}
              type="button"
            >
              Browse attractions
            </button>
          </div>
        ) : mapLocations.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
            <h3 className="text-lg font-semibold text-stone-900">
              No attraction locations on the map yet
            </h3>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-stone-600">
              Published attractions are still discoverable by name and neighbourhood. Verified
              entrance markers appear after administrator review; a separately labeled approximate
              attraction point can be used when an entrance is not confirmed.
            </p>
            <button
              className="mt-5 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
              onClick={() => onNavigate("/attractions")}
              type="button"
            >
              Browse attractions
            </button>
          </div>
        ) : visibleLocations.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
            <h3 className="text-lg font-semibold text-stone-900">No attractions in this radius</h3>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-stone-600">
              No mapped attraction location is within the selected straight-line distance. Choose a
              wider radius or All distances.
            </p>
          </div>
        ) : (
          <>
            <MapComponentBoundary
              fallback={
                <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900" role="status">
                  The interactive map could not start. The attraction location list remains
                  available below.
                </p>
              }
            >
              <LazyLeafletMap
                className="mt-4"
                locations={visibleLocations}
                onNavigate={onNavigate}
              />
            </MapComponentBoundary>
            <section className="mt-8" aria-labelledby="nearby-list-heading">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-stone-900" id="nearby-list-heading">
                    {location ? "Nearest attractions" : "Attractions with mapped locations"}
                  </h2>
                  <p className="mt-1 text-sm text-stone-600">
                    {location && nearbyRadiusKm !== null
                      ? "Only mapped points within the selected radius are shown."
                      : "Multiple verified visitor entrances remain separate; general attraction points appear only when an attraction has no verified entrance."}
                  </p>
                </div>
                {pagination.page < pagination.totalPages ? (
                  <button
                    className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-60"
                    disabled={loadingMore}
                    onClick={loadMore}
                    type="button"
                  >
                    {loadingMore ? "Loading more…" : "Load more locations"}
                  </button>
                ) : null}
              </div>
              {moreError ? <ErrorState message={moreError} onRetry={loadMore} /> : null}
              <ul className="mt-4 grid gap-4 md:grid-cols-2">
                {nearby.map((group) => (
                  <li
                    className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
                    key={group.attraction.id}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <button
                          className="text-left text-lg font-bold text-teal-900 underline-offset-4 hover:underline"
                          onClick={() => onNavigate(`/attractions/${group.attraction.slug}`)}
                          type="button"
                        >
                          {group.attraction.name}
                        </button>
                        {group.attraction.locationName ? (
                          <p className="mt-1 text-sm text-stone-600">
                            {group.attraction.locationName}
                          </p>
                        ) : null}
                      </div>
                      {group.distanceMeters !== null ? (
                        <span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-semibold text-teal-900">
                          {formatDistance(group.distanceMeters)}
                        </span>
                      ) : null}
                    </div>
                    <details className="mt-4 border-t border-stone-100 pt-3">
                      <summary className="cursor-pointer text-sm font-semibold text-stone-700">
                        {group.locations.length} map{" "}
                        {group.locations.length === 1 ? "location" : "locations"}
                      </summary>
                      <ul className="mt-3 space-y-4">
                        {group.locations.map((item) => (
                          <li className="rounded-xl bg-stone-50 p-3" key={item.location.id}>
                            <p className="font-semibold text-stone-900">
                              {item.location.locationType === "VERIFIED_ENTRANCE"
                                ? `Verified visitor entrance: ${item.location.name}`
                                : "Approximate attraction location – entrance not confirmed."}
                            </p>
                            {item.location.visitorAccessNotes ? (
                              <p className="mt-1 text-sm leading-5 text-stone-600">
                                {item.location.visitorAccessNotes}
                              </p>
                            ) : null}
                            {item.location.locationType === "GENERAL_ATTRACTION_POINT" ? (
                              <p className="mt-1 text-sm leading-5 text-stone-600">
                                Source: {item.location.source.publisher} (checked{" "}
                                {item.location.source.checkedAt}).{" "}
                                <a
                                  className="font-semibold text-teal-800 underline underline-offset-2"
                                  href={item.location.source.url}
                                  rel="noopener noreferrer"
                                  target="_blank"
                                >
                                  View location source
                                </a>
                              </p>
                            ) : null}
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                              <a
                                className="font-semibold text-teal-800 underline underline-offset-2"
                                href={createOsmLocationUrl(item.location)}
                                rel="noopener noreferrer"
                                target="_blank"
                              >
                                {item.location.locationType === "VERIFIED_ENTRANCE"
                                  ? "View entrance on OpenStreetMap"
                                  : "View approximate point on OpenStreetMap"}
                              </a>
                              {location ? (
                                <button
                                  className="font-semibold text-teal-800 underline underline-offset-2"
                                  onClick={() => selectDirectionsTarget(item)}
                                  type="button"
                                >
                                  {item.location.locationType === "VERIFIED_ENTRANCE"
                                    ? "Directions to this entrance"
                                    : "Directions to approximate attraction point"}
                                </button>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
              {loadingMore ? (
                <p className="mt-4 text-sm text-stone-600" role="status">
                  Adding more attraction locations…
                </p>
              ) : null}
            </section>
          </>
        )}
      </section>

      {directionsTarget && location ? (
        <section
          className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-2xl border border-stone-300 bg-white p-5 shadow-2xl"
          aria-labelledby="directions-disclosure-heading"
        >
          <button
            className="float-right rounded-md px-2 py-1 font-semibold text-stone-600 hover:bg-stone-100"
            onClick={() => {
              setDirectionsTarget(null);
              setLocationShareConfirmed(false);
            }}
            type="button"
            aria-label="Close directions disclosure"
          >
            Close
          </button>
          <h2 className="pr-16 text-lg font-bold text-stone-900" id="directions-disclosure-heading">
            Before opening directions
          </h2>
          <p className="mt-2 text-sm leading-6 text-stone-700">
            The OpenStreetMap directions link includes your current coordinates and the selected
            {directionsTarget.location.locationType === "VERIFIED_ENTRANCE"
              ? " verified visitor entrance coordinates."
              : " approximate attraction point, which is not a confirmed visitor entrance."}{" "}
            OpenStreetMap and its selected routing service may receive them to calculate the route.
            NaiTour does not send or store your location. Continue only if you agree to share it
            externally.
          </p>
          <label className="mt-3 flex items-start gap-2 text-sm text-stone-800">
            <input
              className="mt-1 accent-teal-800"
              checked={locationShareConfirmed}
              onChange={(event) => setLocationShareConfirmed(event.target.checked)}
              type="checkbox"
            />
            I understand that opening directions shares my current coordinates with OpenStreetMap
            and its routing service.
          </label>
          {locationShareConfirmed ? (
            <a
              className="mt-4 inline-flex rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white hover:bg-teal-900"
              href={createOsmDirectionsUrl(location, directionsTarget.location)}
              rel="noopener noreferrer"
              target="_blank"
            >
              Continue to OpenStreetMap directions
            </a>
          ) : (
            <p className="mt-3 text-xs text-stone-500">
              Confirm above to create the external directions link.
            </p>
          )}
        </section>
      ) : null}

      <footer className="mt-10 border-t border-stone-200 pt-5 text-sm text-stone-600">
        Map tiles are loaded from the configured provider only while displayed. The default uses
        OpenStreetMap’s community tile service for low-volume development and demonstrations. The
        provider receives normal browser request metadata such as your IP address and page referrer;
        Near Me coordinates are not attached to tile requests. No tiles are prefetched or downloaded
        for offline use.
      </footer>
    </main>
  );
}

export default MapDiscovery;
