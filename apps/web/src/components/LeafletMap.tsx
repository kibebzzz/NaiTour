import { useEffect, useState } from "react";
import L, { type LatLngBounds } from "leaflet";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import markerIconUrl from "leaflet/dist/images/marker-icon.png";
import markerRetinaIconUrl from "leaflet/dist/images/marker-icon-2x.png";
import markerShadowUrl from "leaflet/dist/images/marker-shadow.png";
import type { MapLocationItem } from "../api/tourism.ts";
import { createOsmLocationUrl, escapeLeafletHtml } from "../maps/geo.ts";

const markerIcon = L.icon({
  iconUrl: markerIconUrl,
  iconRetinaUrl: markerRetinaIconUrl,
  shadowUrl: markerShadowUrl,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});
const generalLocationIcon = L.divIcon({
  className: "general-location-marker-shell",
  html: '<span class="general-location-marker" aria-hidden="true"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

const defaultTileUrl = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const defaultAttributionText = "© OpenStreetMap contributors";
const defaultAttributionUrl = "https://www.openstreetmap.org/copyright";

function motionPreference(): boolean {
  try {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

function useReducedMotionPreference() {
  const [reducedMotion, setReducedMotion] = useState(motionPreference);
  useEffect(() => {
    try {
      if (typeof window.matchMedia !== "function") return;
      const media = window.matchMedia("(prefers-reduced-motion: reduce)");
      const update = () => setReducedMotion(media.matches);
      update();
      media.addEventListener?.("change", update);
      return () => media.removeEventListener?.("change", update);
    } catch {
      setReducedMotion(false);
    }
  }, []);
  return reducedMotion;
}

function tileConfiguration() {
  const configuredUrl = import.meta.env.VITE_MAP_TILE_URL?.trim();
  const url = configuredUrl || defaultTileUrl;
  const configuredAttributionText = import.meta.env.VITE_MAP_TILE_ATTRIBUTION_TEXT?.trim();
  const attributionText = configuredAttributionText || defaultAttributionText;
  const configuredAttributionUrl = import.meta.env.VITE_MAP_TILE_ATTRIBUTION_URL?.trim();
  const attributionUrl = configuredAttributionUrl || defaultAttributionUrl;
  try {
    if (configuredUrl && url !== defaultTileUrl && !configuredAttributionText) {
      throw new Error("A custom tile provider requires its own attribution text.");
    }
    const parsedUrl = new URL(url.replace(/\{[^}]+\}/g, "1"));
    if (
      parsedUrl.protocol !== "https:" ||
      parsedUrl.username ||
      parsedUrl.password ||
      !["{z}", "{x}", "{y}"].every((placeholder) => url.includes(placeholder))
    ) {
      throw new Error("Tile URLs must be HTTPS templates containing {z}, {x} and {y}.");
    }
    let attributionHref = "";
    if (configuredAttributionUrl || !configuredUrl || url === defaultTileUrl) {
      const parsedAttributionUrl = new URL(attributionUrl);
      if (
        parsedAttributionUrl.protocol !== "https:" ||
        parsedAttributionUrl.username ||
        parsedAttributionUrl.password
      ) {
        throw new Error("Attribution links must be safe HTTPS URLs.");
      }
      attributionHref = parsedAttributionUrl.toString();
    }
    const attribution = attributionHref
      ? `<a href="${escapeLeafletHtml(attributionHref)}" target="_blank" rel="noopener noreferrer">${escapeLeafletHtml(attributionText)}</a>`
      : escapeLeafletHtml(attributionText);
    return { url, attribution, attributionText, attributionHref, error: "" };
  } catch (error) {
    return {
      url,
      attribution: escapeLeafletHtml(attributionText),
      attributionText,
      attributionHref: "",
      error: error instanceof Error ? error.message : "Map tile configuration is invalid.",
    };
  }
}

function FitLocationBounds({ locations }: { locations: MapLocationItem[] }) {
  const map = useMap();
  const reducedMotion = useReducedMotionPreference();

  useEffect(() => {
    if (!locations.length) return;
    const bounds: LatLngBounds = L.latLngBounds(
      locations.map(({ location }) => [location.latitude, location.longitude]),
    );
    map.fitBounds(bounds, {
      padding: [28, 28],
      maxZoom: locations.length === 1 ? 15 : 14,
      animate: !reducedMotion,
    });
  }, [locations, map, reducedMotion]);

  return null;
}

export type LeafletMapProps = {
  locations: MapLocationItem[];
  onNavigate: (path: string) => void;
  className?: string;
};

export default function LeafletMap({ locations, onNavigate, className = "" }: LeafletMapProps) {
  const [tileError, setTileError] = useState(false);
  const [tileReady, setTileReady] = useState(false);
  const [tileRetryKey, setTileRetryKey] = useState(0);
  const [tileConfig] = useState(tileConfiguration);
  const reducedMotion = useReducedMotionPreference();
  const first = locations[0]?.location;

  if (!first) return null;

  return (
    <section
      aria-label="Attraction map showing verified entrances and general locations"
      className={className}
    >
      {tileConfig.error ? (
        <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">
          The map tile configuration is unavailable. The verified entrance list remains available.
        </p>
      ) : null}
      <div className="map-surface overflow-hidden rounded-2xl border border-stone-200">
        {tileConfig.error ? (
          <div className="grid h-full min-h-72 place-items-center bg-stone-100 px-6 text-center text-sm text-stone-600">
            Map tiles are unavailable. Use the verified entrance list below.
          </div>
        ) : (
          <MapContainer
            aria-label="Map showing attraction locations"
            center={[first.latitude, first.longitude]}
            className="h-full min-h-72 w-full"
            keyboard
            maxZoom={19}
            minZoom={5}
            zoom={12}
            zoomAnimation={!reducedMotion}
            fadeAnimation={!reducedMotion}
            markerZoomAnimation={!reducedMotion}
            scrollWheelZoom={false}
            zoomControl
          >
            <TileLayer
              key={tileRetryKey}
              attribution={tileConfig.attribution}
              eventHandlers={{
                tileerror: () => setTileError(true),
                tileload: () => setTileReady(true),
              }}
              maxZoom={19}
              url={tileConfig.url}
            />
            <FitLocationBounds locations={locations} />
            {locations.map(({ location, attraction }) => {
              const isVerifiedEntrance = location.locationType === "VERIFIED_ENTRANCE";
              const markerTitle = isVerifiedEntrance
                ? `${attraction.name}: ${location.name}`
                : `${attraction.name}: approximate attraction location, entrance not confirmed`;
              return (
                <Marker
                  key={location.id}
                  alt={markerTitle}
                  icon={isVerifiedEntrance ? markerIcon : generalLocationIcon}
                  keyboard
                  position={[location.latitude, location.longitude]}
                  title={markerTitle}
                >
                  <Popup>
                    <div className="min-w-44 space-y-2">
                      <p className="font-semibold text-stone-900">{attraction.name}</p>
                      {isVerifiedEntrance ? (
                        <p className="text-sm text-stone-700">Visitor entrance: {location.name}</p>
                      ) : (
                        <p className="text-sm font-medium text-amber-900">
                          Approximate attraction location – entrance not confirmed.
                        </p>
                      )}
                      <button
                        className="block p-0 text-left text-sm font-semibold text-teal-800 underline underline-offset-2"
                        onClick={() => onNavigate(`/attractions/${attraction.slug}`)}
                        type="button"
                      >
                        View attraction details
                      </button>
                      <a
                        className="block text-sm font-medium text-teal-800 underline underline-offset-2"
                        href={createOsmLocationUrl(location)}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        {isVerifiedEntrance
                          ? "View entrance on OpenStreetMap"
                          : "View approximate point on OpenStreetMap"}
                      </a>
                      {!isVerifiedEntrance ? (
                        <p className="text-xs text-stone-600">
                          Source: {location.source.publisher}.{" "}
                          <a
                            className="font-semibold text-teal-800 underline"
                            href={location.source.url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            View source
                          </a>
                        </p>
                      ) : null}
                    </div>
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>
        )}
      </div>
      {!tileReady && !tileError && !tileConfig.error ? (
        <p className="mt-2 text-sm text-stone-600" role="status">
          Loading map tiles…
        </p>
      ) : null}
      {tileError && !tileConfig.error ? (
        <div
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"
          role="status"
        >
          <span>
            Some map tiles could not be loaded. Verified entrance details remain available below.
          </span>
          <button
            className="rounded-lg border border-amber-800/30 px-3 py-1.5 font-semibold hover:bg-amber-100"
            onClick={() => {
              setTileError(false);
              setTileReady(false);
              setTileRetryKey((key) => key + 1);
            }}
            type="button"
          >
            Retry tiles
          </button>
        </div>
      ) : null}
      <p className="mt-2 text-xs text-stone-500">
        Standard pins show administrator-verified visitor entrances; amber dots show approximate
        attraction locations where an entrance is not confirmed. Map attribution:{" "}
        {tileConfig.attributionHref ? (
          <a
            className="underline underline-offset-2"
            href={tileConfig.attributionHref}
            rel="noopener noreferrer"
            target="_blank"
          >
            {tileConfig.attributionText}
          </a>
        ) : (
          tileConfig.attributionText
        )}
        .
      </p>
    </section>
  );
}
