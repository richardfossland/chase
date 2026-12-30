"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { GeoJSONSource, GeolocateControl, Map as MlMap, Marker } from "maplibre-gl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError, api, type LibArea, type LibPlan, type Library } from "@/lib/client/api";
import { Button, Chip, cx } from "@/lib/client/ui";
import { MapThumb, Skjerm, type MapScene } from "@/lib/client/ui/brand";
import { ROUND_KINDS, kindOf, planOf } from "@/lib/client/visibleModes";
import { addMarks } from "@/lib/map/layers";
import {
  IconBan,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCircle,
  IconFlag,
  IconPencil,
  IconRepeat,
  IconShape,
  IconUndo,
  IconX,
} from "@/lib/client/ui/icons";
import { planSummary } from "@/lib/client/planSummary";
import { identity } from "@/lib/client/identity";
import {
  circleRing,
  closeRing,
  pointInRing,
  ringArea,
  ringCenter,
  ringSelfIntersects,
  signedDistanceToRing,
  type LngLat,
} from "@/lib/geo";
import { no } from "@/lib/locale/no";
import { TEMPLATES, normPlan, planTotalS, type Plan, type TemplateId } from "@/lib/rules/game";
import { POSTS_MAX, fixedPostsOk, newPostCode, type FixedPost } from "@/lib/rules/library";
import type { StarterPack } from "@/lib/starter";
import { loadMapLibre } from "@/lib/map/maplibre";
import { clampBots, DEMO_DEFAULT_BOTS, DEMO_MAX_BOTS, DEMO_MIN_BOTS, startDemoBots } from "@/lib/client/demoBots";
import { DEFAULT_CENTER, kartverketStyle } from "@/lib/map/style";

import { ASSEMBLY_SVG } from "./icons";
import { Note, SheetFooter, field, tile } from "./parts";
import { PostsEditor } from "./PostsEditor";
import { RoundsStep } from "./RoundsStep";

const t = no.wizard;

type Step = "start" | "area" | "ready";
type AreaMode = "circle" | "draw";
type DrawTarget = "area" | "forbidden" | null;

// enkel start (B): Velg økt → Område → Klar (rounds are «Tilpass» on Klar).
const STEPS: Step[] = ["start", "area", "ready"];
const ORDER: Step[] = STEPS;
const WARN_MAX_M2 = 500_000;
const WARN_MIN_M2 = 3_000;
const HARD_MIN_M2 = 500;
const HARD_MAX_M2 = 5_000_000;
const ASSEMBLY_MAX_M = 200;

type Feature = {
  type: "Feature";
  properties: Record<string, never>;
  geometry: { type: "Polygon"; coordinates: number[][][] } | { type: "LineString"; coordinates: number[][] };
};
type FeatureCollection = { type: "FeatureCollection"; features: Feature[] };

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

function polygonFeature(ring: LngLat[]): Feature {
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [closeRing(ring).map((p) => [...p])] },
  };
}

/** Default assembly point: inside the area and ≥ 30 m from every blocked area if possible. */
function defaultAssembly(area: LngLat[], forbidden: LngLat[][], besideCentre = false): LngLat {
  const c = ringCenter(area);
  // In a circle the centre has the drag handle, so the møteplass starts beside it (south-west).
  const sw = area[Math.floor(area.length * 0.62)];
  const candidates: LngLat[] = besideCentre ? [[c[0] + (sw[0] - c[0]) * 0.45, c[1] + (sw[1] - c[1]) * 0.45], c] : [c];
  for (const f of [0.5, 0.75]) {
    for (const v of area) candidates.push([c[0] + (v[0] - c[0]) * f, c[1] + (v[1] - c[1]) * f]);
  }
  const clear = (p: LngLat) => forbidden.every((z) => signedDistanceToRing(p, z) >= 30);
  return candidates.find((p) => pointInRing(p, area) && clear(p)) ?? candidates.find((p) => pointInRing(p, area)) ?? area[0];
}

function errorText(code: string): string {
  return (t.errors as Record<string, string>)[code] ?? (no.demo.errors as Record<string, string>)[code] ?? t.errors.default;
}

const SESSION_CARDS: { id: Extract<TemplateId, "postjakt" | "smittejakt" | "gjemsel">; scene: MapScene }[] = [
  { id: "postjakt", scene: "posts" },
  { id: "smittejakt", scene: "tag" },
  { id: "gjemsel", scene: "hide" },
];

const MORE_KINDS = ROUND_KINDS.filter((k) => !["posts", "convert", "hide"].includes(k));

const hasContent = (lib: Library | null) => !!lib && (lib.areas.length > 0 || lib.plans.length > 0);

/**
 * Teacher onboarding (PLAN §2.1, enkel start) in three steps: Velg økt (three ready
 * sessions + «Samme som sist» when the library has something), Område (area, møteplass
 * and sperrede områder on the map) and Klar (safety, with the rounds under «Tilpass»),
 * then create then lobby. The drawing tool is our own: tap to add
 * a corner, drag a corner marker to move it (native MapLibre draggable markers).
 */
