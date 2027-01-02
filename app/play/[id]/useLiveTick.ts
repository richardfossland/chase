"use client";

// The phone's tick loop (PLAN §9.2): a fix every 2 s in fast phases / 10 s when
// calm. Over the session room socket when the bootstrap offers one and it is
// ready, otherwise HTTP (api.tick) exactly as before. Safety first: whenever the
// socket is not ready the HTTP path takes over at once.
//
// Without a fresh fix there is nothing to report, but the pupil must still see the
// breather, the gathering and the ceremony: then the screen is fetched on its own
// (api.view, ADR-043). That is no sign of life, so the signal-loss alarm is unchanged.

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";

import { ApiError, api, type TickView } from "@/lib/client/api";
import type { Fix } from "@/lib/client/gps";
import { LiveSocket, MIN_FIX_GAP_MS, fixDelayMs } from "@/lib/client/live";
import { statusWaitMs } from "@/lib/client/statusView";
import { useChannel } from "@/lib/client/useChannel";
import { SafetyLedger } from "@/lib/client/safetyLedger";
import { CLOSE, type ServerMsg } from "@/lib/live/protocol";
import { fixSafety, type SafetyGeo } from "@/lib/live/urgent";
import { channels } from "@/lib/realtime";

const FAST_MS = 2000; // active round / gathering (PLAN §9.2)
const SLOW_MS = 10000; // lobby / pause
const STALE_FIX_MS = 15000; // never send an old fix as if it were current

export interface LiveTickOpts {
  sessionId: string;
  playerId: string;
  token: string;
  /** Bootstrap `live`; null = HTTP transport. */
  live: { path: string } | null;
  ready: boolean;
  ended: boolean;
  kicked: boolean;
  fast: boolean;
  fixRef: MutableRefObject<Fix | null>;
  hasFix: boolean;
  /** The current fix (state, not ref): a new one that escalates an alarm is sent at once. */
  fix: Fix | null;
  /** Session geometry, for the urgent-fix check (ADR-038). */
  geo: SafetyGeo | null;
  takeSteps: () => number;
  onView: (v: TickView) => void;
  /** A view fetched without a position. */
  onStatusView: (v: TickView) => void;
  onEnded: () => void;
  onKicked: () => void;
}

