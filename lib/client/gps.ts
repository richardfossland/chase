"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { createGpsFilter, type GpsFilter } from "@/lib/client/gpsFilter";

// GPS for the player client (PLAN §9.5). One source of truth for the current
// fix, whether it comes from navigator.geolocation or the simulator
// (`?simgps=1`, PLAN §11.1). Positions stay in memory only — never stored,
// never put in URLs.

export interface Fix {
  lat: number;
  lng: number;
  acc: number;
  speed: number | null;
  at: number; // Date.now() when received
}

const REFRESH_AFTER_MS = 10_000;

export type GpsError = "denied" | "unavailable" | "unsupported" | null;

export interface GpsState {
  fix: Fix | null;
  error: GpsError;
  /** Start watching. Must be called from a user gesture the first time (iOS). */
  start: () => void;
  started: boolean;
}

export type LocationAnswer = "ok" | "denied" | "unsupported";

/** ADR-044: ask for the location permission before joining. Must be called from a tap (iOS).
 * Only a «no» stops the pupil: indoors a phone may have permission but no fix yet, and that
 * is «Ingen GPS» in the teacher's lobby, not a refusal. The position itself is thrown away. */
export function askLocation(geo = typeof navigator === "undefined" ? undefined : navigator.geolocation): Promise<LocationAnswer> {
  return new Promise((resolve) => {
    if (!geo) return resolve("unsupported");
    geo.getCurrentPosition(
      () => resolve("ok"),
      (e) => resolve(e.code === e.PERMISSION_DENIED ? "denied" : "ok"),
      { enableHighAccuracy: false, maximumAge: 600_000, timeout: 4000 },
    );
  });
}

/** Real device GPS. Restarts the watch when the page becomes visible again
 * (iOS stops GPS while the screen is locked). Fixes pass through gpsFilter
 * (jump rejection + smoothing; raw acc/speed are kept). */
export function useDeviceGps(): GpsState {
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<GpsError>(null);
  const [started, setStarted] = useState(false);
  const watchId = useRef<number | null>(null);
  const filter = useRef<GpsFilter | null>(null);

  const accept = useCallback((p: GeolocationPosition) => {
    filter.current ??= createGpsFilter();
    const out = filter.current.push({
      lat: p.coords.latitude,
      lng: p.coords.longitude,
      acc: p.coords.accuracy,
      speed: p.coords.speed ?? null,
      at: Date.now(),
    });
    if (out) setFix(out); // null = a held-back jump; the last fix stays (and is re-sent)
  }, []);

  const watch = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("unsupported");
      return;
    }
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        setError(null);
        accept(p);
      },
      (e) => setError(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  }, [accept]);

  const start = useCallback(() => {
    setStarted(true);
    watch();
  }, [watch]);

  // iOS may stop emitting while the phone is still. Ask for a fresh fix when
  // the last one is getting old, so a pupil standing still is not mistaken
  // for signal loss (and a really lost signal still shows as lost).
  const lastAt = useRef(0);
  useEffect(() => {
    lastAt.current = fix?.at ?? 0;
  }, [fix]);

  useEffect(() => {
    if (!started) return;
    const onVis = () => {
      if (document.visibilityState === "visible") watch();
    };
    const refresh = setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() - lastAt.current < REFRESH_AFTER_MS) return;
      navigator.geolocation?.getCurrentPosition(
        accept,
        () => {},
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
      );
    }, 5000);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(refresh);
      document.removeEventListener("visibilitychange", onVis);
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    };
  }, [started, watch, accept]);

  return { fix, error, start, started };
}

export interface SimControls {
  move: (eastM: number, northM: number) => void;
  setAcc: (m: number) => void;
  setSignal: (on: boolean) => void;
  acc: number;
  signal: boolean;
}

const M_PER_DEG_LAT = 111_320;

/** Simulated GPS: a position you move with buttons/WASD, adjustable accuracy
 * and a signal switch. Emits a fix every second like watchPosition does. */
export function useSimGps(origin: { lat: number; lng: number } | null): GpsState & { sim: SimControls } {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [acc, setAcc] = useState(6);
  const [signal, setSignal] = useState(true);
  const [started, setStarted] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const last = useRef<{ lat: number; lng: number; at: number } | null>(null);

  const here = pos ?? origin;

  useEffect(() => {
    if (!started || !signal || !here) return;
    const emit = () => {
      const now = Date.now();
      const prev = last.current;
      let speed: number | null = null;
      if (prev) {
        const dy = (here.lat - prev.lat) * M_PER_DEG_LAT;
        const dx = (here.lng - prev.lng) * M_PER_DEG_LAT * Math.cos((here.lat * Math.PI) / 180);
        speed = Math.hypot(dx, dy) / Math.max(0.001, (now - prev.at) / 1000);
      }
      last.current = { ...here, at: now };
      setFix({ lat: here.lat, lng: here.lng, acc, speed, at: now });
    };
    const first = setTimeout(emit, 0);
    const iv = setInterval(emit, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
    };
  }, [started, signal, here, acc]);

  const move = useCallback(
    (eastM: number, northM: number) => {
      setPos((p) => {
        const base = p ?? origin;
        if (!base) return p;
        return {
          lat: base.lat + northM / M_PER_DEG_LAT,
          lng: base.lng + eastM / (M_PER_DEG_LAT * Math.cos((base.lat * Math.PI) / 180)),
        };
      });
    },
    [origin],
  );

  return {
    fix: signal ? fix : null,
    error: null,
    start: () => setStarted(true),
    started,
    sim: { move, setAcc, setSignal, acc, signal },
  };
}

/** Wait before asking for the lock again when the system took it while the page is shown. */
export const WAKE_RETRY_MS = 1000;

type WakeSentinel = Pick<WakeLockSentinel, "release" | "addEventListener">;

/**
 * Hold a screen wake lock: ask again when the page is visible again, and when the
 * system releases it (low battery, a system dialog) while the page is still shown.
 * Returns the stop function.
 */
export function keepWakeLock(
  wakeLock: { request: (type: "screen") => Promise<WakeSentinel> },
  doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">,
): () => void {
  let lock: WakeSentinel | null = null;
  let asking = false;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const acquire = async () => {
    if (stopped || asking || lock) return;
    asking = true;
    try {
      const l = await wakeLock.request("screen");
      if (stopped) {
        void l.release();
        return;
      }
      lock = l;
      l.addEventListener("release", () => {
        if (lock !== l) return;
        lock = null;
        if (stopped || doc.visibilityState !== "visible" || retry) return;
        retry = setTimeout(() => {
          retry = null;
          void acquire();
        }, WAKE_RETRY_MS);
      });
    } catch {
      /* denied or unsupported: the round structure tolerates it */
    } finally {
      asking = false;
    }
  };
  const onVis = () => {
    if (doc.visibilityState === "visible") void acquire();
  };
  void acquire();
  doc.addEventListener("visibilitychange", onVis);
  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    doc.removeEventListener("visibilitychange", onVis);
    const l = lock;
    lock = null;
    void l?.release();
  };
}

/** Screen Wake Lock while `active` (the pupil during play, the teacher during the session). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    return keepWakeLock(navigator.wakeLock, document);
  }, [active]);
}

export function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* iOS: no vibration — sound + flash are primary */
  }
}
