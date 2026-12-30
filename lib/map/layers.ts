import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { Feature } from "geojson";

import type { SessionGeo } from "@/lib/client/api";

// «Turkart» (ADR-042): orange boundary with a white casing, hatched forbidden zones, control
// flags for posts and a double circle for the assembly point. Shared session layers (area, forbidden zones, assembly point) for the player
// view and the teacher panel.

const EMPTY = { type: "FeatureCollection" as const, features: [] };

export function addSessionLayers(m: MlMap, geo: SessionGeo) {
  addMarks(m);
  m.addSource("area", { type: "geojson", data: { type: "Feature", properties: {}, geometry: geo.boundary } });
  m.addLayer({ id: "area-casing", type: "line", source: "area", layout: { "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 9 } });
  m.addLayer({ id: "area-line", type: "line", source: "area", layout: { "line-join": "round" }, paint: { "line-color": "#ff7a1a", "line-width": 5 } });
  m.addSource("forbidden", {
    type: "geojson",
    data: geo.forbidden ? { type: "Feature", properties: {}, geometry: geo.forbidden } : EMPTY,
  });
  m.addLayer({ id: "forbidden-fill", type: "fill", source: "forbidden", paint: { "fill-color": "#c81e1e", "fill-opacity": 0.22 } });
  m.addLayer({ id: "forbidden-hatch", type: "fill", source: "forbidden", paint: { "fill-pattern": "hatch" } });
  m.addLayer({ id: "forbidden-line", type: "line", source: "forbidden", paint: { "line-color": "#c81e1e", "line-width": 3 } });
  m.addSource("assembly", {
    type: "geojson",
    data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [geo.assembly.lng, geo.assembly.lat] } },
  });
  m.addLayer({ id: "assembly", type: "symbol", source: "assembly", layout: { "icon-image": "assembly", "icon-allow-overlap": true, "icon-ignore-placement": true } });
}

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const INK = "#10251d";

/** The map symbols, drawn once per map at 2x. Exported so previews can reuse them. */
export function addMarks(m: MlMap) {
  const add = (id: string, size: number, draw: (c: Ctx) => void) => {
    if (m.hasImage(id)) return;
    const el = document.createElement("canvas");
    el.width = el.height = size * 2;
    const c = el.getContext("2d");
    if (!c) return;
    c.scale(2, 2);
    draw(c);
    m.addImage(id, c.getImageData(0, 0, size * 2, size * 2), { pixelRatio: 2 });
  };
  const disc = (c: Ctx, at: number, r: number, fill: string, stroke: string, w: number) => {
    c.beginPath();
    c.arc(at, at, r, 0, TAU);
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = stroke;
    c.lineWidth = w;
    c.stroke();
  };
  const flag = (c: Ctx, at: number, h: number, colour: string) => {
    c.fillStyle = "#ffffff";
    c.fillRect(at - h, at - h, h * 2, h * 2);
    c.beginPath();
    c.moveTo(at + h, at - h);
    c.lineTo(at + h, at + h);
    c.lineTo(at - h, at + h);
    c.closePath();
    c.fillStyle = colour;
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 1.5;
    c.strokeRect(at - h, at - h, h * 2, h * 2);
  };
  const post = (id: string, fill: string, ring: string, colour: string) =>
    add(id, 44, (c) => {
      disc(c, 22, 18, fill, ring, 3.5);
      flag(c, 22, 8, colour);
    });
  post("post", "#ffffff", "#ff7a1a", "#ff7a1a");
  post("post-golden", "#ffd24a", "#ff7a1a", "#ff7a1a");
  post("post-taken", "#ffffff", "#4a6056", "#9aaba2");
  post("post-active", "#ffffff", INK, "#ff7a1a");
  add("post-flash", 44, (c) => {
    disc(c, 22, 18, "#ffd24a", INK, 3);
    c.beginPath();
    for (const [x, y] of [[24, 9], [14, 24], [21, 24], [19.5, 35], [30, 19], [23, 19]]) c.lineTo(x, y);
    c.closePath();
    c.fillStyle = INK;
    c.fill();
  });
  add("assembly", 40, (c) => {
    disc(c, 20, 16, "#ffffff", INK, 3);
    disc(c, 20, 9.5, "#ffffff", INK, 2.5);
  });
  add("me", 60, (c) => {
    disc(c, 30, 12, INK, "#ffffff", 3.5);
  });
  add("me-heading", 60, (c) => {
    c.beginPath();
    c.moveTo(30, 1);
    c.lineTo(41, 22);
    c.lineTo(19, 22);
    c.closePath();
    c.fillStyle = INK;
    c.fill();
    c.strokeStyle = "#ffffff";
    c.lineWidth = 1.5;
    c.stroke();
    disc(c, 30, 12, INK, "#ffffff", 3.5);
  });
  add("hatch", 16, (c) => {
    c.strokeStyle = "#c81e1e";
    c.lineWidth = 2.5;
    for (const d of [-16, 0, 16]) {
      c.beginPath();
      c.moveTo(d - 2, 18);
      c.lineTo(d + 18, -2);
      c.stroke();
    }
  });
}

/** Me: a dark dot, with an arrow in the direction I last moved. */
export function addMeLayer(m: MlMap) {
  m.addSource("me", { type: "geojson", data: EMPTY });
  m.addLayer({
    id: "me-dot",
    type: "symbol",
    source: "me",
    layout: {
      "icon-image": ["case", ["has", "deg"], "me-heading", "me"],
      "icon-rotate": ["coalesce", ["get", "deg"], 0],
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  });
}

export function setMe(m: MlMap, lng: number, lat: number, deg: number | null = null) {
  m.getSource<GeoJSONSource>("me")?.setData({
    type: "Feature",
    properties: deg === null ? {} : { deg },
    geometry: { type: "Point", coordinates: [lng, lat] },
  });
}

export function boundsOf(geo: SessionGeo): [[number, number], [number, number]] {
  const ring = geo.boundary.coordinates[0];
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/** Postjakt posts (PLAN §3.1). Control flags with their value; the post being claimed gets a dark ring. */
export function addPostsLayer(m: MlMap, beforeId?: string) {
  m.addSource("posts", { type: "geojson", data: EMPTY });
  m.addLayer(
    {
      id: "posts-dot",
      type: "symbol",
      source: "posts",
      layout: {
        "icon-image": [
          "case",
          ["to-boolean", ["get", "claimed"]], "post-taken",
          ["==", ["get", "kind"], "golden"], "post-golden",
          ["to-boolean", ["get", "flash"]], "post-flash",
          ["to-boolean", ["get", "active"]], "post-active",
          "post",
        ],
        // The value is readable on the map: far posts are worth more.
        "text-field": ["case", ["to-boolean", ["get", "claimed"]], "", ["concat", ["to-string", ["get", "value"]], " p"]],
        "text-size": 14,
        "text-offset": [0, 2.1],
        "icon-allow-overlap": true,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "icon-ignore-placement": true,
      },
      paint: { "text-color": INK, "text-halo-color": "#ffffff", "text-halo-width": 2.5 },
    },
    beforeId,
  );
}

export function setPosts(
  m: MlMap,
  posts: { id: string; pos: { lat: number; lng: number }; value: number; kind: string; claimed_by?: string | null; flash?: boolean }[],
  activeId?: string | null,
) {
  m.getSource<GeoJSONSource>("posts")?.setData({
    type: "FeatureCollection",
    features: posts.map((p) => ({
      type: "Feature",
      properties: { id: p.id, value: p.value, kind: p.kind, active: p.id === activeId, claimed: !!p.claimed_by, flash: p.kind === "flash" || p.flash === true },
      geometry: { type: "Point", coordinates: [p.pos.lng, p.pos.lat] },
    })),
  });
}

/** Smittejakt radar for hunters: last pinged prey positions, fading with age. */
export function addRadarLayer(m: MlMap) {
  m.addSource("radar", { type: "geojson", data: EMPTY });
  m.addLayer({
    id: "radar-ring",
    type: "circle",
    source: "radar",
    paint: {
      "circle-radius": 16,
      "circle-color": "#1259c3",
      "circle-opacity": ["interpolate", ["linear"], ["get", "age"], 0, 0.35, 30, 0.05],
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1,
      "circle-stroke-opacity": ["interpolate", ["linear"], ["get", "age"], 0, 0.9, 30, 0.2],
    },
  });
  m.addLayer({
    id: "radar-dot",
    type: "circle",
    source: "radar",
    paint: {
      "circle-radius": 6,
      "circle-color": "#1259c3",
      "circle-opacity": ["interpolate", ["linear"], ["get", "age"], 0, 1, 30, 0.3],
    },
  });
}

export function setRadar(m: MlMap, pings: { pos: { lat: number; lng: number }; age_s: number }[]) {
  m.getSource<GeoJSONSource>("radar")?.setData({
    type: "FeatureCollection",
    features: pings.map((p) => ({
      type: "Feature",
      properties: { age: p.age_s },
      geometry: { type: "Point", coordinates: [p.pos.lng, p.pos.lat] },
    })),
  });
}

/** Gjemsel (0023): the hunters' «pling» circles. Never an exact position: the server centres them on a shifted point. */
export function addPlingLayer(m: MlMap) {
  m.addSource("pling", { type: "geojson", data: EMPTY });
  m.addLayer({ id: "pling-fill", type: "fill", source: "pling", paint: { "fill-color": "#b80f78", "fill-opacity": 0.18 } });
  m.addLayer({ id: "pling-line", type: "line", source: "pling", paint: { "line-color": "#b80f78", "line-width": 3, "line-dasharray": [2, 1.5] } });
}

export function setPlings(m: MlMap, plings: { pos: { lat: number; lng: number }; r_m: number }[]) {
  m.getSource<GeoJSONSource>("pling")?.setData({
    type: "FeatureCollection",
    features: plings.map((p) => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [circleRing(p.pos, p.r_m)] },
    })),
  });
}

