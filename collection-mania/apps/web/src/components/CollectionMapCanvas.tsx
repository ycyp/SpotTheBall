"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import {
  createMapAdapter,
  type MapMarkerData,
  type MapProviderAdapter
} from "@/lib/map-adapter";

interface CollectionMapCanvasProps {
  markers: readonly MapMarkerData[];
  focusPoint?: { latitude: number; longitude: number } | null;
  onSelectMarker: (marker: MapMarkerData) => void;
  attributionText: string;
}

export function CollectionMapCanvas({
  markers,
  focusPoint,
  onSelectMarker,
  attributionText
}: CollectionMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<MapProviderAdapter | null>(null);
  const onSelectRef = useRef(onSelectMarker);
  onSelectRef.current = onSelectMarker;

  const [mapReady, setMapReady] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const adapter = createMapAdapter();
    const ok = adapter.mount(el);
    if (ok) {
      adapterRef.current = adapter;
      setMapReady(true);
      setFallbackMode(false);
    } else {
      setFallbackMode(true);
    }

    return () => {
      adapter.destroy();
      adapterRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter || !mapReady) {
      return;
    }
    adapter.setMarkers(markers, (marker) => onSelectRef.current(marker));
    if (focusPoint) {
      adapter.focusPoint(focusPoint.latitude, focusPoint.longitude, 13);
    } else if (markers.length > 0) {
      adapter.fitToMarkers(markers);
    }
  }, [markers, focusPoint, mapReady]);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="relative h-[380px] w-full bg-slate-100">
        <div
          ref={containerRef}
          data-testid="maplibre-canvas"
          className="h-full w-full"
        />

        {fallbackMode ? (
          <div
            data-testid="map-fallback-overlay"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-100/95 p-6 text-center text-sm text-slate-600"
          >
            <p className="font-semibold text-slate-800">
              WebGL 地圖暫時無法初始化（可使用下方座標項目列表直接瀏覽）
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {markers.map((marker) => (
                <button
                  key={marker.id}
                  type="button"
                  data-testid={`map-marker-${marker.id}`}
                  onClick={() => onSelectMarker(marker)}
                  className="rounded-full bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  {marker.title}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div
        data-testid="map-attribution"
        className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500"
      >
        {attributionText}
      </div>
    </div>
  );
}