export function useLiveTick(o: LiveTickOpts): { tickNow: () => void } {
  const { sessionId, playerId, token, live, ready, ended, kicked, fast, fixRef, hasFix, takeSteps, fix, geo } = o;
  const cb = useRef(o);
  useEffect(() => {
    cb.current = o;
  });

  const inflight = useRef(false);
  const sock = useRef<LiveSocket | null>(null);
  const lastSent = useRef<number | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wsReady, setWsReady] = useState(false);
  const tickRef = useRef<() => void>(() => {});
  const statusBusy = useRef(false);
  const statusAt = useRef<number | null>(null);
  const statusLater = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** What the server has heard from us, geofence-wise (urgent check, ADR-038). */
  const [ledger] = useState(() => new SafetyLedger(MIN_FIX_GAP_MS));
  const geoRef = useRef(geo);
  useEffect(() => {
    geoRef.current = geo;
  }, [geo]);

  const fresh = useCallback(() => !!fixRef.current && Date.now() - fixRef.current.at <= STALE_FIX_MS, [fixRef]);

  const fetchStatus = useCallback(async (poll: boolean) => {
    if (statusBusy.current || statusLater.current) return;
    const wait = statusWaitMs({ now: Date.now(), lastAt: statusAt.current, poll, fast: cb.current.fast });
    if (wait > 0) {
      if (poll) return; // the next interval asks
      // A hint right after a request must not be lost: ask again at the earliest allowed moment.
      statusLater.current = setTimeout(() => {
        statusLater.current = null;
        tickRef.current();
      }, wait);
      return;
    }
    statusBusy.current = true;
    statusAt.current = Date.now();
    try {
      const v = await api.view(sessionId, { playerId, token });
      if (!fresh()) cb.current.onStatusView(v); // GPS is back: the next tick knows more
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      if (code === "ended") cb.current.onEnded();
      else if (code === "kicked") cb.current.onKicked();
    } finally {
      statusBusy.current = false;
    }
  }, [sessionId, playerId, token, fresh]);
  useEffect(
    () => () => {
      if (statusLater.current) clearTimeout(statusLater.current);
      statusLater.current = null;
    },
    [fetchStatus],
  );

  const httpTick = useCallback(async () => {
    const f = fixRef.current;
    if (!f || inflight.current || Date.now() - f.at > STALE_FIX_MS) return;
    inflight.current = true;
    const safety = fixSafety(f, geoRef.current);
    const urgent = ledger.urgent(safety, Date.now()) || undefined;
    ledger.sent(safety, Date.now());
    try {
      const v = await api.tick(sessionId, {
        playerId,
        token,
        lat: f.lat,
        lng: f.lng,
        acc: f.acc,
        speed: f.speed,
        ts: Date.now(), // send time: orders requests; the same fix may be re-sent while standing still
        steps: takeSteps() || undefined,
        urgent,
      });
      ledger.answered();
      cb.current.onView(v);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      if (code === "ended") cb.current.onEnded();
      else if (code === "kicked") cb.current.onKicked();
      // network/timeout/stale: the next tick tries again
      ledger.lost();
    } finally {
      inflight.current = false;
    }
  }, [sessionId, playerId, token, fixRef, takeSteps, ledger]);

  const wsSend = useCallback((): boolean => {
    const s = sock.current;
    if (!s || s.state !== "ready") return false;
    const f = fixRef.current;
    if (!f || Date.now() - f.at > STALE_FIX_MS) return true; // nothing fresh to say; not a transport failure
    const safety = fixSafety(f, geoRef.current);
    const urgent = ledger.urgent(safety, Date.now());
    const wait = urgent ? 0 : fixDelayMs(Date.now(), lastSent.current);
    if (wait > 0) {
      // Too soon after the last fix: send one at the earliest allowed moment.
      if (!pending.current) {
        pending.current = setTimeout(() => {
          pending.current = null;
          tickRef.current();
        }, wait);
      }
      return true;
    }
    const ok = s.send({
      lat: f.lat,
      lng: f.lng,
      acc: f.acc,
      speed: f.speed,
      ts: Date.now(),
      steps: takeSteps() || undefined,
      urgent: urgent || undefined,
    });
    if (ok) {
      lastSent.current = Date.now();
      ledger.sent(safety, Date.now());
      // An urgent fix just went out with the newest position: a deferred one has nothing to add.
      if (urgent && pending.current) {
        clearTimeout(pending.current);
        pending.current = null;
      }
    }
    return ok;
  }, [fixRef, takeSteps, ledger]);

  /** `poll` = the regular interval, not a hint or something the pupil did. */
  const tickNow = useCallback((poll = false) => {
    if (!fresh()) {
      void fetchStatus(poll);
      return;
    }
    if (wsSend()) return;
    void httpTick();
  }, [fresh, fetchStatus, wsSend, httpTick]);
  useEffect(() => {
    tickRef.current = tickNow;
  });

  // The socket itself.
  const wanted = !!live && ready && !ended && !kicked;
  const path = live?.path ?? null;
  useEffect(() => {
    if (!wanted || !path) return;
    const onMsg = (m: ServerMsg) => {
      if (m.t === "view") {
        ledger.answered();
        cb.current.onView(m.v as unknown as TickView);
      } else if (m.t === "hint") tickRef.current();
      else if (m.t === "err") {
        if (m.error === "ended") cb.current.onEnded();
        else if (m.error === "kicked") cb.current.onKicked();
      }
    };
    const s = new LiveSocket({
      path,
      auth: { t: "auth", role: "player", playerId, token },
      onMsg,
      onState: (state, d) => {
        setWsReady(state === "ready");
        if (state === "ready") {
          tickRef.current(); // first fix over the socket right away
          return;
        }
        ledger.lost(); // whatever was on its way is gone
        if (d?.code === CLOSE.ended) cb.current.onEnded();
        else if (d?.code === CLOSE.kicked) cb.current.onKicked();
        // Not ready any more (dropped, not_found, auth, disabled): HTTP takes over at once.
        else if (state === "closed" || state === "disabled") tickRef.current();
      },
    });
    sock.current = s;
    return () => {
      s.close();
      if (sock.current === s) sock.current = null;
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
      setWsReady(false);
    };
  }, [wanted, path, playerId, token, ledger]);

  useEffect(() => {
    if (!ready || ended || kicked) return;
    const first = setTimeout(() => tickNow(), 0);
    const iv = setInterval(() => tickNow(true), fast ? FAST_MS : SLOW_MS);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
    };
  }, [ready, ended, kicked, fast, tickNow]);

  // Safety first (rule 4, ADR-038): a GPS fix that starts or escalates a geofence
  // or forbidden-zone alarm goes out now, not on the next 2 s interval.
  useEffect(() => {
    if (!ready || ended || kicked || !fix) return;
    if (ledger.urgent(fixSafety(fix, geoRef.current), Date.now())) tickNow();
  }, [fix, ready, ended, kicked, tickNow, ledger]);

  // First fix after «Jeg er klar»: report at once instead of waiting a full interval.
  useEffect(() => {
    if (ready && hasFix) tickNow();
  }, [ready, hasFix, tickNow]);

  // Supabase hints only while we are on HTTP; the socket pushes its own.
  const onHint = useCallback(() => tickNow(), [tickNow]);
  const viaChannel = ready && !wsReady;
  useChannel(viaChannel ? channels.all(sessionId) : null, onHint);
  useChannel(viaChannel ? channels.player(sessionId, playerId) : null, onHint);

  return { tickNow };
}
