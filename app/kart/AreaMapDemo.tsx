"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { GeoJSONSource, GeolocatePositionEvent, Map as MlMap } from "maplibre-gl";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { circleRing, ringArea, type LngLat } from "@/lib/geo";
import { PageBar } from "@/lib/client/ui/brand";
import { buttonClass } from "@/lib/client/ui/classes";
import { no } from "@/lib/locale/no";
import { loadMapLibre } from "@/lib/map/maplibre";
import { DEFAULT_CENTER, kartverketStyle } from "@/lib/map/style";

const AREA_SOURCE = "area";

function areaFeature(center: LngLat, radius: number) {
  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Polygon" as const, coordinates: [circleRing(center, radius).map((p) => [...p])] },
  };
}

/**
 * Phase-0 proof: MapLibre + Kartverket tiles render on a phone, the browser
 * gives us a GPS fix, and our geo maths draws a play area around it.
 */
export default function AreaMapDemo() {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [center, setCenter] = useState<LngLat | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [radius, setRadius] = useState(150);
  const [gpsError, setGpsError] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { Map, NavigationControl, GeolocateControl } = await loadMapLibre();
      if (cancelled || !container.current) return;
      const m = new Map({
        container: container.current,
        style: kartverketStyle("topo", true),
        center: DEFAULT_CENTER,
        zoom: 15,
        attributionControl: { compact: true },
      });
      m.addControl(new NavigationControl({ showCompass: false }), "top-right");
      const geo = new GeolocateControl({
        positionOptions: { enableHighAccuracy: true, maximumAge: 0 },
        trackUserLocation: true,
        showAccuracyCircle: true,
      });
      m.addControl(geo, "top-right");
      geo.on("geolocate", (e: GeolocatePositionEvent) => {
        setGpsError(false);
        setAccuracy(e.coords.accuracy);
        setCenter((prev) => prev ?? [e.coords.longitude, e.coords.latitude]);
      });
      geo.on("error", () => setGpsError(true));
      m.on("load", () => {
        m.addSource(AREA_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({
          id: "area-fill",
          type: "fill",
          source: AREA_SOURCE,
          paint: { "fill-color": "#ff7a1a", "fill-opacity": 0.15 },
        });
        m.addLayer({
          id: "area-line",
          type: "line",
          source: AREA_SOURCE,
          paint: { "line-color": "#ff7a1a", "line-width": 5 },
        });
        setReady(true);
        geo.trigger();
      });
      map.current = m;
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !center) return;
    map.current?.getSource<GeoJSONSource>(AREA_SOURCE)?.setData(areaFeature(center, radius));
  }, [ready, center, radius]);

  const area = Math.PI * radius * radius;
  const ringAreaM2 = center ? ringArea(circleRing(center, radius)) : area;

  return (
    <div className="flex h-dvh flex-col">
      <PageBar href="/" back={no.map.back} title={no.map.title} />
      {/* maplibre-gl.css is unlayered and sets .maplibregl-map{position:relative},
          which beats Tailwind's layered utilities — so position a wrapper and
          let the map element just fill it. */}
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          <div ref={container} className="h-full w-full" />
        </div>
      </div>
      <div className="bg-ink-2 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-xl">
          <label className="block">
            <span className="font-display flex items-baseline justify-between text-2xl font-extrabold">
              <span>{no.map.radius(radius)}</span>
              <span className="text-lg font-bold text-txt-dim">{no.map.area(ringAreaM2)}</span>
            </span>
            <input
              type="range"
              min={50}
              max={400}
              step={10}
              value={radius}
              onChange={(e) => setRadius(Number(e.target.value))}
              className="mt-1 h-12 w-full cursor-pointer accent-skog"
            />
          </label>
          {accuracy !== null ? (
            <p className={`font-semibold ${accuracy <= 15 ? "text-ok-text" : accuracy <= 30 ? "text-warn-text" : "text-danger-text"}`}>
              {no.map.accuracy(accuracy)}
            </p>
          ) : (
            !gpsError && <p className="text-txt-dim">{no.map.hint}</p>
          )}
          {gpsError && <p className="rounded-xl bg-danger px-3.5 py-2.5 font-semibold text-white">{no.map.noGps}</p>}
          <Link href="/ny" className={buttonClass("primary", "lg", "mt-3 w-full")}>
            {no.map.makeSession}
          </Link>
        </div>
      </div>
    </div>
  );
}
