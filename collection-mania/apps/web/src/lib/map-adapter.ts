"use client";

import maplibregl, { type StyleSpecification } from "maplibre-gl";

export interface MapMarkerData {
  id: string;
  collectionId: string;
  title: string;
  subtitle: string;
  latitude: number;
  longitude: number;
  isVisited: boolean;
  isCollected: boolean;
  isExcluded: boolean;
  visitCount: number;
  highlighted?: boolean;
}

export interface MapMountOptions {
  initialCenter?: [number, number]; // [lng, lat]
  initialZoom?: number;
}

/**
 * Replaceable Map Provider Adapter interface (Spec v1.2 §10.2, AGENTS.md Phase 2).
 * Keeps MapLibre GL JS isolated to the Web adapter layer; Domain/Core never imports maplibre-gl.
 */
export interface MapProviderAdapter {
  mount(container: HTMLElement, options?: MapMountOptions): boolean;
  setMarkers(
    markers: readonly MapMarkerData[],
    onSelect: (marker: MapMarkerData) => void
  ): void;
  focusPoint(latitude: number, longitude: number, zoom?: number): void;
  fitToMarkers(markers: readonly MapMarkerData[]): void;
  destroy(): void;
}

const OSM_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors"
    }
  },
  layers: [
    {
      id: "osm-tiles",
      type: "raster",
      source: "osm",
      minzoom: 0,
      maxzoom: 19
    }
  ]
};

function createMarkerElement(
  marker: MapMarkerData,
  onSelect: (marker: MapMarkerData) => void
): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("data-testid", `map-marker-${marker.id}`);
  el.setAttribute("aria-label", marker.title);
  el.title = `${marker.title}（${marker.subtitle}）`;

  const bgClass = marker.isVisited
    ? "bg-emerald-600 border-white text-white"
    : marker.isCollected
      ? "bg-amber-500 border-white text-white"
      : marker.isExcluded
        ? "bg-slate-400 border-white text-white"
        : "bg-indigo-600 border-white text-white";

  const ringClass = marker.highlighted
    ? "ring-4 ring-rose-500 scale-125 z-20"
    : "hover:scale-110";

  el.className = `flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 text-[11px] font-bold shadow-md transition ${bgClass} ${ringClass}`;
  el.textContent = marker.isVisited ? "✓" : marker.isCollected ? "★" : "•";

  el.addEventListener("click", (ev) => {
    ev.stopPropagation();
    onSelect(marker);
  });

  return el;
}

export class MapLibreMapAdapter implements MapProviderAdapter {
  private map: maplibregl.Map | null = null;
  private activeMarkers: maplibregl.Marker[] = [];

  mount(container: HTMLElement, options: MapMountOptions = {}): boolean {
    try {
      const map = new maplibregl.Map({
        container,
        style: OSM_RASTER_STYLE,
        center: options.initialCenter ?? [135.5, 34.5],
        zoom: options.initialZoom ?? 4,
        attributionControl: { compact: false }
      });

      map.addControl(new maplibregl.NavigationControl(), "top-right");
      // Tile failures when offline must never throw unhandled errors
      map.on("error", () => {});

      this.map = map;
      return true;
    } catch {
      this.map = null;
      return false;
    }
  }

  setMarkers(
    markers: readonly MapMarkerData[],
    onSelect: (marker: MapMarkerData) => void
  ): void {
    for (const existing of this.activeMarkers) {
      existing.remove();
    }
    this.activeMarkers = [];

    if (!this.map) {
      return;
    }

    for (const item of markers) {
      const el = createMarkerElement(item, onSelect);
      const mlMarker = new maplibregl.Marker({ element: el })
        .setLngLat([item.longitude, item.latitude])
        .addTo(this.map);
      this.activeMarkers.push(mlMarker);
    }
  }

  focusPoint(latitude: number, longitude: number, zoom = 13): void {
    if (!this.map) {
      return;
    }
    this.map.flyTo({
      center: [longitude, latitude],
      zoom,
      essential: true
    });
  }

  fitToMarkers(markers: readonly MapMarkerData[]): void {
    if (!this.map || markers.length === 0) {
      return;
    }

    if (markers.length === 1) {
      const only = markers[0]!;
      this.map.jumpTo({
        center: [only.longitude, only.latitude],
        zoom: 12
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    for (const m of markers) {
      bounds.extend([m.longitude, m.latitude]);
    }
    this.map.fitBounds(bounds, { padding: 48, maxZoom: 13, duration: 0 });
  }

  destroy(): void {
    for (const existing of this.activeMarkers) {
      existing.remove();
    }
    this.activeMarkers = [];
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }
}

export function createMapAdapter(): MapProviderAdapter {
  return new MapLibreMapAdapter();
}