/**
 * 0024: prey/hiders whose phone went silent (locked screen): the exact last position, for hunters only.
 * Solid dots with a white ring and an age label, unlike the dashed pling circles (a shifted, vague area).
 */
export function addRevealedLayer(m: MlMap) {
  m.addSource("revealed", { type: "geojson", data: EMPTY });
  m.addLayer({
    id: "revealed-halo",
    type: "circle",
    source: "revealed",
    paint: { "circle-radius": 20, "circle-color": "#1259c3", "circle-opacity": 0.25 },
  });
  m.addLayer({
    id: "revealed-dot",
    type: "circle",
    source: "revealed",
    paint: { "circle-radius": 9, "circle-color": "#1259c3", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
  });
  m.addLayer({
    id: "revealed-label",
    type: "symbol",
    source: "revealed",
    layout: { "text-field": ["get", "label"], "text-size": 13, "text-offset": [0, 1.9], "text-allow-overlap": true },
    paint: { "text-color": "#10251d", "text-halo-color": "#ffffff", "text-halo-width": 2.5 },
  });
}

export function setRevealed(m: MlMap, items: { pos: { lat: number; lng: number }; label: string }[]) {
  m.getSource<GeoJSONSource>("revealed")?.setData({
    type: "FeatureCollection",
    features: items.map((r) => ({
      type: "Feature",
      properties: { label: r.label },
      geometry: { type: "Point", coordinates: [r.pos.lng, r.pos.lat] },
    })),
  });
}

/** A circle as a 64-gon ring (lng/lat), local flat-earth — fine at school-yard scale. */
export function circleRing(c: { lat: number; lng: number }, rM: number, n = 64): [number, number][] {
  const dLat = rM / 111320;
  const dLng = rM / (111320 * Math.cos((c.lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    ring.push([c.lng + dLng * Math.sin(a), c.lat + dLat * Math.cos(a)]);
  }
  return ring;
}

/** Krympende sone: everything outside the circle is tinted pink, the next circle dashed. */
export function addZoneLayer(m: MlMap) {
  m.addSource("zone", { type: "geojson", data: EMPTY });
  // Under the forbidden zones and the assembly point: safety stays on top (CLAUDE.md rule 4).
  const before = m.getLayer("forbidden-fill") ? "forbidden-fill" : undefined;
  m.addLayer({
    id: "zone-outside",
    type: "fill",
    source: "zone",
    filter: ["==", ["get", "kind"], "outside"],
    paint: { "fill-color": "#b80f78", "fill-opacity": 0.2 },
  }, before);
  m.addLayer({
    id: "zone-line",
    type: "line",
    source: "zone",
    filter: ["==", ["get", "kind"], "now"],
    paint: { "line-color": "#b80f78", "line-width": 6 },
  }, before);
  m.addLayer({
    id: "zone-next",
    type: "line",
    source: "zone",
    filter: ["==", ["get", "kind"], "next"],
    paint: { "line-color": "#b80f78", "line-width": 3, "line-dasharray": [2, 2] },
  }, before);
}

export function setZone(m: MlMap, z: { c: { lat: number; lng: number }; r: number; nextR: number | null } | null) {
  const src = m.getSource<GeoJSONSource>("zone");
  if (!src) return;
  if (!z) {
    src.setData(EMPTY);
    return;
  }
  const ring = circleRing(z.c, z.r);
  // World-ish box with the circle as a hole (reverse winding for the hole).
  const box: [number, number][] = [
    [z.c.lng - 1, z.c.lat - 1], [z.c.lng + 1, z.c.lat - 1], [z.c.lng + 1, z.c.lat + 1], [z.c.lng - 1, z.c.lat + 1], [z.c.lng - 1, z.c.lat - 1],
  ];
  const features: Feature[] = [
    { type: "Feature", properties: { kind: "outside" }, geometry: { type: "Polygon", coordinates: [box, [...ring].reverse()] } },
    { type: "Feature", properties: { kind: "now" }, geometry: { type: "LineString", coordinates: ring } },
  ];
  if (z.nextR !== null) {
    features.push({ type: "Feature", properties: { kind: "next" }, geometry: { type: "LineString", coordinates: circleRing(z.c, z.nextR) } });
  }
  src.setData({ type: "FeatureCollection", features });
}

/** Event target (0007): the sprint point as a gold ring of its reach radius + a dot. */
export function addEventLayer(m: MlMap) {
  m.addSource("event", { type: "geojson", data: EMPTY });
  m.addLayer({
    id: "event-reach",
    type: "fill",
    source: "event",
    filter: ["==", ["get", "kind"], "reach"],
    paint: { "fill-color": "#ffd24a", "fill-opacity": 0.3 },
  });
  m.addLayer({
    id: "event-ring",
    type: "line",
    source: "event",
    filter: ["==", ["get", "kind"], "reach"],
    paint: { "line-color": "#ffd24a", "line-width": 3 },
  });
  m.addLayer({
    id: "event-dot",
    type: "circle",
    source: "event",
    filter: ["==", ["get", "kind"], "dot"],
    paint: { "circle-radius": 9, "circle-color": "#ffd24a", "circle-stroke-color": "#10251d", "circle-stroke-width": 3 },
  });
  // Radar power-up: every opponent for a few seconds.
  m.addLayer({
    id: "event-live",
    type: "circle",
    source: "event",
    filter: ["==", ["get", "kind"], "live"],
    paint: { "circle-radius": 8, "circle-color": "#b80f78", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 },
  });
}

export function setEvent(m: MlMap, target: { lat: number; lng: number } | null, reachM: number, live: { lat: number; lng: number }[] = []) {
  const src = m.getSource<GeoJSONSource>("event");
  if (!src) return;
  const features: Feature[] = live.map((p) => ({
    type: "Feature",
    properties: { kind: "live" },
    geometry: { type: "Point", coordinates: [p.lng, p.lat] },
  }));
  if (target) {
    features.push(
      { type: "Feature", properties: { kind: "reach" }, geometry: { type: "Polygon", coordinates: [circleRing(target, reachM)] } },
      { type: "Feature", properties: { kind: "dot" }, geometry: { type: "Point", coordinates: [target.lng, target.lat] } },
    );
  }
  src.setData({ type: "FeatureCollection", features });
}

// ───────────────────────── 0009 (fase 5): teams ─────────────────────────

type Pt = { lat: number; lng: number };
const NEUTRAL = "#5f7268";

/**
 * Team objectives + teammates: flags (owner colour, capture ring tinted by
 * whoever is taking it), the hill (holder colour), teammates (my team colour,
 * initials) and quick-message markers. Under the safety layers (rule 4).
 */
export function addTeamLayer(m: MlMap) {
  m.addSource("team", { type: "geojson", data: EMPTY });
  const before = m.getLayer("forbidden-fill") ? "forbidden-fill" : undefined;
  m.addLayer({
    id: "team-area",
    type: "fill",
    source: "team",
    filter: ["==", ["get", "kind"], "area"],
    paint: { "fill-color": ["get", "color"], "fill-opacity": ["case", ["to-boolean", ["get", "taking"]], 0.4, 0.22] },
  }, before);
  m.addLayer({
    id: "team-area-line",
    type: "line",
    source: "team",
    filter: ["all", ["==", ["get", "kind"], "area"], ["!", ["to-boolean", ["get", "taking"]]]],
    paint: { "line-color": ["get", "line"], "line-width": 3 },
  }, before);
  // Someone is taking the flag: a dashed ring in the taker's colour.
  m.addLayer({
    id: "team-area-taking",
    type: "line",
    source: "team",
    filter: ["all", ["==", ["get", "kind"], "area"], ["to-boolean", ["get", "taking"]]],
    paint: { "line-color": ["get", "line"], "line-width": 5, "line-dasharray": [1.5, 1] },
  }, before);
  // Map fonts have no emoji: a coloured pin + a text label instead.
  m.addLayer({
    id: "team-flag",
    type: "circle",
    source: "team",
    filter: ["==", ["get", "kind"], "flag"],
    paint: { "circle-radius": 9, "circle-color": ["get", "color"], "circle-stroke-color": "#10251d", "circle-stroke-width": 3 },
  });
  m.addLayer({
    id: "team-flag-label",
    type: "symbol",
    source: "team",
    filter: ["==", ["get", "kind"], "flag"],
    layout: { "text-field": ["get", "label"], "text-size": 13, "text-offset": [0, -1.6], "text-allow-overlap": true },
    paint: { "text-color": "#10251d", "text-halo-color": "#ffffff", "text-halo-width": 2.5 },
  });
  m.addLayer({
    id: "team-mate",
    type: "circle",
    source: "team",
    filter: ["==", ["get", "kind"], "mate"],
    paint: { "circle-radius": 7, "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 },
  });
  m.addLayer({
    id: "team-mate-label",
    type: "symbol",
    source: "team",
    filter: ["any", ["==", ["get", "kind"], "mate"], ["==", ["get", "kind"], "msg"]],
    layout: { "text-field": ["get", "label"], "text-size": 12, "text-offset": [0, 1.4], "text-allow-overlap": true },
    paint: { "text-color": "#10251d", "text-halo-color": "#ffffff", "text-halo-width": 2.5 },
  });
  m.addLayer({
    id: "team-msg",
    type: "circle",
    source: "team",
    filter: ["==", ["get", "kind"], "msg"],
    paint: { "circle-radius": 14, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 4 },
  });
}

export interface TeamMapData {
  colorOf: (n: number | null | undefined) => string;
  flags?: { n: number; pos: Pt; owner: number | null; cap: number | null }[] | null;
  flagR?: number;
  hill?: { pos: Pt; r: number; holder: number | null } | null;
  mates?: { nickname: string; pos: Pt }[];
  mateColor?: string;
  msgs?: { label: string; pos: Pt | null }[];
  /** 0013 Stafett: the base ring and the course; `target` = my post (0-based), "base", or null. */
  relay?: { base: Pt; r: number; posts: { n: number; pos: Pt }[]; target?: number | "base" | null } | null;
}

export function setTeam(m: MlMap, d: TeamMapData | null) {
  const src = m.getSource<GeoJSONSource>("team");
  if (!src) return;
  if (!d) {
    src.setData(EMPTY);
    return;
  }
  const features: Feature[] = [];
  for (const f of d.flags ?? []) {
    const color = f.owner ? d.colorOf(f.owner) : NEUTRAL;
    features.push(
      {
        type: "Feature",
        properties: { kind: "area", color, line: f.cap ? d.colorOf(f.cap) : color, taking: !!f.cap },
        geometry: { type: "Polygon", coordinates: [circleRing(f.pos, d.flagR ?? 15)] },
      },
      { type: "Feature", properties: { kind: "flag", label: `Flagg ${f.n}`, color }, geometry: { type: "Point", coordinates: [f.pos.lng, f.pos.lat] } },
    );
  }
  if (d.hill) {
    const color = d.hill.holder ? d.colorOf(d.hill.holder) : NEUTRAL;
    features.push(
      { type: "Feature", properties: { kind: "area", color, line: color, taking: false }, geometry: { type: "Polygon", coordinates: [circleRing(d.hill.pos, d.hill.r)] } },
      { type: "Feature", properties: { kind: "flag", label: "Haugen", color }, geometry: { type: "Point", coordinates: [d.hill.pos.lng, d.hill.pos.lat] } },
    );
  }
  if (d.relay) {
    const gold = "#ff7a1a";
    const baseColor = d.relay.target === "base" ? gold : NEUTRAL;
    features.push(
      { type: "Feature", properties: { kind: "area", color: baseColor, line: baseColor, taking: false }, geometry: { type: "Polygon", coordinates: [circleRing(d.relay.base, d.relay.r)] } },
      { type: "Feature", properties: { kind: "flag", label: "Veksling", color: baseColor }, geometry: { type: "Point", coordinates: [d.relay.base.lng, d.relay.base.lat] } },
    );
    for (const p of d.relay.posts) {
      const on = d.relay.target === p.n;
      features.push({
        type: "Feature",
        properties: { kind: "flag", label: `Post ${p.n + 1}`, color: on ? gold : NEUTRAL },
        geometry: { type: "Point", coordinates: [p.pos.lng, p.pos.lat] },
      });
    }
  }
  // 0013: a big team (e.g. everybody waiting at the relay base) gets dots without name tags.
  const named = (d.mates ?? []).length <= 8;
  for (const mt of d.mates ?? []) {
    features.push({
      type: "Feature",
      properties: { kind: "mate", color: d.mateColor ?? NEUTRAL, label: named ? mt.nickname.slice(0, 10) : "" },
      geometry: { type: "Point", coordinates: [mt.pos.lng, mt.pos.lat] },
    });
  }
  for (const msg of d.msgs ?? []) {
    if (!msg.pos) continue;
    features.push({
      type: "Feature",
      properties: { kind: "msg", color: d.mateColor ?? NEUTRAL, label: msg.label },
      geometry: { type: "Point", coordinates: [msg.pos.lng, msg.pos.lat] },
    });
  }
  src.setData({ type: "FeatureCollection", features });
}