export default function Wizard() {
  const router = useRouter();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const ml = useRef<Awaited<ReturnType<typeof loadMapLibre>> | null>(null);
  const geoCtl = useRef<GeolocateControl | null>(null);
  const vertexMarkers = useRef<Marker[]>([]);
  const assemblyMarker = useRef<Marker | null>(null);
  const centreMarker = useRef<Marker | null>(null);
  const sheetEl = useRef<HTMLDivElement | null>(null);
  /** The teacher (or a saved area) placed the møteplass: stop auto-placing it. */
  const assemblyPinned = useRef(false);
  /** The area was adjusted: an opplegg no longer resizes the circle. */
  const areaTouched = useRef(false);

  const [ready, setReady] = useState(false);
  const [booted, setBooted] = useState(false);
  const [step, setStep] = useState<Step>("start");
  const [teacherKey, setTeacherKey] = useState<string | null>(null);

  const [me, setMe] = useState<LngLat | null>(null);
  const [gpsState, setGpsState] = useState<"locating" | "ok" | "error">("locating");

  const [areaMode, setAreaMode] = useState<AreaMode>("circle");
  const [circleCentre, setCircleCentre] = useState<LngLat | null>(null);
  const [radius, setRadius] = useState(120);
  const [drawnArea, setDrawnArea] = useState<LngLat[] | null>(null);

  const [drawTarget, setDrawTarget] = useState<DrawTarget>(null);
  const [draft, setDraft] = useState<LngLat[]>([]);
  const [draftError, setDraftError] = useState<string | null>(null);

  const [forbidden, setForbidden] = useState<LngLat[][]>([]);
  const [assembly, setAssembly] = useState<LngLat | null>(null);

  // 0016: the teacher's fixed posts for this place (placed on the map in the area step).
  const [fixedPosts, setFixedPostsRaw] = useState<FixedPost[]>([]);
  const [placing, setPlacing] = useState(false);
  const [postsSaveError, setPostsSaveError] = useState<string | null>(null);
  // The library area this one was loaded from / first saved as: «Lagre og skriv ut» updates it instead of making a copy each time.
  const savedAreaId = useRef<string | null>(null);
  const [postsAreaName, setPostsAreaName] = useState<string>(no.wizard.fixedPosts.areaNameDefault);
  const postMarkers = useRef<Marker[]>([]);
  const setFixedPosts = useCallback((next: FixedPost[]) => {
    // QR posts get a stable code the moment they are marked, so printed cards stay valid.
    const taken = new Set(next.flatMap((p) => (p.qr && p.code ? [p.code] : [])));
    setFixedPostsRaw(
      next.map((p) => {
        if (!p.qr || p.code) return p;
        const code = newPostCode(taken);
        taken.add(code);
        return { ...p, code };
      }),
    );
  }, []);
  const [phone, setPhone] = useState("");
  const [plan, setPlan] = useState<Plan>(() => structuredClone(TEMPLATES.postjakt));
    const [openDemo, setOpenDemo] = useState(false);
  const [voice, setVoice] = useState(false);
  const [checks, setChecks] = useState<boolean[]>(t.ready.checks.map(() => false));
  // 0010: the teacher's library («Samme som sist», mission and quiz packs).
  const [library, setLibrary] = useState<Library | null>(null);
  const [quizValid, setQuizValid] = useState(true);
  const wanted = useRef<{ area: string | null; plan: string | null } | null>(null);
  const [creating, setCreating] = useState(false);
  const [demoBots, setDemoBots] = useState(DEMO_DEFAULT_BOTS);
  const [createError, setCreateError] = useState<string | null>(null);
  // Presentation only: slide direction, folded map sheet.
  const [dir, setDir] = useState<"next" | "back">("next");
  const [collapsed, setCollapsed] = useState(false);

  // The lærernøkkel is made silently (it is shown in the library). The start
  // screen appears only when the library has something; /ny?area=…&plan=…
  // (from the library or a share copy) goes straight to the area.
  useEffect(() => {
    const { key } = identity.ensureTeacherKey();
    identity.markIntroSeen();
    const q = new URLSearchParams(window.location.search);
    const area = q.get("area");
    const plan = q.get("plan");
    const fromLink = !!(area || plan);
    if (fromLink) wanted.current = { area, plan };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage after mount
    setTeacherKey(key);
    if (fromLink) {
      setStep("area");
      setBooted(true);
    }
    api.library
      .get(key)
      .then((lib) => {
        setLibrary(lib);
      })
      .catch(() => setLibrary(null))
      .finally(() => setBooted(true));
  }, []);

  // ── derived area ──
  const areaRing: LngLat[] | null = useMemo(() => {
    if (areaMode === "circle") return circleCentre ? circleRing(circleCentre, radius, 48).slice(0, -1) : null;
    return drawnArea;
  }, [areaMode, circleCentre, radius, drawnArea]);
  const areaM2 = areaRing ? ringArea(areaRing) : 0;
  const areaWarning =
    areaRing === null
      ? null
      : areaM2 < HARD_MIN_M2 || areaM2 > HARD_MAX_M2
        ? t.area.hardLimit
        : areaM2 > WARN_MAX_M2
          ? t.area.tooBig
          : areaM2 < WARN_MIN_M2
            ? t.area.tooSmall
            : null;
  const areaBlocked = !areaRing || areaM2 < HARD_MIN_M2 || areaM2 > HARD_MAX_M2 || drawTarget !== null;
  const assemblyFar = !!(assembly && areaRing && signedDistanceToRing(assembly, areaRing) > ASSEMBLY_MAX_M);
  const assemblyForbidden = !!(assembly && forbidden.some((z) => pointInRing(assembly, z)));
  // Outside the area, or in/within 10 m of a blocked area (same rule as the server: fixedPostsOk).
  const postsOutside = areaRing ? fixedPosts.filter((p) => !fixedPostsOk([p], areaRing, forbidden)).length : 0;

  // Møteplass follows the area until the teacher drags it.
  useEffect(() => {
    if (!areaRing || assemblyPinned.current) return;
     
    setAssembly(defaultAssembly(areaRing, forbidden, areaMode === "circle"));
  }, [areaRing, forbidden, areaMode]);

  // ── map setup ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const lib = await loadMapLibre();
      if (cancelled || !container.current) return;
      ml.current = lib;
      const m = new lib.Map({
        container: container.current,
        style: kartverketStyle("topo", true),
        center: DEFAULT_CENTER,
        zoom: 16,
        attributionControl: { compact: true },
      });
      m.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");
      const geo = new lib.GeolocateControl({
        positionOptions: { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
        trackUserLocation: true,
        showAccuracyCircle: true,
      });
      m.addControl(geo, "top-right");
      geoCtl.current = geo;
      geo.on("geolocate", (e) => {
        const p: LngLat = [e.coords.longitude, e.coords.latitude];
        setGpsState("ok");
        setMe(p);
        setCircleCentre((prev) => prev ?? p);
      });
      geo.on("error", () => setGpsState("error"));
      m.on("load", () => {
        addMarks(m);
        m.addSource("area", { type: "geojson", data: EMPTY });
        m.addLayer({ id: "area-fill", type: "fill", source: "area", paint: { "fill-color": "#ff7a1a", "fill-opacity": 0.12 } });
        m.addLayer({ id: "area-casing", type: "line", source: "area", layout: { "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 9 } });
        m.addLayer({ id: "area-line", type: "line", source: "area", layout: { "line-join": "round" }, paint: { "line-color": "#ff7a1a", "line-width": 5 } });
        m.addSource("forbidden", { type: "geojson", data: EMPTY });
        m.addLayer({ id: "forbidden-fill", type: "fill", source: "forbidden", paint: { "fill-color": "#c81e1e", "fill-opacity": 0.2 } });
        m.addLayer({ id: "forbidden-hatch", type: "fill", source: "forbidden", paint: { "fill-pattern": "hatch" } });
        m.addLayer({ id: "forbidden-line", type: "line", source: "forbidden", paint: { "line-color": "#c81e1e", "line-width": 3 } });
        m.addSource("draft", { type: "geojson", data: EMPTY });
        m.addLayer({
          id: "draft-line",
          type: "line",
          source: "draft",
          paint: { "line-color": "#10251d", "line-width": 3, "line-dasharray": [2, 1.5] },
        });
        setReady(true);
        geo.trigger();
      });
      map.current = m;
    })();
    return () => {
      cancelled = true;
      vertexMarkers.current.forEach((mk) => mk.remove());
      assemblyMarker.current?.remove();
      centreMarker.current?.remove();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // GPS never answered: fall back to the map centre after a while.
  useEffect(() => {
    if (gpsState !== "error" || circleCentre || !map.current) return;
    const c = map.current.getCenter();
     
    setCircleCentre([c.lng, c.lat]);
  }, [gpsState, circleCentre]);

  // ── sync sources ──
  useEffect(() => {
    if (!ready || !map.current) return;
    const src = map.current.getSource<GeoJSONSource>("area");
    src?.setData(areaRing && drawTarget !== "area" ? polygonFeature(areaRing) : EMPTY);
  }, [ready, areaRing, drawTarget]);

  useEffect(() => {
    if (!ready || !map.current) return;
    map.current
      .getSource<GeoJSONSource>("forbidden")
      ?.setData({ type: "FeatureCollection", features: forbidden.map(polygonFeature) });
  }, [ready, forbidden]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const data: Feature | FeatureCollection =
      draft.length >= 2
        ? {
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: [...draft, ...(draft.length >= 3 ? [draft[0]] : [])].map((p) => [...p]) },
          }
        : EMPTY;
    map.current.getSource<GeoJSONSource>("draft")?.setData(data);
  }, [ready, draft]);

  // Draggable corner markers for the draft polygon.
  useEffect(() => {
    const m = map.current;
    const lib = ml.current;
    vertexMarkers.current.forEach((mk) => mk.remove());
    vertexMarkers.current = [];
    if (!ready || !m || !lib || !drawTarget) return;
    draft.forEach((p, i) => {
      const el = document.createElement("div");
      el.className = `size-7 rounded-full border-[5px] bg-white ${drawTarget === "area" ? "border-gold" : "border-danger"}`;
      el.setAttribute("aria-label", t.area.corner(i + 1));
      const mk = new lib.Marker({ element: el, draggable: true }).setLngLat([p[0], p[1]]).addTo(m);
      mk.on("drag", () => {
        const ll = mk.getLngLat();
        setDraft((d) => d.map((q, j) => (j === i ? [ll.lng, ll.lat] : q)));
      });
      vertexMarkers.current.push(mk);
    });
    // Re-create markers only when the corner count changes, not on every drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, drawTarget, draft.length]);

  // Tap adds a corner while drawing.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !drawTarget) return;
    const onClick = (e: { lngLat: { lng: number; lat: number } }) => {
      setDraftError(null);
      setDraft((d) => [...d, [e.lngLat.lng, e.lngLat.lat]]);
    };
    m.on("click", onClick);
    m.getCanvas().style.cursor = "crosshair";
    return () => {
      m.off("click", onClick);
      m.getCanvas().style.cursor = "";
    };
  }, [ready, drawTarget]);

  // Fixed posts (0016): tap adds one inside the area while «Legg til poster» is on.
  const placingOn = placing && step === "area" && !drawTarget;
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !placingOn) return;
    const onClick = (e: { lngLat: { lng: number; lat: number } }) => {
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
      if (!areaRing || !fixedPostsOk([{ lat: p[1], lng: p[0] }], areaRing, forbidden)) return;
      setFixedPostsRaw((cur) =>
        cur.length >= POSTS_MAX ? cur : [...cur, { lat: Math.round(p[1] * 1e6) / 1e6, lng: Math.round(p[0] * 1e6) / 1e6, kind: "normal", qr: false }],
      );
    };
    m.on("click", onClick);
    m.getCanvas().style.cursor = "crosshair";
    return () => {
      m.off("click", onClick);
      m.getCanvas().style.cursor = "";
    };
  }, [ready, placingOn, areaRing, forbidden]);

  // Numbered, draggable markers for the fixed posts. Re-created when the count or a post's kind changes, not on every drag.
  const postsSig = fixedPosts.map((p) => (p.kind === "golden" ? "g" : "n")).join("");
  useEffect(() => {
    const m = map.current;
    const lib = ml.current;
    postMarkers.current.forEach((mk) => mk.remove());
    postMarkers.current = [];
    if (!ready || !m || !lib || step !== "area") return;
    fixedPosts.forEach((p, i) => {
      const el = document.createElement("div");
      el.className = `font-display grid size-10 cursor-grab place-items-center rounded-full border-[4px] border-gold text-lg font-bold text-on-accent ${p.kind === "golden" ? "bg-warn" : "bg-white"}`;
      el.textContent = String(i + 1);
      el.setAttribute("aria-label", no.wizard.fixedPosts.marker(i + 1));
      const mk = new lib.Marker({ element: el, draggable: !drawTarget }).setLngLat([p.lng, p.lat]).addTo(m);
      mk.on("dragend", () => {
        const ll = mk.getLngLat();
        setFixedPostsRaw((cur) => cur.map((q, j) => (j === i ? { ...q, lat: Math.round(ll.lat * 1e6) / 1e6, lng: Math.round(ll.lng * 1e6) / 1e6 } : q)));
      });
      postMarkers.current.push(mk);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step, fixedPosts.length, postsSig, drawTarget]);

  // Møteplass marker: draggable in the area step, shown again on «Klar».
  const assemblyDrag = step === "area" && !drawTarget;
  useEffect(() => {
    const m = map.current;
    const lib = ml.current;
    if (!ready || !m || !lib) return;
    const show = assembly && (step === "area" || step === "ready");
    if (!show) {
      assemblyMarker.current?.remove();
      assemblyMarker.current = null;
      return;
    }
    if (!assemblyMarker.current) {
      const el = document.createElement("div");
      el.className = "t-assembly";
      el.innerHTML = `${ASSEMBLY_SVG}<span>${t.assembly.label}</span>`;
      el.setAttribute("aria-label", t.assembly.label);
      const mk = new lib.Marker({ element: el, draggable: assemblyDrag }).setLngLat([assembly[0], assembly[1]]).addTo(m);
      mk.on("dragend", () => {
        const ll = mk.getLngLat();
        assemblyPinned.current = true;
        setAssembly([ll.lng, ll.lat]);
      });
      assemblyMarker.current = mk;
    } else {
      assemblyMarker.current.setLngLat([assembly[0], assembly[1]]);
      assemblyMarker.current.setDraggable(assemblyDrag);
    }
  }, [ready, assembly, step, assemblyDrag]);

  // Keep the area in view when it changes shape (not while drawing).
  const fitArea = useCallback(() => {
    const m = map.current;
    if (!m || !areaRing || areaRing.length < 3) return;
    const lngs = areaRing.map((p) => p[0]);
    const lats = areaRing.map((p) => p[1]);
    m.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      {
        // The sheet's footprint is already map padding (see below); this is just breathing room.
        padding: 24,
        maxZoom: 18,
        duration: 500,
      },
    );
  }, [areaRing]);

  const fitRef = useRef(fitArea);
  useEffect(() => {
    fitRef.current = fitArea;
  }, [fitArea]);
  const refitOnResize = useRef(false);
  useEffect(() => {
    refitOnResize.current = (step === "area" || step === "ready") && !drawTarget;
  }, [step, drawTarget]);

  // The sheet covers part of the map (bottom on phones, left on wide screens).
  // Tell the map, so «centre» means the centre of what the teacher can see:
  // GPS lock, fitBounds and the circle all land in the visible part.
  useEffect(() => {
    const m = map.current;
    const el = sheetEl.current;
    if (!ready || !booted || !m || !el) return;
    const apply = () => {
      // Layout sizes, not getBoundingClientRect() of the sheet: its slide-in
      // animation is a transform, which would make the footprint look smaller.
      const parent = el.parentElement;
      // Hidden or on its way out (the session was just created): MapLibre throws on a 0×0 map.
      const box = m.getContainer();
      if (!parent || !box.clientWidth || !box.clientHeight || !el.offsetHeight) return;
      const pr = parent.getBoundingClientRect();
      const cs = getComputedStyle(parent);
      const wide = window.matchMedia("(min-width: 1024px)").matches;
      const padding = wide
        ? { top: 68, bottom: 0, right: 0, left: Math.round(pr.left + parseFloat(cs.paddingLeft) + el.offsetWidth) }
        : {
            top: 84,
            left: 0,
            right: 0,
            // On «Spill» the page covers the whole map: leave MapLibre some map to centre in.
            bottom: Math.min(window.innerHeight - 84 - 76, Math.max(0, Math.round(window.innerHeight - pr.bottom + parseFloat(cs.paddingBottom) + el.offsetHeight))),
          };
      // In the area step a padding change re-fits the area, so a growing sheet
      // never leaves the circle hidden behind it.
      if (refitOnResize.current) {
        m.setPadding(padding);
        fitRef.current();
      } else m.easeTo({ padding, duration: 250 });
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    window.addEventListener("resize", apply);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", apply);
    };
  }, [ready, booted]);

  // Circle mode: move the circle by tapping the map or dragging its handle.
  const circleEdit = ready && step === "area" && areaMode === "circle" && !drawTarget && !placing;
  useEffect(() => {
    const m = map.current;
    const lib = ml.current;
    if (!circleEdit || !m || !lib) return;
    const onClick = (e: { lngLat: { lng: number; lat: number } }) => {
      areaTouched.current = true;
      setCircleCentre([e.lngLat.lng, e.lngLat.lat]);
    };
    m.on("click", onClick);
    return () => {
      m.off("click", onClick);
    };
  }, [circleEdit]);
  useEffect(() => {
    const m = map.current;
    const lib = ml.current;
    if (!circleEdit || !circleCentre || !m || !lib) {
      centreMarker.current?.remove();
      centreMarker.current = null;
      return;
    }
    if (!centreMarker.current) {
      const el = document.createElement("div");
      el.className = "t-centre-handle";
      el.setAttribute("aria-label", t.area.handle);
      const mk = new lib.Marker({ element: el, draggable: true }).setLngLat([circleCentre[0], circleCentre[1]]).addTo(m);
      mk.on("drag", () => {
        const ll = mk.getLngLat();
        areaTouched.current = true;
        setCircleCentre([ll.lng, ll.lat]);
      });
      centreMarker.current = mk;
    } else {
      centreMarker.current.setLngLat([circleCentre[0], circleCentre[1]]);
    }
  }, [circleEdit, circleCentre]);

  // Keep the whole circle in view when it first appears and when its size changes
  // (not while it is being moved: the teacher put it where they want it).
  const hasCentre = !!circleCentre;
  useEffect(() => {
    if (!ready || step !== "area" || areaMode !== "circle" || !hasCentre) return;
    const id = setTimeout(() => fitRef.current(), 60);
    return () => clearTimeout(id);
  }, [ready, step, areaMode, hasCentre, radius]);

  // ── drawing actions ──
  function startDraw(target: Exclude<DrawTarget, null>) {
    setDraft([]);
    setDraftError(null);
    setDrawTarget(target);
    setCollapsed(false);
  }
  function cancelDraw() {
    setDraft([]);
    setDraftError(null);
    setDrawTarget(null);
  }
  function finishDraw() {
    if (draft.length < 3) return setDraftError(t.area.needThree);
    if (ringSelfIntersects(draft)) return setDraftError(t.area.crossing);
    if (drawTarget === "area") {
      areaTouched.current = true;
      setDrawnArea(draft);
    } else if (drawTarget === "forbidden") {
      const c = ringCenter(draft);
      if (areaRing && signedDistanceToRing(c, areaRing) > ASSEMBLY_MAX_M) return setDraftError(t.blocked.outside);
      setForbidden((f) => [...f, draft]);
    }
    cancelDraw();
  }
  function findMe() {
    if (!me) {
      geoCtl.current?.trigger();
      return;
    }
    if (areaMode === "circle") {
      areaTouched.current = true;
      setCircleCentre(me);
      setTimeout(() => fitRef.current(), 0);
    } else {
      map.current?.easeTo({ center: [me[0], me[1]], duration: 400 });
    }
  }

  // ── step navigation ──
  function goTo(next: Step) {
    // The Tilpass editors remount from the plan, which is always parseable.
    if (step === "ready") setQuizValid(true);
    setPlacing(false);
    setDir(ORDER.indexOf(next) < ORDER.indexOf(step) ? "back" : "next");
    setCollapsed(false);
    setStep(next);
    sheetEl.current?.scrollTo({ top: 0 });
    if (next !== "start") setTimeout(fitArea, 0);
  }

  // ── 0010: library / opplegg ──
  function applyArea(a: LibArea) {
    const ring = a.boundary.coordinates[0].map((p) => [p[0], p[1]] as LngLat);
    areaTouched.current = true;
    assemblyPinned.current = true;
    setAreaMode("draw");
    setDrawnArea(ring.slice(0, -1));
    setForbidden((a.forbidden?.coordinates ?? []).map((poly) => poly[0].slice(0, -1).map((p) => [p[0], p[1]] as LngLat)));
    setAssembly([a.assembly.lng, a.assembly.lat]);
    setFixedPostsRaw(structuredClone(a.posts ?? []));
    savedAreaId.current = a.id;
    if (a.kind === "saved") setPostsAreaName(a.name);
    map.current?.jumpTo({ center: [a.assembly.lng, a.assembly.lat] });
  }
  function applyPlan(p: LibPlan) {
    setPlan(structuredClone(p.plan));
  }
  function applyStarter(pack: StarterPack) {
    if (areaTouched.current || areaMode !== "circle") return;
    setRadius(pack.radius_m);
  }
  const lastArea = library?.areas.reduce<LibArea | null>((b, a) => (!b || a.last_used_at > b.last_used_at ? a : b), null) ?? null;
  const lastPlan = library?.plans.reduce<LibPlan | null>((b, a) => (!b || a.last_used_at > b.last_used_at ? a : b), null) ?? null;
  const showStart = hasContent(library);

  // /ny?area=…&plan=… (from the library or a share copy): apply once it has loaded.
  useEffect(() => {
    if (!library || !wanted.current) return;
    const w = wanted.current;
    wanted.current = null;
    const a = library.areas.find((x) => x.id === w.area);
    const p = library.plans.find((x) => x.id === w.plan);
    if (a) applyArea(a);
    if (p) applyPlan(p);
     
  }, [library]);

  async function create(demoBotCount?: number) {
    if (!areaRing || !assembly || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await api.createSession({
        teacherKey: teacherKey ?? undefined,
        boundary: { type: "Polygon", coordinates: [closeRing(areaRing).map((p) => [p[0], p[1]])] },
        assembly: { type: "Point", coordinates: [assembly[0], assembly[1]] },
        forbidden: forbidden.length
          ? { type: "MultiPolygon", coordinates: forbidden.map((r) => [closeRing(r).map((p) => [p[0], p[1]])]) }
          : null,
        teacherPhone: phone.trim() || null,
        plan,
        // 0015 voice + 0016 fixed posts (always sent, so an emptied list also clears the area's saved posts).
        settings: { ...(voice ? { voice: true } : {}), fixed_posts: fixedPosts },
        ...(demoBotCount ? { demo: true } : {}),
      });
      identity.saveHostToken(res.sessionId, res.hostToken);
      if (demoBotCount) {
        // Panelet åpnes uansett: feiler botstarten, er økta likevel laget.
        try {
          await startDemoBots({ sessionId: res.sessionId, pin: res.pin, n: demoBotCount });
        } catch (e) {
          console.warn("[demo] bots failed to start", e);
        }
      }
      router.replace(`/host/${res.sessionId}`);
    } catch (e) {
      setCreateError(errorText(e instanceof ApiError ? e.code : "default"));
      setCreating(false);
    }
  }

  // 0016: keep the area with its posts in the library and go print the QR cards.
  async function savePostsAndPrint() {
    if (!teacherKey || !areaRing || !assembly) return;
    setPostsSaveError(null);
    const name = postsAreaName.trim() || no.wizard.fixedPosts.areaNameDefault;
    const data = {
      boundary: { type: "Polygon", coordinates: [closeRing(areaRing).map((p) => [p[0], p[1]])] },
      assembly: { type: "Point", coordinates: [assembly[0], assembly[1]] },
      forbidden: forbidden.length ? { type: "MultiPolygon", coordinates: forbidden.map((z) => [closeRing(z).map((p) => [p[0], p[1]])]) } : null,
      posts: fixedPosts,
    };
    const fail = (e: unknown) => setPostsSaveError(e instanceof ApiError && e.code === "full" ? no.wizard.fixedPosts.saveFull : no.wizard.fixedPosts.saveFailed);
    try {
      let id = savedAreaId.current;
      try {
        id = (await api.library.save(teacherKey, "area", name, data, id)).id;
      } catch (e) {
        // The loaded area is gone (deleted elsewhere): make a new one.
        if (!(id && e instanceof ApiError && e.code === "not_found")) throw e;
        id = (await api.library.save(teacherKey, "area", name, data, null)).id;
      }
      savedAreaId.current = id;
      router.push(`/bibliotek/omrade/${id}/utskrift`);
    } catch (e) {
      fail(e);
    }
  }

  async function savePack(kind: "pack" | "quiz", name: string, items: unknown) {
    if (!teacherKey) return false;
    try {
      await api.library.save(teacherKey, kind, name, { items });
      setLibrary(await api.library.get(teacherKey));
      return true;
    } catch {
      return false;
    }
  }

  // ── UI ──
  const onMap = step === "area";
  const isCollapsed = onMap && collapsed && !drawTarget;
  const stepCls = dir === "back" ? "t-step-back" : "t-step-next";
  const allChecked = checks.every(Boolean);
  const planOk = !!normPlan(plan) && quizValid;
  const idx = STEPS.indexOf(step);
  const areaNextBlocked = areaBlocked || !assembly || assemblyFar || assemblyForbidden || postsOutside > 0;

  const cancelDrawing = () => {
    // No polygon yet: «Avbryt» goes back to the circle instead of trapping the teacher in draw mode.
    if (drawTarget === "area" && !drawnArea) setAreaMode("circle");
    cancelDraw();
  };
  const back = () => (drawTarget ? cancelDrawing() : placing ? setPlacing(false) : goTo(step === "ready" ? "area" : "start"));
  const minutes = Math.round(planTotalS(plan) / 60);
  const kinds = [...new Set(plan.rounds.filter((r) => !r.practice).map(kindOf))];
  const planName = kinds.length === 1 ? t.playlist.modes[kinds[0]] : t.playlist.mixed;
  const barBtn = "ui-press grid size-12 flex-none place-items-center rounded-[var(--radius-ctl)] hover:bg-skog-2 disabled:opacity-40";

  const head = (title: string, extra?: React.ReactNode) => (
    <div className="flex min-h-12 items-center gap-2">
      <h2 className="min-w-0 flex-1 text-2xl leading-tight font-extrabold">{title}</h2>
      {extra}
      {!drawTarget && (
        <button
          type="button"
          className="ui-press -mr-2 grid size-12 flex-none place-items-center rounded-full hover:bg-ink-3 lg:hidden"
          aria-expanded={!collapsed}
          aria-label={collapsed ? t.sheetShow : t.sheetHide}
          onClick={() => setCollapsed((c) => !c)}
        >
          <IconChevronDown className="t-chevron rotate-180" />
        </button>
      )}
    </div>
  );

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <div className="t-map absolute inset-0">
        <div ref={container} className="h-full w-full" />
      </div>

      {/* top: back + the course (start, control, finish) */}
      <header className="absolute inset-x-0 top-0 z-20 bg-skog pt-[env(safe-area-inset-top)] text-white">
        <div className="flex h-[4.25rem] items-center gap-1 pr-4 pl-2">
          {step === "start" ? (
            <Link href="/" className={barBtn} aria-label={t.close}>
              <IconX size={24} />
            </Link>
          ) : (
            <button type="button" className={barBtn} aria-label={t.back} onClick={back} disabled={creating}>
              <IconChevronLeft size={24} />
            </button>
          )}
          <ol className="font-display flex min-w-0 flex-1 items-center justify-center gap-1.5 pr-8 text-lg font-bold whitespace-nowrap lg:flex-none lg:pl-4" aria-label={t.title}>
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-1.5" aria-current={i === idx ? "step" : undefined}>
                {i > 0 && <span className={cx("h-[3px] w-4 rounded-full sm:w-8", i <= idx ? "bg-gold" : "bg-lys/50")} aria-hidden />}
                <StepSymbol i={i} on={i <= idx} />
                <span className={i === idx ? "text-white" : "text-lys"}>{t.steps[i]}</span>
              </li>
            ))}
          </ol>
        </div>
      </header>

      <div className="pointer-events-none absolute inset-x-0 top-[calc(4.25rem+env(safe-area-inset-top))] bottom-0 z-10 flex flex-col justify-end lg:right-auto lg:w-[30rem]">
        {booted && (
          <div
            ref={sheetEl}
            className={cx(
              "pointer-events-auto w-full overflow-y-auto overscroll-contain bg-ink-2 transition-[max-height] duration-[var(--dur-3)] ease-[var(--ease-out)] lg:h-full lg:max-h-full lg:rounded-none lg:border-r-2 lg:border-txt",
              step === "start" ? "h-full" : step === "ready" ? "h-[calc(100%-10rem)] rounded-t-2xl" : "m-sheet-in max-h-[62%] rounded-t-2xl",
            )}
          >
            <div key={step} className={cx("mx-auto max-w-xl p-5", stepCls)} data-testid={step === "start" ? "start-step" : undefined}>
              {step === "start" && (
                <>
                  <h1 className="text-[2.1rem] leading-tight font-extrabold">{no.start.pick}</h1>
                  <div className="mt-4 grid gap-4">
                    {(lastArea || lastPlan) && (
                      <button
                        className="ui-press flex min-h-[4.75rem] w-full items-center gap-4 rounded-2xl bg-skog px-4 py-3 text-left text-white hover:bg-skog-2"
                        onClick={() => {
                          if (lastArea) applyArea(lastArea);
                          if (lastPlan) applyPlan(lastPlan);
                          goTo(lastArea && lastPlan ? "ready" : "area");
                        }}
                        data-testid="start-reuse"
                      >
                        <IconRepeat size={24} className="flex-none text-gold" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xl leading-tight font-extrabold">{no.start.reuse}</span>
                          <span className="block truncate text-lys">
                            {no.start.reuseHint(lastArea?.name ?? "", lastPlan ? planSummary(lastPlan.plan).modes : "")}
                          </span>
                        </span>
                        <IconChevronRight size={22} className="flex-none" />
                      </button>
                    )}
                    {SESSION_CARDS.map(({ id, scene }) => {
                      const info = no.start.sessions[id];
                      return (
                        <button
                          key={id}
                          className="ui-press flex min-h-32 w-full items-stretch overflow-hidden rounded-2xl border-2 border-txt bg-ink-2 text-left hover:bg-ink-3"
                          onClick={() => {
                            setPlan(structuredClone(TEMPLATES[id]));
                            goTo("area");
                          }}
                          data-testid={`session-${id}`}
                        >
                          <MapThumb scene={scene} className="w-[7.5rem] flex-none self-stretch" />
                          <span className="min-w-0 flex-1 self-center p-3.5">
                            <span className="block text-2xl leading-tight font-extrabold">{info.name}</span>
                            <span className="mt-1 block leading-snug text-txt-dim">{info.hint}</span>
                            <span className="font-display mt-1.5 block font-bold text-gold-text">
                              {no.start.line(t.ready.roundsN(TEMPLATES[id].rounds.length), t.playlist.total(planSummary(TEMPLATES[id]).minutes))}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <h2 className="mt-8 text-2xl font-extrabold">{no.start.more}</h2>
                  <ul className="mt-1 divide-y divide-line">
                    {MORE_KINDS.map((k) => (
                      <li key={k}>
                        <button
                          className="ui-press flex min-h-[4.25rem] w-full items-center gap-3 py-2 text-left"
                          onClick={() => {
                            setPlan(planOf(k));
                            goTo("area");
                          }}
                          data-testid={`session-${k}`}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-xl leading-tight font-extrabold">{t.playlist.modes[k]}</span>
                            <span className="block leading-snug text-txt-dim">{t.playlist.modeHint[k]}</span>
                          </span>
                          <IconChevronRight size={22} className="flex-none" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {showStart && (
                    <Link href="/bibliotek" className="font-display mt-4 inline-flex min-h-12 items-center gap-2 text-lg font-bold text-gold-text underline underline-offset-4">
                      <IconBook size={20} />
                      {no.start.library}
                    </Link>
                  )}
                </>
              )}

              {step === "area" && (
                <>
                  {drawTarget
                    ? head(drawTarget === "forbidden" ? t.blocked.drawing : t.area.draw)
                    : placing
                      ? head(t.fixedPosts.title, <span className="font-display text-lg font-bold text-txt-dim">{t.fixedPosts.of(fixedPosts.length, POSTS_MAX)}</span>)
                      : head(t.area.lead)}
                  {drawTarget ? (
                    <DrawControls
                      count={draft.length}
                      error={draftError}
                      onUndo={() => setDraft((d) => d.slice(0, -1))}
                      onClear={() => setDraft([])}
                      onFinish={finishDraw}
                      onCancel={cancelDrawing}
                    />
                  ) : isCollapsed ? null : placing ? (
                    <PostsEditor
                      posts={fixedPosts}
                      outside={postsOutside}
                      canSave={!!teacherKey && !areaBlocked && !!assembly && !assemblyFar && postsOutside === 0}
                      saveError={postsSaveError}
                      name={postsAreaName}
                      onName={setPostsAreaName}
                      onChange={setFixedPosts}
                      onSavePrint={savePostsAndPrint}
                    />
                  ) : (
                    <div className="m-fade-in">
                      <div className="mt-2 grid grid-cols-4 gap-2" role="group">
                        <button className={tile(areaMode === "circle")} aria-pressed={areaMode === "circle"} onClick={() => setAreaMode("circle")}>
                          <IconCircle size={22} />
                          {t.area.circle}
                        </button>
                        <button
                          className={tile(areaMode === "draw")}
                          aria-pressed={areaMode === "draw"}
                          onClick={() => {
                            setAreaMode("draw");
                            if (!drawnArea) startDraw("area");
                          }}
                        >
                          <IconShape size={22} />
                          {t.area.draw}
                        </button>
                        <button className={tile(false)} aria-label={t.blocked.add} onClick={() => startDraw("forbidden")} data-testid="add-blocked">
                          <IconBan size={22} />
                          {t.blocked.tile}
                        </button>
                        <button className={tile(false)} aria-label={t.fixedPosts.add} disabled={!areaRing} onClick={() => setPlacing(true)} data-testid="add-posts">
                          <IconFlag size={22} />
                          {t.fixedPosts.tile}
                          {fixedPosts.length > 0 && (
                            <span className={cx("absolute top-1 right-1 grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-sm", postsOutside > 0 ? "bg-danger text-white" : "bg-gold text-on-accent")}>
                              {fixedPosts.length}
                            </span>
                          )}
                        </button>
                      </div>

                      {areaMode === "circle" && (
                        <>
                          {gpsState === "locating" && !circleCentre && <p className="mt-4 text-txt-dim">{t.area.locating}</p>}
                          {gpsState === "error" && <Note tone="warn">{t.area.noGps}</Note>}
                          <label className="mt-4 block">
                            <span className="font-display flex items-baseline justify-between text-lg font-bold">
                              <span>{t.area.radius(radius)}</span>
                              <span className="text-txt-dim">{no.map.area(areaM2)}</span>
                            </span>
                            <input
                              type="range"
                              min={50}
                              max={400}
                              step={10}
                              value={radius}
                              onChange={(e) => {
                                areaTouched.current = true;
                                setRadius(Number(e.target.value));
                              }}
                              className="h-12 w-full cursor-pointer accent-gold"
                            />
                          </label>
                        </>
                      )}

                      {areaMode === "draw" && drawnArea && (
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <span className="font-display text-lg font-bold">{no.map.area(areaM2)}</span>
                          <Button variant="ghost" onClick={() => startDraw("area")}>
                            <IconPencil size={20} />
                            {t.area.redraw}
                          </Button>
                        </div>
                      )}

                      <p className="leading-snug text-txt-dim">
                        {areaMode === "circle" ? `${t.area.circleHint} ` : ""}
                        {t.area.assemblyHint}{" "}
                        <button type="button" className="min-h-10 font-semibold text-gold-text underline underline-offset-4" onClick={findMe}>
                          {t.area.findMe}
                        </button>
                      </p>

                      {forbidden.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {forbidden.map((r, i) => (
                            <span
                              key={i}
                              className="font-display inline-flex min-h-12 items-center gap-2 rounded-[var(--radius-ctl)] border-2 border-danger pl-3 text-lg font-bold text-danger-text"
                              title={no.map.area(ringArea(r))}
                            >
                              <IconBan size={18} />
                              {t.blocked.zone(i + 1)}
                              <button
                                type="button"
                                className="ui-press grid size-11 place-items-center rounded-full hover:bg-danger/15"
                                aria-label={t.blocked.remove(i + 1)}
                                onClick={() => setForbidden((f) => f.filter((_, j) => j !== i))}
                              >
                                <IconX size={18} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      {areaWarning && <Note tone="warn">{areaWarning}</Note>}
                      {assemblyFar && <Note tone="danger">{t.assembly.far}</Note>}
                      {assemblyForbidden && <Note tone="danger">{t.assembly.inBlocked}</Note>}
                      {postsOutside > 0 && <Note tone="danger">{t.fixedPosts.outsideNote}</Note>}
                    </div>
                  )}
                  {!drawTarget && (
                    <SheetFooter plain={isCollapsed}>
                      {placing ? (
                        <Button size="lg" className="w-full" onClick={() => setPlacing(false)} data-testid="posts-done">
                          {t.fixedPosts.done}
                        </Button>
                      ) : (
                        <Button size="lg" className="w-full" disabled={areaNextBlocked} onClick={() => goTo("ready")} data-testid="area-next">
                          {t.next}
                        </Button>
                      )}
                    </SheetFooter>
                  )}
                </>
              )}

              {step === "ready" && (
                <>
                  <h1 className="text-[2.1rem] leading-tight font-extrabold">{t.ready.heading(planName, minutes)}</h1>
                  <p className="text-txt-dim">
                    {no.map.area(areaM2)}
                    {forbidden.length > 0 && `, ${t.ready.blockedN(forbidden.length)}`}
                    {fixedPosts.length > 0 && `, ${t.fixedPosts.count(fixedPosts.length)}`}
                  </p>

                  {/* The course as a control description: start, controls, finish. */}
                  <table className="font-display mt-4 w-full overflow-hidden rounded-xl text-lg font-bold outline-2 outline-txt" data-testid="ready-summary">
                    <caption className="sr-only">{t.ready.course}</caption>
                    <tbody className="divide-y divide-txt">
                      {plan.rounds.map((r, i) => (
                        <tr key={i} className="divide-x divide-txt">
                          <td className="h-12 w-12 text-center">
                            <span className="grid place-items-center">{i === 0 ? <StepSymbol i={0} dark /> : <Skjerm size={22} />}</span>
                          </td>
                          <td className="w-11 text-center">{i + 1}</td>
                          <td className="px-3 py-2 leading-tight">
                            {[r.practice ? t.playlist.practiceName : t.playlist.modes[kindOf(r)], r.team ? t.playlist.team : null, r.zone ? t.playlist.zone : null].filter(Boolean).join(", ")}
                          </td>
                          <td className="w-20 text-center whitespace-nowrap tabular-nums">{t.playlist.minutes(Math.round(r.duration_s / 60))}</td>
                        </tr>
                      ))}
                      <tr className="divide-x divide-txt">
                        <td className="h-12 w-12">
                          <span className="grid place-items-center">
                            <StepSymbol i={2} dark />
                          </span>
                        </td>
                        <td />
                        <td className="px-3 py-2">{t.assembly.label}</td>
                        <td />
                      </tr>
                    </tbody>
                  </table>

                  <RoundsStep
                    plan={plan}
                    onChange={setPlan}
                    voice={voice}
                    onVoice={setVoice}
                    onStarter={applyStarter}
                    quizValid={quizValid}
                    onQuizValid={setQuizValid}
                    missionPacks={library?.packs ?? []}
                    quizPacks={library?.quizzes ?? []}
                    onSave={savePack}
                  />

                  <h2 id="checks" className="mt-8 text-2xl font-extrabold">
                    {t.ready.lead}
                  </h2>
                  <div className="mt-1" role="group" aria-labelledby="checks">
                    {t.ready.checks.map((label, i) => (
                      <label key={label} className="flex min-h-14 cursor-pointer items-center gap-3.5 text-lg">
                        <input
                          type="checkbox"
                          checked={checks[i]}
                          onChange={(e) => setChecks((c) => c.map((v, j) => (j === i ? e.target.checked : v)))}
                          className="size-7 flex-none accent-skog"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div role="note">
                    <Note tone="warn">{t.ready.traffic}</Note>
                  </div>

                  <label className="mt-6 block">
                    <span className="font-display text-lg font-bold">{t.ready.phone}</span>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="912 34 567"
                      className={cx(field, "mt-1.5")}
                    />
                    <span className="mt-2 block leading-snug text-txt-dim">{t.ready.phoneHint}</span>
                  </label>

                  <div className="mt-5" data-testid="demo-box">
                    <button
                      type="button"
                      className="font-display inline-flex min-h-12 items-center text-lg font-bold text-gold-text underline underline-offset-4"
                      aria-expanded={openDemo}
                      onClick={() => setOpenDemo((o) => !o)}
                      data-testid="demo-link"
                    >
                      {t.ready.tryDemo}
                    </button>
                    {openDemo && (
                      <div className="m-fade-in mt-1 rounded-2xl bg-ink-3 p-4">
                        <p className="leading-snug">{no.demo.tryHint}</p>
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <label className="font-display flex items-center gap-2 text-lg font-bold">
                            {no.demo.count}
                            <input
                              type="number"
                              min={DEMO_MIN_BOTS}
                              max={DEMO_MAX_BOTS}
                              value={demoBots}
                              onChange={(e) => setDemoBots(Number(e.target.value))}
                              onBlur={() => setDemoBots(clampBots(demoBots))}
                              className={cx(field, "w-20 text-center")}
                            />
                          </label>
                          <Button variant="secondary" disabled={!allChecked || creating || !planOk} onClick={() => void create(clampBots(demoBots))} data-testid="create-demo">
                            {creating ? no.demo.starting : no.demo.try}
                          </Button>
                        </div>
                        <p className="mt-2 text-txt-dim">{no.demo.note}</p>
                      </div>
                    )}
                  </div>
                  <SheetFooter>
                    <div className="w-full">
                      {!planOk && <Note tone="danger">{t.ready.planInvalid}</Note>}
                      {createError && (
                        <Note tone="danger" alert>
                          {createError}
                        </Note>
                      )}
                      {!allChecked && <p className="mb-2 text-center text-txt-dim">{t.ready.checkAll}</p>}
                      <Button size="lg" className="mt-1 w-full" disabled={!allChecked || creating || !planOk} onClick={() => void create()} data-testid="create">
                        {creating ? t.ready.creating : t.ready.create}
                      </Button>
                    </div>
                  </SheetFooter>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Course symbols: triangle = start, circle = control, double circle = finish. */
function StepSymbol({ i, on, dark }: { i: number; on?: boolean; dark?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} fill="none" strokeWidth={2.6} className={cx("flex-none", dark ? "stroke-txt" : on ? "stroke-gold" : "stroke-lys")} aria-hidden>
      {i === 0 ? <path d="M12 3.5l9.5 17h-19z" strokeLinejoin="round" /> : <circle cx="12" cy="12" r="9.5" />}
      {i === 2 && <circle cx="12" cy="12" r="5" />}
    </svg>
  );
}

function DrawControls(props: { count: number; error: string | null; onUndo: () => void; onClear: () => void; onFinish: () => void; onCancel: () => void }) {
  return (
    <div className="m-fade-in">
      <div className="flex items-center justify-between gap-3">
        <p className="leading-snug text-txt-dim">{t.area.drawHint}</p>
        <Chip tone={props.count >= 3 ? "ok" : "neutral"} className="flex-none">
          {t.area.corners(props.count)}
        </Chip>
      </div>
      {props.error && <Note tone="danger">{props.error}</Note>}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <Button variant="soft" className="px-2" disabled={props.count === 0} onClick={props.onUndo}>
          <IconUndo size={20} />
          {t.area.undo}
        </Button>
        <Button variant="soft" className="px-2" disabled={props.count === 0} onClick={props.onClear}>
          {t.area.clear}
        </Button>
        <Button variant="soft" className="px-2" onClick={props.onCancel}>
          {no.common.cancel}
        </Button>
      </div>
      <Button size="lg" className="mt-3 w-full" disabled={props.count < 3} onClick={props.onFinish}>
        <IconCheck size={22} />
        {t.area.finish}
      </Button>
    </div>
  );
}
