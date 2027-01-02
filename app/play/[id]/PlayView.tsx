"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { Map as MlMap, Marker } from "maplibre-gl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { ApiError, api, type LiveView, type PlayerBootstrap, type PostView, type RoundSummary, type TagView, type TickView } from "@/lib/client/api";
import { cue } from "@/lib/client/feedback";
import { QRCode } from "@/lib/client/QRCode";
import { QrScanner } from "@/lib/client/QrScanner";
import { identity, type StoredPlayer } from "@/lib/client/identity";
import { useDeviceGps, useSimGps, useWakeLock, vibrate, type Fix, type GpsState, type SimControls } from "@/lib/client/gps";
import { playBuzzer, playDing, unlockAudio } from "@/lib/client/sound";
import { speakKey, speakLines, unlockVoice, voiceLinesFor } from "@/lib/client/voice";
import { deniedCovers, mergeStatusView } from "@/lib/client/statusView";
import { addTeacherMessage, markMessagesRead, readMessageIds, type TeacherMessage } from "@/lib/client/teacherMessages";
import { bootFailure, bootRetryMs, forgetsPlayer } from "@/lib/client/boot";
import { contactLimitMs, contactLost, effectiveSafety, freshFix } from "@/lib/client/contact";
import { sosPosition, sosScreen } from "@/lib/client/sosSend";
import { DeniedScreen, ReadySafety, SosButton, SosOverlay } from "./Sos";
import { useLiveTick } from "./useLiveTick";
import { no } from "@/lib/locale/no";
import { bearing, haversine, wayOut } from "@/lib/geo";
import { addEventLayer, addMeLayer, addPlingLayer, addPostsLayer, addRadarLayer, addRevealedLayer, addSessionLayers, addTeamLayer, addZoneLayer, boundsOf, setEvent, setMe, setPlings, setPosts, setRadar, setRevealed, setTeam, setZone } from "@/lib/map/layers";
import { loadMapLibre } from "@/lib/map/maplibre";
import { registerTileCache } from "@/lib/map/tile-cache";
import { kartverketStyle } from "@/lib/map/style";
import { formatClock, phaseLeftS, type PlanRound } from "@/lib/rules/game";
import { catchQr, parseCatch } from "@/lib/rules/tag";
import { SAFETY } from "@/lib/rules/safety";
import { zoneAt, type ZoneNow, type ZoneState } from "@/lib/rules/zone";
import { EVENTS, nextBadgeToast, type Powerup } from "@/lib/rules/events";
import type { Badge } from "@/lib/rules/game";
import { EventStrip, PowerBar } from "./EventCard";
import { HotColdBar } from "./HotColdBar";
import { TeamMsgBar, TeamStrip } from "./TeamCard";
import { QuizCard } from "./QuizCard";
import { useTurn } from "./useTurn";
import { useSos } from "./useSos";
import { TeacherCard } from "./TeacherCard";
import { gameNews, hasEventsOn, playChrome, sessionTotals, type SessionTotals } from "@/lib/client/playChrome";
import {
  bestStreakS, hunterAlert, liveWarning, multLabel, newFlashPosts, revealedForMap, ringFraction, ringTone,
  sendAway, shouldSendAway, showLiveRing, soonestFlash, warnLeftS, type RingTone,
} from "@/lib/client/liveRing";
import { requestMotion, useStepCounter } from "@/lib/client/steps";
import { TEAMS, type TeamMsgKind } from "@/lib/rules/teams";
import { CeremonyScreen } from "@/lib/client/Ceremony";
import { parseQr } from "@/lib/qr";
import { Button, Toast, buttonClass, cx, prefersReducedMotion, useCountUp } from "@/lib/client/ui";
import {
  IconAlert,
  IconArrowRight,
  IconArrowUp,
  IconBan,
  IconCamera,
  IconCheck,
  IconEye,
  IconLocate,
  IconLock,
  IconPause,
  IconPhone,
  IconQr,
  IconShape,
  IconShrink,
  IconUsers,
  IconZap,
} from "@/lib/client/ui/icons";
import { Brand, RoleMark, Stempel } from "@/lib/client/ui/brand";
import { BADGE_ICONS, IconMedal, type Icon } from "./icons";

registerTileCache();
const t = no.play;

function roundTitle(r: { mode: string; variant?: string | null; zone?: unknown; zoned?: boolean; team?: boolean }): string {
  const base = r.mode === "tag" ? t.variants[r.variant ?? "convert"] : t.modes[r.mode];
  const teamed = r.team === true && r.mode !== "flag" && r.mode !== "king" && r.mode !== "relay" ? base + t.teamTag : base;
  return r.zoned || r.zone === true ? teamed + t.zoneTag : teamed;
}
const SIM_ALLOWED = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_SIM_ENABLED === "1";

type Fatal = "lost" | "kicked" | "ended" | null;

export default function PlayView({ sessionId }: { sessionId: string }) {
  const params = useSearchParams();
  const simRequested = SIM_ALLOWED && params.get("simgps") === "1";

  const [me, setMeId] = useState<StoredPlayer | null | undefined>(undefined);
  const [boot, setBoot] = useState<PlayerBootstrap | null>(null);
  const [fatal, setFatal] = useState<Fatal>(null);

  useEffect(() => {
    const p = identity.player();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is client-only
    setMeId(p && p.sessionId === sessionId ? p : null);
  }, [sessionId]);

  /** The last attempt did not get through: say «Kobler til …» and go on trying. */
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    let busy = false;
    let done = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      if (cancelled || done || busy) return;
      if (timer) clearTimeout(timer);
      timer = null;
      busy = true;
      try {
        const b = await api.me(sessionId, me.playerId, me.token);
        if (cancelled) return;
        done = true;
        setBoot(b);
      } catch (e) {
        if (cancelled) return;
        const failure = bootFailure(e);
        if (failure === "retry") {
          setRetrying(true);
          timer = setTimeout(load, bootRetryMs(attempt++));
        } else {
          done = true;
          if (forgetsPlayer(e)) identity.clearPlayer();
          setFatal(failure);
        }
      } finally {
        busy = false;
      }
    };
    const now = () => {
      if (document.visibilityState === "visible") void load();
    };
    void load();
    window.addEventListener("online", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [me, sessionId]);

  if (me === undefined) return <main className="theme-dark min-h-dvh bg-ink" />;
  if (me === null || fatal === "lost") return <Fullscreen tone="neutral" title={t.sessionLost} link />;
  if (fatal === "kicked") return <Fullscreen tone="neutral" title={t.kicked} link />;
  if (fatal === "ended") return <Fullscreen tone="neutral" title={t.ended} body={t.endedBody} link />;
  if (!boot) return <Fullscreen tone="neutral" title={retrying ? t.connecting : t.gpsSearching} />;

  return simRequested ? <SimGame me={me} boot={boot} /> : <DeviceGame me={me} boot={boot} />;
}

function DeviceGame(props: { me: StoredPlayer; boot: PlayerBootstrap }) {
  const gps = useDeviceGps();
  return <Game {...props} gps={gps} />;
}

function SimGame(props: { me: StoredPlayer; boot: PlayerBootstrap }) {
  const gps = useSimGps(props.boot.geo.assembly);
  return <Game {...props} gps={gps} sim={gps.sim} />;
}

function Game({ me, boot, gps, sim }: { me: StoredPlayer; boot: PlayerBootstrap; gps: GpsState; sim?: SimControls }) {
  const sessionId = boot.sessionId;
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<TickView | null>(null);
  const [ended, setEnded] = useState(false);
  const [kicked, setKicked] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [toast, setToast] = useState<{ id: number; text: string; label?: string } | null>(null);
  const [teacherMsgs, setTeacherMsgs] = useState<TeacherMessage[]>([]);
  const [sosDismissed, setSosDismissed] = useState<string | null>(null);
  /** The SOS the server's view already showed at the last press (an old receipt). */
  const [sosBefore, setSosBefore] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: number; text: string; sub?: string; tone: FlashTone; stamp?: number } | null>(null);
  const [badgeToast, setBadgeToast] = useState<{ id: number; text: string } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [catching, setCatching] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [votedLocal, setVotedLocal] = useState(false);
  const [missionLocal, setMissionLocal] = useState<number | null>(null);   // «Ferdig» sent for this event no
  const [puBusy, setPuBusy] = useState(false);
  const [msgBusy, setMsgBusy] = useState(false);
  // 0012: step counter (opt-in on «Jeg er klar») and the question after a post.
  const [stepsOn, setStepsOn] = useState(false);
  const takeSteps = useStepCounter(stepsOn);
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizDone, setQuizDone] = useState<number | null>(null);
  const [offsetMs, setOffsetMs] = useState(0); // server − client clock (rule 6: server time is the truth)
  /** When the server last answered this phone (from «Jeg er klar»). */
  const [lastAnswerAt, setLastAnswerAt] = useState<number | null>(null);

  const fixRef = useRef<Fix | null>(null);
  const seenMsg = useRef<Set<number>>(new Set());
  const danger = useRef(false);
  const prev = useRef<TickView | null>(null);
  const seenGolden = useRef<Set<string>>(new Set());
  const seenFlash = useRef<Set<string>>(new Set());
  const awaySentAt = useRef<number | null>(null);
  const seenTeamMsg = useRef<Set<string>>(new Set());
  const beeped = useRef<string>("");
  // Badge toasts: at most one per 30 s (ADR-024); the rest wait here.
  const badgeQueue = useRef<Badge[]>([]);
  const badgeSeen = useRef<Set<Badge>>(new Set());
  const lastBadgeAt = useRef<number | null>(null);
  const queueBadges = useCallback((list: Badge[]) => {
    for (const b of list) {
      if (badgeSeen.current.has(b)) continue;
      badgeSeen.current.add(b);
      badgeQueue.current.push(b);
    }
  }, []);

  useEffect(() => {
    fixRef.current = gps.fix;
  }, [gps.fix]);

  useWakeLock(ready && !ended);

  // Nødknappen (rule 4): keeps sending until the server has it; see lib/client/sosSend.
  const tickAfterSos = useRef<() => void>(() => {});
  const sos = useSos({
    send: () => api.sos(sessionId, { playerId: me.playerId, token: me.token, ...sosPosition(fixRef.current, Date.now()) }),
    onSent: () => tickAfterSos.current(),
    over: ended || kicked,
  });
  const sosNow = sosScreen({ local: sos.state.phase, view: view?.sos, dismissed: sosDismissed, before: sosBefore });
  const sosOpen = sosNow !== null && sosNow !== "acked";

  // The session is over: forget this device's identity (PLAN §8 — nothing lingers).
  useEffect(() => {
    if (ended || kicked) identity.clearPlayer();
  }, [ended, kicked]);

  // 1 s clock for "GPS lost" and the toast.
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  // Game feedback for one tick response (sound + vibration + flash).
  // Safety cues (buzzer in the effect below) always win.
  const react = useCallback((view: TickView) => {
    const p = prev.current;
    prev.current = view;
    const claimed = view.claimed ?? view.scoreo?.claimed ?? null;
    if (claimed) {
      const gold = claimed.kind === "golden";
      cue(gold ? "golden" : "claim");
      // 0020: in a practice round the post is worth 0 and nothing counts.
      setFlash({ id: Date.now(), text: view.round?.practice ? no.practice.zero : t.claimed(claimed.value), sub: gold ? t.goldenClaimed : undefined, tone: gold ? "gold" : "claim", stamp: Math.max(0, view.stats.posts - 1) });
    } else if (view.lost) {
      cue("lost");
      setFlash({ id: Date.now(), text: t.lost, tone: "dim" });
    }
    for (const post of view.posts ?? []) {
      if (post.kind !== "golden" || seenGolden.current.has(post.id)) continue;
      seenGolden.current.add(post.id);
      if (!claimed) cue("golden");
      setToast({ id: Date.now(), text: t.golden });
    }
    // 0024 lynpost: a new short-lived post gets the golden post's treatment (sound + toast).
    for (const post of newFlashPosts(view.posts, seenFlash.current)) {
      seenFlash.current.add(post.id);
      if (!claimed) cue("golden");
      setToast({ id: Date.now(), text: no.live.flashToast(post.value), label: no.live.flashTitle });
    }
    // Every badge the server stored since the last tick — also those from the
    // teacher's mission confirmation or another request (0007).
    if (!p) view.stats.badges.forEach((b) => badgeSeen.current.add(b));
    else queueBadges(view.stats.badges.filter((b) => !p.stats.badges.includes(b)));
    if (view.new_badges?.length) queueBadges(view.new_badges);
    // Events (0007): a new one gets attention; my result gets a flash.
    const ev = view.event ?? null;
    const pev = p?.event ?? null;
    if (ev && !ev.done && (!pev || pev.no !== ev.no)) {
      cue("golden");
      setToast({ id: Date.now(), text: no.events.kinds[ev.kind], label: no.events.title });
    }
    if (ev?.me && (!pev || pev.no !== ev.no || pev.me?.state !== ev.me.state) && ev.me.state !== "pending") {
      cue("claim");
      setFlash({
        id: Date.now(),
        text: view.round?.practice ? no.practice.zero : `+${ev.me.points}`,
        sub: ev.me.powerup ? no.events.gotPowerup(no.events.powerups[ev.me.powerup]) : no.events.kinds[ev.kind],
        tone: "gold",
      });
    }
    const storm = ev?.kind === "storm" || pev?.kind === "storm";
    // Smittejakt: my role flipped without me catching anyone → I was caught (not a storm swap).
    if (!storm && p && p.status === "live" && view.status === "live" && p.role === "prey" && view.role === "hunter") {
      cue("caught");
      setFlash({ id: Date.now(), text: t.nowHunter, sub: t.caughtYou, tone: "hunter" });
    }
    if (view.tag?.hunter_close && !p?.tag?.hunter_close) {
      // 0024: a hunter within 30 m: the danger cue twice (iOS has no vibration, so it must be audible).
      cue("danger");
      setTimeout(() => cue("danger"), 260);
    } else if (view.tag?.hunter_near && !p?.tag?.hunter_near) cue("danger");
    // 0013 Revejakt: I caught the fox → I am the fox now.
    if (!storm && view.tag?.fox && p && p.status === "live" && view.status === "live" && p.role === "hunter" && view.role === "prey") {
      cue("golden");
      setFlash({ id: Date.now(), text: no.fox.became, tone: "gold" });
    }
    // 0013 Stafett: post reached, leg done.
    if (view.relay && p?.relay && p.round?.idx === view.round?.idx) {
      if (view.relay.back && !p.relay.back && view.relay.post !== null) {
        cue("claim");
        setFlash({ id: Date.now(), text: no.relay.postTaken(5), tone: "claim" });
      } else if (view.relay.legs > p.relay.legs) {
        cue("golden");
        setToast({ id: Date.now(), text: no.relay.legDone, label: no.relay.title });
      } else if (view.relay.post !== null && p.relay.post === null) {
        cue("go");
        setToast({ id: Date.now(), text: no.relay.run, label: no.relay.title });
      }
    }
    // Ceremony: fanfare on every reveal, extra buzz when it is me.
    if (view.ceremony && p?.ceremony && view.ceremony.step > p.ceremony.step && view.ceremony.step <= view.ceremony.total) {
      const latest = view.ceremony.revealed[view.ceremony.revealed.length - 1];
      cue("reveal");
      if (latest?.entries.some((e) => e.me)) setTimeout(() => cue("badge"), 600);
    }
    // Krympende sone: +5 for being inside at a shrink, alarm tone when I drop out.
    if (view.zone && p?.zone && view.status === "live") {
      if (view.zone.hits > p.zone.hits) {
        cue("claim");
        setFlash({ id: Date.now(), text: "+5", sub: t.zoneBonus, tone: "ok" });
      } else if (!view.zone.inside && p.zone.inside) cue("danger");
    }
    // Teams (0009): teammates' quick messages, flags won/lost, the hill moving.
    const myTeam = view.team?.n;
    for (const m of view.team?.msgs ?? []) {
      const key = `${m.nickname}|${m.at}`;
      if (seenTeamMsg.current.has(key)) continue;
      seenTeamMsg.current.add(key);
      if (m.me || !p) continue;
      setToast({ id: Date.now(), text: no.teams.msgFrom(m.nickname, no.teams.msgs[m.kind] ?? m.kind), label: no.teams.msgTitle });
      playDing();
      vibrate(m.kind === "help" ? [200, 100, 200] : 150);
    }
    const pFlags = p?.round?.idx === view.round?.idx ? (p?.round?.flags ?? []) : [];
    for (const f of view.round?.flags ?? []) {
      const was = pFlags.find((x) => x.n === f.n)?.owner ?? null;
      if (myTeam === undefined || !p || was === f.owner) continue;
      if (f.owner === myTeam) {
        cue("golden");
        setFlash({ id: Date.now(), text: no.teams.flagWon, tone: "gold" });
      } else if (was === myTeam) {
        cue("lost");
        setToast({ id: Date.now(), text: no.teams.flagLost, label: no.teams.msgTitle });
      }
    }
    if (view.round?.hill && p?.round?.hill && p.round.idx === view.round.idx && view.round.hill.no > p.round.hill.no) {
      cue("golden");
      setToast({ id: Date.now(), text: no.teams.hillMoved, label: no.teams.msgTitle });
    }
    if (p && p.status !== view.status) {
      if (view.status === "live" && (p.status === "countdown" || p.status === "breather")) cue("go");
      if (p.status === "live" && (view.status === "breather" || view.status === "gathering")) cue("roundEnd");
    }

    // Talte varsler (9.3): bare et tillegg, og bare når læreren har slått det på.
    // Feil her skal aldri påvirke lyd, vibrasjon eller blink over.
    try {
      speakLines(voiceLinesFor(p, view, { storm }));
    } catch {
      /* ingen tale */
    }

  }, [queueBadges]);

  const status = view?.status ?? boot.status;
  const fast = status === "live" || status === "gathering" || status === "countdown" || status === "ceremony";

  const onView = useCallback(
    (v: TickView) => {
      setOffsetMs(Date.parse(v.server_now) - Date.now());
      setLastAnswerAt(Date.now());
      setView(v);
      react(v);
      if (v.status === "ended") setEnded(true);
    },
    [react],
  );
  const onStatusView = useCallback(
    (v: TickView) => {
      setLastAnswerAt(Date.now());
      const merged = mergeStatusView(prev.current, v);
      if (merged) onView(merged);
    },
    [onView],
  );
  const onEnded = useCallback(() => setEnded(true), []);
  const onKicked = useCallback(() => setKicked(true), []);
  const tickFn = useLiveTick({
    sessionId,
    playerId: me.playerId,
    token: me.token,
    live: boot.live,
    ready,
    ended,
    kicked,
    fast,
    fixRef,
    hasFix: gps.fix !== null,
    fix: gps.fix,
    geo: boot.geo,
    takeSteps,
    onView,
    onStatusView,
    onEnded,
    onKicked,
  }).tickNow;
  const tickNow = tickFn;
  useEffect(() => {
    tickAfterSos.current = () => void tickNow();
  }, [tickNow]);

  // Tick the moment the current phase ends (countdown → round → breather), so
  // the screen flips with the server instead of on the next 10 s interval.
  const phaseEnds = view?.round?.frozen ? null : (view?.round?.phase_ends_at ?? null);
  useEffect(() => {
    if (!ready || !phaseEnds) return;
    const ms = Date.parse(phaseEnds) - (Date.now() + offsetMs) + 300;
    if (ms < 0 || ms > 30 * 60_000) return;
    const tm = setTimeout(() => void tickNow(), ms);
    return () => clearTimeout(tm);
  }, [ready, phaseEnds, offsetMs, tickNow]);

  // Back from a locked screen (breather in the pocket): report as soon as GPS has a fresh fix.
  useEffect(() => {
    if (!ready) return;
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      unlockAudio();
      // Just back: give the first answer a few seconds before saying there is no contact.
      setLastAnswerAt((at) => at === null ? at : Math.max(at, Date.now() - 2000));
      setTimeout(() => void tickNow(), 1500);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [ready, tickNow]);

  // 0024: tell the server the page was hidden (locked screen), so the teacher can see a lock label.
  // sendBeacon survives the page going to the background; the token travels in the body only.
  useEffect(() => {
    const send = () => {
      const nowMs = Date.now();
      if (!shouldSendAway({ ready, ended, kicked, status, lastSentAt: awaySentAt.current, nowMs })) return;
      awaySentAt.current = nowMs;
      sendAway(sessionId, me.token);
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") send();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", send);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", send);
    };
  }, [ready, ended, kicked, status, sessionId, me.token]);

  // 0024 forvarsel: from 10 s without GPS, a streak/«you become visible» strip. Sound only when no
  // safety tone or SOS is on: the strip sits under the banner and never replaces it (rule 4).
  const warnFixAgeS = gps.fix ? (now - gps.fix.at) / 1000 : Infinity;
  const warnKind = liveWarning({
    fixAgeS: warnFixAgeS,
    status,
    live: view?.live,
    tag: view?.tag ?? null,
    role: view?.role,
    hidePending: view?.tag?.variant === "hide" && view.tag.hide?.released === false,
  });
  // Without contact the phone warns from its own position (rule 4).
  const lost = ready && contactLost(lastAnswerAt, now, contactLimitMs({ fast, freshFix: freshFix(gps.fix, now) }));
  const safety = effectiveSafety({ server: view?.safety, lost, fix: gps.fix, geo: boot.geo, now });
  const inDanger = safety.forbidden || safety.geofence >= 2;

  const warned = useRef<string | null>(null);
  const warnQuiet = sosOpen || inDanger;
  useEffect(() => {
    if (warnKind && warned.current !== warnKind && !warnQuiet) cue("beep");
    warned.current = warnKind;
  }, [warnKind, warnQuiet]);

  // Feedback: buzzer + vibration when entering danger.
  useEffect(() => {
    if (inDanger && !danger.current) {
      playBuzzer();
      vibrate([300, 150, 300]);
    }
    danger.current = inDanger;
  }, [inDanger]);

  // A ding for new messages.
  useEffect(() => {
    if (!view) return;
    const read = view.messages.length ? readMessageIds(sessionId) : null;
    for (const m of view.messages) {
      if (seenMsg.current.has(m.id) || read?.has(m.id)) continue;
      seenMsg.current.add(m.id);
      setTeacherMsgs((unread) => addTeacherMessage(unread, m));
      // The full-screen scanners and my code would hide it.
      setScanning(false);
      setCatching(false);
      setShowCode(false);
      playDing();
      vibrate(200);
    }
  }, [view, sessionId]);

  useEffect(() => {
    if (!toast) return;
    const tm = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(tm);
  }, [toast]);
  useEffect(() => {
    if (!flash) return;
    const tm = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(tm);
  }, [flash]);
  useEffect(() => {
    if (!badgeToast) return;
    const tm = setTimeout(() => setBadgeToast(null), 5000);
    return () => clearTimeout(tm);
  }, [badgeToast]);

  // 3-2-1 beeps at the end of the countdown (from server time).
  const leftNow = phaseLeftS(view?.round?.phase_ends_at, offsetMs, now);
  useEffect(() => {
    if (status !== "countdown" || leftNow === null || leftNow < 1 || leftNow > 3) return;
    const key = `${view?.round?.idx}:${leftNow}`;
    if (beeped.current === key) return;
    beeped.current = key;
    cue("beep");
  }, [status, leftNow, view?.round?.idx]);

  // Zone: one beep when the next circle is announced (20 s before), from server time.
  const zoneState: ZoneState | null = view && (view.status === "live" || view.status === "paused") ? (view.round?.zone ?? null) : null;
  const zn: ZoneNow | null = zoneState ? zoneAt(zoneState, now + offsetMs) : null;
  const zoneWarnKey = zn?.warn && view?.status === "live" ? `${view.round?.idx}:${zn.phase}` : null;
  const zoneWarned = useRef<string | null>(null);
  const voiceOnRef = useRef(false);
  useEffect(() => {
    voiceOnRef.current = view?.voice === true;
  }, [view?.voice]);
  useEffect(() => {
    if (!zoneWarnKey || zoneWarned.current === zoneWarnKey) return;
    zoneWarned.current = zoneWarnKey;
    cue("beep");
    if (voiceOnRef.current) speakKey("zoneShrink");
  }, [zoneWarnKey]);

  const onCatch = useCallback(
    async (text: string) => {
      const code = parseCatch(text);
      if (!code || scanBusy) {
        if (!code) setFlash({ id: Date.now(), text: t.catchErr.bad_code, tone: "dim" });
        return;
      }
      setScanBusy(true);
      try {
        const r = await api.catch(sessionId, { playerId: me.playerId, token: me.token, code });
        setCatching(false);
        cue("claim");
        setFlash({
          id: Date.now(),
          text: view?.round?.practice ? `${r.nickname}, ${no.practice.zero}` : t.caught(r.nickname, r.points),
          sub: r.last ? t.lastCaught : r.variant === "swap" ? t.nowPrey : undefined,
          tone: "hunter",
        });
        queueBadges(r.newBadges);
        void tickNow();
      } catch (e) {
        const c = e instanceof ApiError ? e.code : "";
        setFlash({ id: Date.now(), text: t.catchErr[c] ?? t.qrError, tone: "dim" });
      } finally {
        setTimeout(() => setScanBusy(false), 1200);
      }
    },
    [me.playerId, me.token, scanBusy, sessionId, tickNow, queueBadges, view],
  );

  const onScan = useCallback(
    async (text: string) => {
      const code = parseQr(text, sessionId);
      if (!code || scanBusy) {
        if (!code) setFlash({ id: Date.now(), text: t.qrBad, tone: "dim" });
        return;
      }
      setScanBusy(true);
      try {
        const r = await api.qr(sessionId, { playerId: me.playerId, token: me.token, code });
        setScanning(false);
        if (r.already) {
          setFlash({ id: Date.now(), text: t.qrPost(r.n), sub: r.mission ? no.events.kinds.mission : t.qrAlready, tone: "dim" });
        } else {
          cue("claim");
          setFlash({ id: Date.now(), text: view?.round?.practice ? no.practice.zero : t.qrOk(r.value, r.first), sub: r.mission ? no.events.confirmed(r.value) : t.qrPost(r.n), tone: "claim", stamp: r.n });
          queueBadges(r.newBadges);
        }
        void tickNow();
      } catch (e) {
        const code2 = e instanceof ApiError ? e.code : "";
        setFlash({
          id: Date.now(),
          text: code2 === "bad_code" ? t.qrBad : code2 === "not_now" ? t.qrNotNow : code2 === "too_far" ? t.qrTooFar : t.qrError,
          tone: "dim",
        });
      } finally {
        setTimeout(() => setScanBusy(false), 1200);   // don't re-scan the same card instantly
      }
    },
    [me.playerId, me.token, scanBusy, sessionId, tickNow, queueBadges, view],
  );

  // Badge queue → one toast per badge_gap_s (the 1 s clock drives it).
  useEffect(() => {
    const { show, rest } = nextBadgeToast(badgeQueue.current, lastBadgeAt.current, now);
    if (!show) return;
    badgeQueue.current = rest;
    lastBadgeAt.current = now;
    cue("badge");
    setBadgeToast({ id: now, text: t.badges[show] ?? show });
  }, [now]);

  const firePowerup = useCallback(
    async (kind: Powerup) => {
      if (puBusy) return;
      setPuBusy(true);
      unlockAudio();
      try {
        const r = await api.powerup(sessionId, { playerId: me.playerId, token: me.token, kind });
        cue("claim");
        setFlash({ id: Date.now(), text: no.events.powerups[kind], sub: no.events.powerupHelp[kind], tone: "gold" });
        queueBadges(r.newBadges);
        void tickNow();
      } catch (e) {
        const c = e instanceof ApiError ? e.code : "";
        setFlash({ id: Date.now(), text: no.events.puErrors[c] ?? t.qrError, tone: "dim" });
      } finally {
        setPuBusy(false);
      }
    },
    [me.playerId, me.token, puBusy, sessionId, tickNow, queueBadges],
  );

  const sendTeamMsg = useCallback(
    async (kind: TeamMsgKind) => {
      if (msgBusy) return;
      setMsgBusy(true);
      unlockAudio();
      try {
        await api.teamMsg(sessionId, { playerId: me.playerId, token: me.token, kind });
        cue("claim");
        void tickNow();
      } catch (e) {
        const c = e instanceof ApiError ? e.code : "";
        setFlash({ id: Date.now(), text: no.teams.msgErrors[c] ?? t.qrError, tone: "dim" });
      } finally {
        // One message per msg_gap_s (the server enforces it too).
        setTimeout(() => setMsgBusy(false), TEAMS.msg_gap_s * 1000);
      }
    },
    [me.playerId, me.token, msgBusy, sessionId, tickNow],
  );

  const sendMissionDone = useCallback(
    async (evNo: number) => {
      setMissionLocal(evNo);
      try {
        await api.missionDone(sessionId, { playerId: me.playerId, token: me.token });
        void tickNow();
      } catch (e) {
        setMissionLocal(null);
        const c = e instanceof ApiError ? e.code : "";
        setFlash({ id: Date.now(), text: no.events.errors[c] ?? t.qrError, tone: "dim" });
      }
    },
    [me.playerId, me.token, sessionId, tickNow],
  );

  // The server's view has the last word: an open SOS is «sent»; an answered one ends the
  // sending, and the green receipt closes itself after 10 s.
  const viewSosId = view?.sos?.id ?? null;
  const viewSosAcked = view?.sos?.acked ?? false;
  const { confirm: confirmSos, reset: resetSos } = sos;
  useEffect(() => {
    if (!viewSosId) return;
    if (!viewSosAcked) confirmSos();
    else if (viewSosId !== sosBefore) resetSos();
  }, [viewSosId, viewSosAcked, sosBefore, confirmSos, resetSos]);
  useEffect(() => {
    if (!viewSosId || !viewSosAcked) return;
    const close = setTimeout(() => setSosDismissed(viewSosId), 10_000);
    return () => clearTimeout(close);
  }, [viewSosId, viewSosAcked]);

  // Back after a reload in a running session: «Jeg er klar» has no tick, so the screen is
  // fetched here, once, and while an SOS is open (the teacher's answer must show).
  const inSession = boot.status !== "lobby";
  const sosActive = sosNow !== null;
  useEffect(() => {
    if (ready || ended || kicked || (!inSession && !sosActive)) return;
    let stopped = false;
    const ask = () =>
      api
        .view(sessionId, { playerId: me.playerId, token: me.token })
        .then((v) => {
          if (!stopped) onStatusView(v);
        })
        .catch((e) => {
          const code = e instanceof ApiError ? e.code : "";
          if (code === "ended") onEnded();
          else if (code === "kicked") onKicked();
        });
    void ask();
    const iv = sosActive ? setInterval(ask, 4000) : null;
    return () => {
      stopped = true;
      if (iv) clearInterval(iv);
    };
  }, [ready, ended, kicked, inSession, sosActive, sessionId, me.playerId, me.token, onStatusView, onEnded, onKicked]);

  function sendSos() {
    setSosBefore(view?.sos?.id ?? null);
    vibrate([100, 50, 100]);
    sos.fire();
  }

  const openScan = () => {
    unlockAudio();
    setScanning(true);
  };

  // «GO!» when a round starts (countdown/breather → live), from the server status.
  const [prevStatus, setPrevStatus] = useState(status);
  const [goKey, setGoKey] = useState(0);
  if (prevStatus !== status) {
    setPrevStatus(status);
    if (status === "live" && (prevStatus === "countdown" || prevStatus === "breather")) setGoKey(goKey + 1);
  }
  // Points tick up and bump when they rise. Display only: the server value is the truth.
  const pts = view?.stats.points ?? 0;
  const shownPts = useCountUp(pts);
  const [prevPts, setPrevPts] = useState(pts);
  const [ptsBump, setPtsBump] = useState(0);
  if (prevPts !== pts) {
    setPrevPts(pts);
    if (pts > prevPts) setPtsBump(ptsBump + 1);
  }
  const readTeacher = useCallback(() => {
    markMessagesRead(sessionId, seenMsg.current);
    setTeacherMsgs([]);
  }, [sessionId]);
  const badgeToastView = useMemo(() => (badgeToast ? { ...badgeToast, label: t.newBadge } : null), [badgeToast]);

  if (kicked) return <Fullscreen tone="neutral" title={t.kicked} link />;
  if (ended) {
    return <Fullscreen tone="neutral" title={t.ended} body={t.endedBody} link />;
  }

  /** «Jeg er klar»: must run from a tap (iOS asks for sound, GPS and motion). */
  const startPlay = () => {
    unlockAudio();
    unlockVoice();
    gps.start();
    setReady(true);
    setLastAnswerAt(Date.now());
    // iOS asks for motion access only from a tap; a «no» just leaves the counter off.
    void requestMotion().then(setStepsOn);
  };

  if (!ready) {
    return (
      <ReadyScreen
        name={me.nickname}
        safety={
          status === "lobby" ? null : (
            <ReadySafety
              onSos={sendSos}
              sos={sosNow}
              sosFatal={sos.state.fatal}
              onSosRetry={sos.retry}
              onSosOk={() => view?.sos && setSosDismissed(view.sos.id)}
              onStartGps={startPlay}
              phone={boot.teacherPhone}
              messages={teacherMsgs}
              onMessagesOk={readTeacher}
            />
          )
        }
        error={gps.error}
        onReady={startPlay}
      />
    );
  }
  const sosAcked = sosNow === "acked";
  // Location switched off after joining: the help covers the game, never the SOS (rule 4).
  if (gps.error === "denied" && deniedCovers(status, view !== null)) {
    return (
      <DeniedScreen
        onRetry={() => gps.start()}
        onSos={sendSos}
        sos={sosNow}
        sosFatal={sos.state.fatal}
        onSosRetry={sos.retry}
        phone={boot.teacherPhone}
        messages={teacherMsgs}
        onMessagesOk={readTeacher}
        onSosOk={() => view?.sos && setSosDismissed(view.sos.id)}
      />
    );
  }

  const fixAge = gps.fix ? now - gps.fix.at : Infinity;
  const gpsLost = fixAge > SAFETY.signal_uncertain_s * 1000;

  const round = view?.round ?? null;
  const mode = round?.mode ?? "free";
  const left = phaseLeftS(round?.phase_ends_at, offsetMs, now);
  const so = status === "live" || status === "paused" ? (view?.scoreo ?? null) : null;
  const posts = status === "live" || status === "paused" ? (view?.posts ?? so?.posts ?? []) : [];
  const practice = view?.round?.practice === true;
  // 0020 Poengorientering: the clock counts to the time limit, then to the end of the return window.
  const soLimit = mode === "scoreo" ? (so?.limit_at ?? round?.scoreo?.limit_at ?? null) : null;
  const soPast = !!so?.past;
  const soLeft = soLimit && !soPast ? phaseLeftS(soLimit, offsetMs, now) : null;
  const nearest = nearestPost(gps.fix, posts);
  const summary = view?.summary ?? null;
  const playlistDone = status === "gathering" && !!summary && !!round && round.idx === round.count - 1;
  const tag: TagView | null = (status === "live" || status === "paused") && mode === "tag" ? (view?.tag ?? null) : null;
  const role = view?.role;
  const isHunter = !!tag && role === "hunter";
  const isPrey = !!tag && role === "prey";
  const immuneLeft = tag?.immune_until ? phaseLeftS(tag.immune_until, offsetMs, now) : null;
  // 0023 Gjemsel: seconds to the release (the server's clock; 0 = released).
  const isHide = tag?.variant === "hide";
  const hideLeft = isHide ? phaseLeftS(tag?.hide?.release_at ?? round?.hide?.release_at ?? null, offsetMs, now) : null;
  const hideWait = isHide && !!hideLeft && !tag?.hide?.released ? hideLeft : 0;
  const zoneOut = status === "live" && !!zn && view?.zone?.inside === false;
  const evView = view?.event ?? null;
  const team = view?.team ?? null;
  // Enkel start (C): one main thing at a time. Safety tones below are never touched by this.
  const chrome = playChrome({ mode, variant: round?.variant ?? tag?.variant ?? null, teamRound: !!round?.team, hasEvents: hasEventsOn(evView, view?.power) });
  const teamLive = (status === "live" || status === "paused") && !!round?.team;
  const teamMap = team && teamLive
    ? JSON.stringify({
        palette: team.palette,
        flags: round?.flags ?? null,
        hill: round?.hill ? { pos: round.hill.pos, r: round.hill.r, holder: round.hill.holder } : null,
        mates: team.mates ?? [],
        mateColor: team.color,
        relay: round?.relay
          ? { base: round.relay.base, r: round.relay.r, posts: round.relay.posts,
              target: !view?.relay || view.relay.post === null ? null : view.relay.back ? "base" : view.relay.post }
          : null,
        msgs: (team.msgs ?? []).filter((m) => !m.me).map((m) => ({ label: `${m.nickname}: ${no.teams.msgsPlain[m.kind] ?? ""}`, pos: m.pos })),
      })
    : null;
  // 0013 Revejakt: the fox sees the hunters near it (same dots as the radar power-up).
  const foxLive = isPrey && tag?.fox ? (tag.hunter_pos ?? []).map((h) => h.pos) : null;
  const sprintTarget = evView && !evView.done && evView.kind === "sprint" && !evView.me ? evView.target : null;
  const zoneEdge = zn && zoneState && gps.fix
    ? { m: Math.max(0, Math.round(haversine([gps.fix.lng, gps.fix.lat], [zoneState.c.lng, zoneState.c.lat]) - zn.r)),
        deg: bearing([gps.fix.lng, gps.fix.lat], [zoneState.c.lng, zoneState.c.lat]) }
    : null;

  // Banner: one main message, most urgent first (safety beats game).
  let tone: Tone = "neutral";
  let title: string = t.lobby;
  let body: string | undefined = t.lobbyHint;
  let edge = false;
  if (status === "countdown" && round) {
    tone = "warn";
    title = t.countdown;
    body = `${t.roundOf(round.idx + 1, round.count)}, ${roundTitle(round)}`;
  }
  if (status === "live" && isHunter && isHide) {
    // 0023 Gjemsel: wait at the assembly point, then seek.
    tone = "hunter";
    title = hideWait ? no.hide.waitTitle : no.hide.seekTitle;
    body = hideWait ? no.hide.waitBody(hideWait) : tag?.hide?.still?.length ? no.hide.pling(tag.hide.still.length) : no.hide.seekHint;
  } else if (status === "live" && isPrey && isHide) {
    tone = "prey";
    title = no.hide.hideTitle;
    body = hideWait ? no.hide.hideHead(hideWait) : no.hide.hideHint;
  } else if (status === "live" && isHunter && tag?.fox) {
    // 0013 Revejakt: everybody hunts the one fox.
    tone = "hunter";
    title = no.fox.hunt;
    body = tag.prey_near ? t.preyNear(tag.prey_near) : tag.radar?.length ? no.fox.seen(Math.min(...tag.radar.map((r) => r.age_s))) : t.modeHint.fox;
  } else if (status === "live" && isPrey && tag?.fox) {
    tone = "fox";
    title = no.fox.you;
    body = immuneLeft ? t.immune(immuneLeft) : tag.hunter_pos?.length ? no.fox.hunters(tag.hunter_pos.length) : no.fox.noHunters;
  } else if (status === "live" && isHunter && tag) {
    tone = "hunter";
    title = t.hunter;
    body = tag.prey_near ? t.preyNear(tag.prey_near) : t.hunterHint;
  } else if (status === "live" && isPrey && tag) {
    tone = "prey";
    title = t.prey;
    body = immuneLeft ? t.immune(immuneLeft) : t.preyHint;
  } else if (status === "live" && mode === "scoreo" && so && soPast) {
    // Time limit passed: everybody back to the assembly point; each started 10 s costs points.
    tone = so.arrived ? "ok" : "warn";
    title = so.arrived ? no.scoreo.inTime : no.scoreo.back;
    body = so.arrived ? no.scoreo.arrivedLate(so.penalty ?? 0) : `${no.scoreo.backM(so.home_m ?? 0)}, ${no.scoreo.late(Math.max(0, Math.round(-(phaseLeftS(so.limit_at ?? null, offsetMs, now) ?? 0))))}`;
  } else if (status === "live") {
    tone = practice ? "practice" : mode === "posts" || mode === "scoreo" ? "posts" : teamLive && team ? "team" : "live";
    title = roundTitle(round ?? { mode });
    body =
      practice && !view?.claim ? practiceHint(mode, role, !!round?.qr, !!nearest)
      : mode === "scoreo" && !view?.claim && !view?.scoreo?.claim ? (so ? no.scoreo.got(so.got ?? 0, so.total ?? 0) : t.modeHint.scoreo)
      : view?.claim || view?.scoreo?.claim ? t.claiming
            : left !== null && round && left > round.duration_s - 10 ? t.modeHint[mode]
      : round && !practice ? t.roundOf(round.idx + 1, round.count)
      : undefined;
  }
  if ((status === "live" || status === "paused") && role === "referee") {
    tone = "practice";
    title = t.referee;
    body = t.refereeHint;
  }
  if (status === "breather") {
    tone = "pause";
    title = t.breather;
    body = t.breatherBody;
  }
  if (status === "paused") {
    tone = "pause";
    title = t.paused;
    body = t.pausedBody;
  }
  if (status === "gathering" && view?.gather) {
    tone = view.gather.checked_in ? "ok" : "warn";
    title = view.gather.checked_in ? t.checkedIn : playlistDone ? t.done : t.gather;
    body = view.gather.checked_in ? undefined : view.gather.distance_m === null ? t.gatherNoGps : t.gatherBody(view.gather.distance_m);
  }
  if (status !== "lobby") {
    if (safety.geofence === 1) edge = true; // its own strip on the map

    if (safety.geofence >= 2) {
      tone = "outside";
      title = t.outside;
      body = t.outsideBody;
    }
    if (safety.forbidden) {
      tone = "danger";
      title = t.forbidden;
      body = t.forbiddenBody;
    }
  }

  // Safety tones (danger, outside) switch instantly: no colour fade, no entrance animation.
  const safetyTone = tone === "danger" || tone === "outside";
  // Rule 4: my code and the scanners fill the screen, so they close the moment there is danger or the round stops.
  if ((showCode || scanning || catching) && (safetyTone || status !== "live")) {
    setShowCode(false);
    setScanning(false);
    setCatching(false);
  }
  const closeAlert = hunterAlert(tag, !!immuneLeft);
  const flashSoon = status === "live" ? soonestFlash(posts, now, offsetMs) : null;
  const bestStreak = bestStreakS(view?.live ?? view?.stats);
  const showCompass = status === "live" && (mode === "posts" || (mode === "scoreo" && !soPast)) && !!nearest && !view?.claim && !safetyTone;
  // Where to go: out of danger first, then the assembly point, then the nearest post.
  const way = safetyTone && gps.fix ? wayOut([gps.fix.lng, gps.fix.lat], boot.geo, safety.forbidden) : null;
  const toAssembly = gps.fix && !gpsLost && !safetyTone && ((status === "gathering" && view?.gather && !view.gather.checked_in) || (status === "live" && soPast && !so?.arrived))
    ? dirOf(gps.fix, boot.geo.assembly)
    : null;
  const sittingOut = role === "sitting_out" && (status === "live" || status === "paused");
  // Full-screen states between the action. Never while a safety tone is on (rule 4).
  const cover: "countdown" | "pause" | "breather" | "sitting" | null =
    safetyTone || !view ? null
    : status === "countdown" && left !== null ? "countdown"
    : status === "paused" ? "pause"
    : status === "breather" ? "breather"
    : sittingOut ? "sitting"
    : null;
  const coverRole = status === "countdown" && round?.mode === "tag" && view?.tag ? role : undefined;
  const showClock = !!round && !safetyTone && (status === "live" || status === "paused" || status === "breather");
  const gpsAlert = gpsLost && (
    <p className="flex items-center gap-3 rounded-xl bg-warn px-4 py-3 text-xl font-black leading-tight text-on-accent" role="alert">
      <IconAlert size={28} className="flex-none" />
      {status === "gathering" ? t.gpsLostGather : t.gpsLost}
    </p>
  );
  const contactAlert = lost && (
    <p className="flex items-center gap-3 rounded-xl bg-warn px-4 py-3 text-xl font-black leading-tight text-on-accent" role="alert" data-testid="no-contact">
      <IconAlert size={28} className="flex-none" />
      {t.noContact}
    </p>
  );
  const teamTone = tone === "team" && team ? { background: team.color, color: teamInk(team.color) } : undefined;

  return (
    <div className="theme-dark relative flex h-dvh flex-col bg-ink text-txt">
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* 1. Who am I, how long: read in one second. */}
        <header
          className={cx("flex-none px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3", TONE_BG[tone], !safetyTone && "m-tone")}
          style={teamTone}
          role={safetyTone ? "alert" : undefined}
        >
          {status === "lobby" ? (
            <div className="px-1 pt-2 pb-3">
              <div className="flex items-center justify-between gap-3 text-base font-semibold">
                <GpsChip fix={gps.fix} lost={gpsLost} />
                <span className="min-w-0 truncate text-txt-dim">{me.nickname}</span>
              </div>
              <h1 className="mt-6 text-5xl font-black leading-none" data-testid="play-title">{title}</h1>
              {body && <p className="mt-3 text-xl text-txt-dim">{body}</p>}
            </div>
          ) : safetyTone ? (
            <div className="px-1 pt-2 pb-2">
              {tone === "danger" ? <IconBan size={60} strokeWidth={2.4} /> : <IconAlert size={60} strokeWidth={2.4} />}
              <h1 className="mt-2 text-5xl font-black leading-none [@media(max-height:700px)]:text-4xl" data-testid="play-title">{title}</h1>
              {body && <p className="mt-2 text-xl font-bold leading-snug">{body}</p>}
            </div>
          ) : (
            <div className="flex items-center gap-3">
              {toAssembly && <Arrow deg={toAssembly.deg} size={60} className={tone === "neutral" ? "text-gold" : ""} />}
              <div key={title} className="m-rise-in min-w-0 flex-1">
                <h1 className="text-[2.5rem] font-black leading-none [overflow-wrap:anywhere] [@media(max-height:700px)]:text-3xl" data-testid="play-title">{title}</h1>
                {body && <p className={cx("mt-1 font-semibold leading-snug", toAssembly ? "text-2xl" : "line-clamp-3 text-[1.05rem]")}>{body}</p>}
              </div>
              {showClock && (
                <div className="flex-none text-right">
                  <span className="sr-only">{soLeft !== null ? no.scoreo.limitLabel : t.timeLeft}</span>
                  <span className="font-display block text-[3.25rem] font-black leading-none tabular-nums [@media(max-height:700px)]:text-4xl" data-testid="clock">{formatClock(soLeft ?? left)}</span>
                </div>
              )}
            </div>
          )}
        </header>

        {/* 2. The map, with at most a few strips on top. */}
        <div className="relative min-h-0 flex-1 bg-[#f4f8ef]">
          <PlayerMap
            boot={boot}
            fix={gps.fix}
            posts={posts}
            activeId={view?.claim?.post_id ?? null}
            radar={isHunter ? (tag?.radar ?? []) : []}
            plings={isHunter && isHide ? (tag?.hide?.still ?? NO_PLINGS) : NO_PLINGS}
            revealed={isHunter ? revealedForMap(tag?.revealed).map((r) => ({ pos: r.pos, label: no.live.revealed(r.age_s) })) : NO_REVEALED}
            zoneLat={zoneState?.c.lat ?? null}
            zoneLng={zoneState?.c.lng ?? null}
            zoneR={zn?.r ?? null}
            zoneNextR={zn?.warn ? (zn.next?.r ?? null) : null}
            targetLat={sprintTarget?.lat ?? null}
            targetLng={sprintTarget?.lng ?? null}
            live={foxLive ?? tag?.radar_live ?? NO_LIVE}
            teamMap={teamMap}
            pulseLat={showCompass && nearest ? nearest.lat : null}
            pulseLng={showCompass && nearest ? nearest.lng : null}
            activePos={view?.claim ? (posts.find((p) => p.id === view.claim?.post_id)?.pos ?? null) : null}
          />
          {/* Edge glow: danger and zone in their own colour, hunters in magenta. */}
          <div
            aria-hidden
            className={cx(
              "pointer-events-none absolute inset-0 z-[4]",
              safetyTone || edge ? cx("ring-inset", safetyTone ? "animate-pulse ring-[14px]" : "ring-[10px]", tone === "danger" ? "ring-danger" : "ring-warn")
              : zoneOut ? "animate-pulse ring-[10px] ring-inset ring-hunter"
              : closeAlert === "close" ? "animate-pulse ring-[22px] ring-inset ring-hunter"
              : closeAlert === "near" ? "animate-pulse ring-[10px] ring-inset ring-hunter"
              : "",
            )}
          />
          <div className="pointer-events-none absolute inset-x-3 top-3 z-[6] flex max-h-[calc(100%-4.5rem)] flex-col gap-2 overflow-hidden [&>*]:pointer-events-auto">
            {gpsAlert}
            {contactAlert}
            {edge && !safetyTone && (
              <p className="flex items-center gap-3 rounded-xl bg-warn px-4 py-3 text-2xl font-black text-on-accent" role="alert">
                <IconAlert size={28} className="flex-none" />
                {t.nearEdge}
              </p>
            )}
            {zn && status === "live" && (zoneOut || zn.warn) && (
              <Strip icon={zoneOut ? IconAlert : IconShrink} tone="hunter" testId="zone-strip" title={zoneOut ? t.zoneOut : t.zoneShrinkIn(zn.next?.inS ?? 0)}
                sub={zoneOut && (view?.zone?.pen ?? 0) > 0 ? t.zoneLost(view!.zone!.pen) : undefined} />
            )}
            {warnKind && (
              <Strip icon={IconLock} tone="warn" testId="live-warning" title={warnKind === "reveal" ? no.live.warnReveal(warnLeftS(warnFixAgeS)) : no.live.warnStreak(warnLeftS(warnFixAgeS))} sub={no.live.warnHint} />
            )}
            {closeAlert && status === "live" && <Strip icon={IconAlert} tone="hunter" title={closeAlert === "close" ? no.live.hunterClose : t.hunterNear} />}
            {practice && (status === "live" || status === "paused") && (
              <p className="self-start rounded-lg bg-white px-3 py-1.5 text-base font-black text-on-accent" data-testid="practice-badge">
                {no.practice.badge}
              </p>
            )}
            {evView && chrome.eventStrip && (status === "live" || status === "paused") && (
              <EventStrip
                key={evView.no}
                ev={evView}
                fix={gps.fix}
                offsetMs={offsetMs}
                now={now}
                qr={!!round?.qr}
                pendingLocal={missionLocal === evView.no}
                onDone={() => void sendMissionDone(evView.no)}
                onScan={() => {
                  unlockAudio();
                  setScanning(true);
                }}
              />
            )}
            {flashSoon && !safetyTone && <Strip icon={IconZap} tone="warn" testId="flash-post" title={no.live.flashLeft(flashSoon.leftS)} />}
            {team && chrome.teamStrip && status !== "ceremony" && status !== "lobby" && (
              <TeamStrip team={team} round={round} fix={gps.fix} offsetMs={offsetMs} now={now} live={teamLive} relay={view?.relay ?? null} />
            )}
          </div>
          {/* Bottom left: my punch card, or how many hunt and run. */}
          {status === "live" && !safetyTone && (
            <div className="pointer-events-none absolute bottom-3 left-3 z-[5] flex flex-col items-start gap-2">
              {tag && (
                <span className="font-display flex items-center gap-1.5 rounded-lg border-2 border-on-accent bg-white px-2.5 py-1 text-base font-bold text-on-accent">
                  <IconUsers size={16} />
                  {tag.fox ? no.host.round.foxCounts(tag.hunters) : isHide ? no.hide.counts(tag.hunters, tag.prey) : t.counts(tag.hunters, tag.prey)}
                </span>
              )}
              {isHunter && (tag?.blackout || !!tag?.radar?.length) && (
                <span className="font-display rounded-lg border-2 border-on-accent bg-white px-2.5 py-1 text-base font-bold text-on-accent">
                  {tag?.blackout ? no.events.blackout : t.radarAge(Math.min(...(tag?.radar ?? []).map((x) => x.age_s)))}
                </span>
              )}
              {(mode === "posts" || mode === "scoreo") && !practice && <PunchCard posts={mode === "scoreo" ? (so?.got ?? 0) : (view?.stats.posts ?? 0)} />}
            </div>
          )}
          {sim && <SimPad sim={sim} />}
          {goKey > 0 && status === "live" && (
            <div className="pointer-events-none absolute inset-0 z-[5] grid place-items-center" aria-hidden>
              <p key={goKey} className="p-go text-[7.5rem] font-black leading-none text-gold [text-shadow:0_0_0_#10251d,3px_3px_0_#10251d]">
                {t.go}
              </p>
            </div>
          )}
          {playlistDone && view ? (
            <SessionCard totals={sessionTotals(view.stats)} bestStreak={bestStreak} scoreoLine={view?.scoreo?.done ? no.scoreo.done(view.scoreo.got ?? 0, view.scoreo.total ?? 0, view.scoreo.penalty ?? 0) : null} />
          ) : summary && status === "gathering" && (
            <SummaryCard summary={summary} next={null} practice={practice} scoreoLine={view?.scoreo?.done ? no.scoreo.done(view.scoreo.got ?? 0, view.scoreo.total ?? 0, view.scoreo.penalty ?? 0) : null} card />
          )}
        </div>

        {cover === "countdown" && round && (
          <Cover className={coverRole === "hunter" ? "bg-hunter text-white" : coverRole === "prey" ? "bg-prey text-white" : "bg-gold text-on-accent"}>
            {gpsAlert}
            {contactAlert}
            <p className="text-2xl font-bold">{t.roundOf(round.idx + 1, round.count)}: {roundTitle(round)}</p>
            <p className="font-display my-auto text-center text-[15rem] font-black leading-[0.9] tabular-nums [@media(max-height:700px)]:text-[10rem]" data-testid="countdown">
              <span key={left} className="m-pop inline-block">{left}</span>
            </p>
            <h1 className="text-6xl font-black leading-none" data-testid="play-title">{coverRole === "hunter" ? t.youHunter : coverRole === "prey" ? t.youPrey : t.countdown}</h1>
            <p className="text-xl font-semibold">{practice ? no.practice.badge : t.modeHint[round.variant && t.modeHint[round.variant] ? round.variant : round.mode]}</p>
          </Cover>
        )}
        {cover === "pause" && (
          <Cover className="items-center bg-warn text-center text-on-accent">
            {gpsAlert}
            {contactAlert}
            <div className="m-auto flex flex-col items-center gap-6">
              <svg width="140" height="140" viewBox="0 0 150 150" aria-hidden>
                <path d="M30 10h30v130H30zM90 10h30v130H90z" fill="currentColor" />
              </svg>
              <h1 className="text-7xl font-black leading-none" data-testid="play-title">{t.paused}</h1>
              <p className="text-2xl font-bold">{t.pausedBody}</p>
            </div>
          </Cover>
        )}
        {cover === "sitting" && (
          <Cover className="bg-ink text-txt">
            {gpsAlert}
            {contactAlert}
            <IconPause size={64} />
            <h1 className="mt-auto text-6xl font-black leading-none" data-testid="play-title">{t.sitting}</h1>
            <p className="text-xl text-txt-dim">{t.sittingBody}</p>
            <p className="font-display flex justify-between rounded-2xl bg-ink-2 p-4 text-xl font-bold">
              <span>{roundTitle(round ?? { mode })}</span>
              <span className="tabular-nums">{formatClock(left)}</span>
            </p>
          </Cover>
        )}
        {cover === "breather" && (
          <Cover className="bg-ink text-txt">
            {gpsAlert}
            {contactAlert}
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-5xl font-black leading-none" data-testid="play-title">{t.breather}</h1>
              <span className="font-display text-5xl font-black leading-none tabular-nums text-gold" data-testid="clock">{formatClock(left)}</span>
            </div>
            <p className="text-xl font-semibold text-txt-dim">{t.breatherBody}</p>
            {summary && <SummaryCard summary={summary} next={round?.next ?? null} practice={practice} scoreoLine={view?.scoreo?.done ? no.scoreo.done(view.scoreo.got ?? 0, view.scoreo.total ?? 0, view.scoreo.penalty ?? 0) : null} />}
            {view?.live && <p className="rounded-2xl bg-ink-2 p-4 text-lg font-medium leading-snug" data-testid="live-breather">{no.live.breatherLine}</p>}
          </Cover>
        )}
      </div>

      {status === "ceremony" && view?.ceremony && (
        <div className="m-fade-in absolute inset-0 z-10 bg-ink pb-[calc(6.5rem+env(safe-area-inset-bottom))] text-txt">
          <CeremonyScreen
            view={view.ceremony}
            voted={votedLocal || !!view.ceremony.voted}
            onVote={(yes) => {
              setVotedLocal(true);
              void api.again(sessionId, { playerId: me.playerId, token: me.token, yes }).catch(() => setVotedLocal(false));
            }}
          />
        </div>
      )}

      {/* 3. One main action, then SOS, points and the teacher's number: always in the same place. */}
      <footer className="relative z-[15] flex flex-none flex-col gap-2.5 bg-ink px-3.5 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
        <TeacherCard messages={teacherMsgs} onOk={readTeacher} />
        {way && (
          <Way deg={way.deg} title={t.wayOut(way.m, t.dirs[Math.round(way.deg / 45) % 8])} sub={safety.forbidden ? t.wayOutHint : t.wayBackHint} testId="way-out" />
        )}
        {zoneOut && zoneEdge && !safetyTone && <Way deg={zoneEdge.deg} title={t.zoneWay(zoneEdge.m)} sub={t.zoneHint} />}
        {showCompass && nearest && !zoneOut && (
          <div className="flex items-center gap-2.5">
            <Way
              deg={nearest.deg}
              title={`${t.meters(nearest.m)} ${t.dirs[Math.round(nearest.deg / 45) % 8]}`}
              sub={t.nearestShort}
              label={t.nearestPost(nearest.m, t.dirs[Math.round(nearest.deg / 45) % 8])}
              testId="compass"
            />
            {round?.qr && mode === "posts" && <ScanButton onClick={openScan} />}
          </div>
        )}
        {round?.qr && status === "live" && mode === "posts" && !(showCompass && nearest && !zoneOut) && <ScanButton wide onClick={openScan} />}
        {isHunter && status === "live" && (
          <button
            className="ui-press font-display flex min-h-[4.5rem] w-full items-center justify-center gap-3 rounded-xl bg-hunter px-5 text-3xl font-extrabold text-white"
            onClick={() => {
              unlockAudio();
              setCatching(true);
            }}
            data-testid="catch"
          >
            <IconCamera size={32} strokeWidth={2.4} />
            {t.catchBtn}
          </button>
        )}
        {isPrey && tag?.code && !cover && !showCode && (
          <button
            className="ui-press font-display flex min-h-[4.5rem] w-full items-center justify-center gap-3 rounded-xl border-2 border-white bg-prey px-5 text-2xl font-extrabold text-white"
            onClick={() => setShowCode(true)}
            data-testid="show-code"
          >
            <IconQr size={30} />
            {t.showCode}
            <span className="tracking-widest tabular-nums">{tag.code}</span>
          </button>
        )}
        {status === "live" && chrome.hotCold && (
          <HotColdBar sessionId={sessionId} playerId={me.playerId} token={me.token} mode={round?.mode} variant={round?.variant ?? tag?.variant ?? null} releaseAt={round?.hide?.release_at ?? tag?.hide?.release_at ?? null} offsetMs={offsetMs} role={role} now={now} safetyActive={sosOpen || sosAcked || gpsLost || zoneOut || inDanger || teacherMsgs.length > 0} />
        )}
        {view?.power && chrome.powerBar && status === "live" && (
          <PowerBar power={view.power} round={round} role={role} offsetMs={offsetMs} now={now} busy={puBusy} onUse={(k) => void firePowerup(k)} />
        )}
        {team && chrome.teamMsgBar && teamLive && status === "live" && <TeamMsgBar busy={msgBusy} onSend={(k) => void sendTeamMsg(k)} />}
        <div className="flex items-center justify-between gap-3">
          <SosButton onFire={sendSos} disabled={sosOpen} />
          {view && status !== "lobby" && status !== "countdown" && (
            <div className="flex min-w-0 items-center gap-2.5">
              {showLiveRing(view.live, status) && <LiveRing live={view.live} tone={ringTone(view.live, status)} />}
              <div className="min-w-0">
                <p className="font-display text-4xl font-black leading-none tabular-nums" data-testid="points">
                  <span key={ptsBump} className={cx("inline-block origin-left", ptsBump > 0 && "m-bump")}>
                    {shownPts}
                  </span>
                </p>
                <p className="truncate text-sm font-medium text-txt-dim">
                  {t.pointsLower}
                  {chrome.headerStats && `, ${t.meters(view.stats.distance_m)}`}
                  {chrome.headerStats && stepsOn && (view.stats.steps ?? 0) > 0 && `, ${view.stats.steps} ${no.steps.lower}`}
                </p>
              </div>
            </div>
          )}
          {boot.teacherPhone ? (
            <a
              href={`tel:${boot.teacherPhone}`}
              aria-label={t.callTeacherLabel}
              className={cx("ui-press font-display flex h-16 items-center justify-center gap-2.5 rounded-xl bg-ink-2 text-xl font-bold", status === "lobby" || status === "countdown" || status === "gathering" ? "flex-1" : "w-16 flex-none")}
            >
              <IconPhone size={26} />
              {(status === "lobby" || status === "countdown") && t.callTeacher}
            </a>
          ) : (
            <span className="w-4 flex-none" />
          )}
        </div>
      </footer>

      <Toast toast={gameNews(toast, safetyTone)} />
      <Toast toast={gameNews(toast ? null : badgeToastView, safetyTone)} />

      {/* Never over the SOS screen (safety beats game). */}
      {flash && !sosOpen && !sosAcked && !safetyTone && (
        <div
          key={flash.id}
          className={`pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center text-center ${
            FLASH_BG[flash.tone]
          } animate-[flash_1.6s_ease-out_forwards]`}
          role="status"
          data-testid="flash"
        >
          {flash.tone !== "dim" && (
            <div className="absolute inset-0 grid place-items-center overflow-hidden" aria-hidden>
              <span className="p-ripple col-start-1 row-start-1 block size-[70vmin] rounded-full border-[12px] border-current opacity-40" />
              <span className="p-ripple-2 col-start-1 row-start-1 block size-[70vmin] rounded-full border-[6px] border-current opacity-30" />
            </div>
          )}
          {flash.stamp !== undefined && <Stempel n={flash.stamp} size={150} className="relative mb-5" />}
          {flash.tone === "hunter" && <RoleMark role="hunter" size={110} className="relative mb-4" />}
          <p className={cx("relative px-4 text-7xl font-black", flash.tone === "dim" ? "m-shake" : "m-pop")}>{flash.text}</p>
          {flash.sub && <p className="relative mt-2 px-4 text-2xl font-black">{flash.sub}</p>}
        </div>
      )}

      {/* The quiz card fills the screen: a message from the teacher goes first. */}
      {view?.quiz && !teacherMsgs.length && (status === "live" || status === "paused") && quizDone !== view.quiz.no && (
        <QuizCard
          key={view.quiz.no}
          quiz={view.quiz}
          offsetMs={offsetMs}
          now={now}
          busy={quizBusy}
          onAnswer={async (i) => {
            const no_ = view.quiz!.no;
            setQuizBusy(true);
            try {
              const r = await api.quizAnswer(sessionId, { playerId: me.playerId, token: me.token, choice: i });
              cue(r.right ? "claim" : "lost");
              setFlash({ id: Date.now(), text: r.right ? no.quiz.right : t.quizWrong, sub: r.right ? undefined : no.quiz.wrong(r.answer ?? ""), tone: r.right ? "gold" : "dim" });
              queueBadges(r.newBadges);
            } catch (e) {
              const c = e instanceof ApiError ? e.code : "";
              setFlash({ id: Date.now(), text: no.quiz.errors[c] ?? t.qrError, tone: "dim" });
            } finally {
              setQuizDone(no_);
              setQuizBusy(false);
              void tickNow();
            }
          }}
        />
      )}

      {scanning && <QrScanner onCode={onScan} onClose={() => setScanning(false)} busy={scanBusy} />}
      {catching && isHunter && (
        <QrScanner onCode={onCatch} onClose={() => setCatching(false)} busy={scanBusy} title={t.catchTitle} codeLabel={t.preyCode} numeric />
      )}
      {showCode && isPrey && tag?.code && (
        <button
          className="m-fade-in absolute inset-0 z-[14] flex flex-col items-center justify-center gap-3 bg-white p-6 pb-32 text-center text-on-accent"
          onClick={() => setShowCode(false)}
          data-testid="code-sheet"
        >
          <p className="text-2xl font-black">{t.yourCode}</p>
          <QRCode value={catchQr(tag.code)} size={240} />
          <p className="font-display pl-[0.08em] text-[7rem] font-black leading-none tracking-[0.08em] tabular-nums">{tag.code}</p>
          <p className="text-xl font-semibold text-[#4a6056]">{t.codeHint}</p>
          <span className="font-display mt-2 grid min-h-16 w-full max-w-sm place-items-center rounded-xl bg-prey text-xl font-bold text-white">{no.qr.page.toGame}</span>
        </button>
      )}

      {sosNow && <SosOverlay screen={sosNow} fatal={sos.state.fatal} phone={boot.teacherPhone} onOk={() => view?.sos && setSosDismissed(view.sos.id)} onRetry={sos.retry} />}
    </div>
  );
}

type Tone = "neutral" | "live" | "posts" | "hunter" | "prey" | "fox" | "team" | "practice" | "pause" | "outside" | "warn" | "danger" | "ok";
const TONE_BG: Record<Tone, string> = {
  neutral: "bg-ink text-txt",
  live: "bg-ink-3 text-white",
  posts: "bg-gold text-on-accent",
  hunter: "bg-hunter text-white",
  prey: "bg-prey text-white",
  fox: "bg-[#a84300] text-white",
  team: "bg-ink-3 text-white", // the team's own colour comes as a style
  practice: "bg-white text-on-accent",
  pause: "bg-ink text-txt",
  outside: "bg-warn text-on-accent",
  warn: "bg-warn text-on-accent",
  danger: "bg-danger text-white",
  ok: "bg-ok text-white",
};

type FlashTone = "ok" | "gold" | "dim" | "claim" | "hunter";
const FLASH_BG: Record<FlashTone, string> = {
  ok: "bg-ok/95 text-white",
  gold: "bg-warn/95 text-on-accent",
  claim: "bg-gold/95 text-on-accent",
  hunter: "bg-hunter/95 text-white",
  dim: "bg-skog/95 text-white",
};

/** Dark or white text on a team colour, whichever reads better. */
export function teamInk(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const lin = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0662 ? "#ffffff" : "#10251d";
}

function dirOf(fix: Fix, to: { lat: number; lng: number }): { m: number; deg: number } {
  return { m: haversine([fix.lng, fix.lat], [to.lng, to.lat]), deg: bearing([fix.lng, fix.lat], [to.lng, to.lat]) };
}

function Cover({ className, children }: { className: string; children: ReactNode }) {
  return <div className={cx("absolute inset-0 z-[8] flex flex-col gap-4 overflow-y-auto px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-5", className)}>{children}</div>;
}

function Strip({ icon: I, tone, title, sub, testId }: { icon: Icon; tone: "warn" | "hunter"; title: string; sub?: string; testId?: string }) {
  return (
    <div className={cx("flex flex-none items-center gap-3.5 rounded-xl border-2 border-on-accent px-4 py-2.5", tone === "warn" ? "bg-warn text-on-accent" : "bg-hunter text-white")} role="status" data-testid={testId}>
      <I size={30} className="flex-none" />
      <div className="min-w-0">
        <p className="text-2xl font-black leading-tight">{title}</p>
        {sub && <p className="font-semibold leading-tight">{sub}</p>}
      </div>
    </div>
  );
}

/** A compass arrow that turns smoothly, the shortest way round. */
function Arrow({ deg, size = 40, className }: { deg: number; size?: number; className?: string }) {
  const rot = useTurn(deg);
  return (
    <svg className={cx("p-compass flex-none", className)} width={size} height={size} style={{ transform: `rotate(${rot}deg)` }} viewBox="0 0 40 40" aria-hidden>
      <path d="M20 3l13 32-13-8-13 8z" fill="currentColor" />
    </svg>
  );
}

/** Direction + distance: to the nearest post, back inside, or out of a forbidden zone. */
function Way({ deg, title, sub, label, testId }: { deg: number; title: string; sub: string; label?: string; testId?: string }) {
  return (
    <div className="flex min-h-14 min-w-0 flex-1 items-center gap-3" role={label ? "img" : undefined} aria-label={label} data-testid={testId}>
      <Arrow deg={deg} className="text-gold" />
      <div className="min-w-0">
        <p className="font-display text-[1.7rem] font-black leading-none tabular-nums">{title}</p>
        <p className="mt-0.5 text-base font-medium leading-tight text-txt-dim">{sub}</p>
      </div>
    </div>
  );
}

function ScanButton({ wide, onClick }: { wide?: boolean; onClick: () => void }) {
  return (
    <button className={cx("ui-press font-display flex items-center justify-center gap-2.5 rounded-xl bg-gold px-4 font-bold text-on-accent", wide ? "min-h-[4.5rem] w-full text-2xl" : "min-h-14 flex-none text-xl")} onClick={onClick} data-testid="scan">
      <IconQr size={wide ? 30 : 24} />
      {t.scan}
    </button>
  );
}

/** The punch card: the last posts I took as stamps, then the next empty squares. */
function PunchCard({ posts }: { posts: number }) {
  const from = Math.max(0, posts - 4);
  return (
    <div className="flex gap-1 rounded-lg border-2 border-on-accent bg-white p-1" role="img" aria-label={t.postsN(posts)} data-testid="punch-card">
      {Array.from({ length: 6 }, (_, i) => from + i).map((n) => (
        <Stempel key={`${n}-${n < posts}`} n={n} taken={n < posts} size={32} />
      ))}
    </div>
  );
}

function GpsChip({ fix, lost }: { fix: Fix | null; lost: boolean }) {
  if (!fix || lost) {
    return (
      <span className="flex items-center gap-2">
        <IconLocate size={20} className="animate-pulse text-gold" />
        {t.gpsSearching}
      </span>
    );
  }
  const weak = fix.acc > SAFETY.uncertain_acc_m;
  return (
    <span className={cx("flex items-center gap-2", weak && "text-warn")}>
      <IconLocate size={20} className={weak ? "" : "text-ok-text"} />
      {weak ? t.gpsWeak : t.gpsGood} {t.gps(fix.acc)}
    </span>
  );
}

function PlayerMap({
  boot,
  fix,
  posts,
  activeId,
  radar,
  plings,
  revealed,
  zoneLat,
  zoneLng,
  zoneR,
  zoneNextR,
  targetLat,
  targetLng,
  live,
  teamMap,
  pulseLat = null,
  pulseLng = null,
  activePos = null,
}: {
  boot: PlayerBootstrap;
  fix: Fix | null;
  posts: PostView[];
  activeId: string | null;
  radar: NonNullable<TagView["radar"]>;
  /** 0023 Gjemsel: circles around shifted points of hiders who stand still (hunters only). */
  plings: { pos: { lat: number; lng: number }; r_m: number }[];
  /** 0024: hunters only. Exact last position of prey/hiders with a locked screen, with an age label. */
  revealed: { pos: { lat: number; lng: number }; label: string }[];
  /** Primitives, so the map redraws only when the circle changes (the 1 s clock re-renders). */
  zoneLat: number | null;
  zoneLng: number | null;
  zoneR: number | null;
  zoneNextR: number | null;
  /** Sprint target (0007) and the radar power-up's opponents. */
  targetLat: number | null;
  targetLng: number | null;
  live: { lat: number; lng: number }[];
  /** 0009: flags / hill / teammates / messages as a JSON string (redraw only on change). */
  teamMap: string | null;
  /** Presentation only: the nearest post pulses softly; the post being claimed pulses gold. */
  pulseLat?: number | null;
  pulseLng?: number | null;
  activePos?: { lat: number; lng: number } | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const lib = useRef<Awaited<ReturnType<typeof loadMapLibre>> | null>(null);
  const pulse = useRef<Marker | null>(null);
  const shownMe = useRef<[number, number] | null>(null);
  const heading = useRef<number | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ml = await loadMapLibre();
      if (cancelled || !container.current) return;
      lib.current = ml;
      const m = new ml.Map({
        container: container.current,
        // Faded colour map: feels like a paper map, and boundary, posts and me still stand out.
        style: kartverketStyle("topo", true),
        bounds: boundsOf(boot.geo),
        fitBoundsOptions: { padding: 30 },
        attributionControl: { compact: true },
      });
      m.on("load", () => {
        addSessionLayers(m, boot.geo);
        addZoneLayer(m);
        addPostsLayer(m);
        addRadarLayer(m);
        addPlingLayer(m);
        addRevealedLayer(m);
        addEventLayer(m);
        addTeamLayer(m);
        addMeLayer(m);
        setReady(true);
      });
      map.current = m;
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      pulse.current = null;
      shownMe.current = null;
    };
  }, [boot.geo]);

  // My dot glides from the last GPS point to the new one (display only; ticks use the raw fix).
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !fix) return;
    const to: [number, number] = [fix.lng, fix.lat];
    const from = shownMe.current;
    // The arrow shows my last real move; standing still keeps it.
    if (from && haversine(from, to) > 3) heading.current = bearing(from, to);
    if (!from || prefersReducedMotion() || haversine(from, to) > 150) {
      shownMe.current = to;
      setMe(m, to[0], to[1], heading.current);
      return;
    }
    const t0 = performance.now();
    const dur = 900;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      const p: [number, number] = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e];
      shownMe.current = p;
      setMe(m, p[0], p[1], heading.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [ready, fix]);

  // Soft pulse on the post being claimed, else on the nearest post (HTML marker: CSS transform/opacity only).
  const pLat = activePos?.lat ?? pulseLat;
  const pLng = activePos?.lng ?? pulseLng;
  const pActive = !!activePos;
  useEffect(() => {
    const m = map.current;
    const ml = lib.current;
    if (!ready || !m || !ml) return;
    if (pLat === null || pLng === null) {
      pulse.current?.remove();
      pulse.current = null;
      return;
    }
    if (!pulse.current) {
      const el = document.createElement("div");
      el.className = "p-post-pulse";
      el.setAttribute("aria-hidden", "true");
      pulse.current = new ml.Marker({ element: el }).setLngLat([pLng, pLat]).addTo(m);
    } else pulse.current.setLngLat([pLng, pLat]);
    pulse.current.getElement().dataset.active = String(pActive);
  }, [ready, pLat, pLng, pActive]);

  useEffect(() => {
    if (ready && map.current) setPosts(map.current, posts, activeId);
  }, [ready, posts, activeId]);

  useEffect(() => {
    if (ready && map.current) setRadar(map.current, radar);
  }, [ready, radar]);

  // Gjemsel: by value, the list is new on every tick.
  const plingKey = JSON.stringify(plings);
  useEffect(() => {
    if (ready && map.current) setPlings(map.current, JSON.parse(plingKey) as typeof plings);
  }, [ready, plingKey]);

  const revealedKey = JSON.stringify(revealed);
  useEffect(() => {
    if (ready && map.current) setRevealed(map.current, JSON.parse(revealedKey) as typeof revealed);
  }, [ready, revealedKey]);

  useEffect(() => {
    if (!ready || !map.current) return;
    setZone(map.current, zoneLat !== null && zoneLng !== null && zoneR !== null
      ? { c: { lat: zoneLat, lng: zoneLng }, r: zoneR, nextR: zoneNextR } : null);
  }, [ready, zoneLat, zoneLng, zoneR, zoneNextR]);

  // By value: the fox's hunter list is a new array on every tick.
  const liveKey = JSON.stringify(live);
  useEffect(() => {
    if (!ready || !map.current) return;
    const pts = JSON.parse(liveKey) as { lat: number; lng: number }[];
    setEvent(map.current, targetLat !== null && targetLng !== null ? { lat: targetLat, lng: targetLng } : null, EVENTS.sprint_reach_m, pts);
  }, [ready, targetLat, targetLng, liveKey]);

  useEffect(() => {
    if (!ready || !map.current) return;
    if (!teamMap) {
      setTeam(map.current, null);
      return;
    }
    const d = JSON.parse(teamMap) as { palette: { n: number; color: string }[] } & Omit<Parameters<typeof setTeam>[1] & object, "colorOf">;
    setTeam(map.current, { ...d, flagR: TEAMS.flag_r_m, colorOf: (n) => d.palette.find((x) => x.n === n)?.color ?? "#9aa3b2" });
  }, [ready, teamMap]);

  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" />
    </div>
  );
}

const NO_LIVE: { lat: number; lng: number }[] = [];
const NO_REVEALED: { pos: { lat: number; lng: number }; label: string }[] = [];
const NO_PLINGS: { pos: { lat: number; lng: number }; r_m: number }[] = [];

const RULE_ICONS: Icon[] = [IconEye, IconShape, IconBan];

function ReadyScreen({ name, onReady, error, safety }: { name: string; onReady: () => void; error: string | null; safety: ReactNode }) {
  return (
    <main className="theme-dark mx-auto flex min-h-dvh max-w-md flex-col px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="m-stagger flex flex-1 flex-col justify-center">
        <p style={{ "--i": 0 } as CSSProperties}>
          <Brand name={no.brand} />
        </p>
        <h1 className="mt-6 text-5xl font-black leading-[1.05] tracking-tight" style={{ "--i": 1 } as CSSProperties}>
          {t.readyTitle(name)}
        </h1>
        <ul className="mt-10 space-y-5" aria-label={t.rulesTitle} style={{ "--i": 2 } as CSSProperties}>
          {t.rules.map((r, i) => {
            const RuleIcon = RULE_ICONS[i] ?? IconCheck;
            return (
              <li key={r} className="flex items-center gap-4 font-display text-[1.4rem] font-bold leading-snug">
                <span className={cx("grid size-16 flex-none place-items-center rounded-xl bg-white", i === 2 ? "text-danger" : i === 1 ? "text-gold" : "text-on-accent")}>
                  <RuleIcon size={34} strokeWidth={i === 1 ? 3 : 2.2} />
                </span>
                <span>{r}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-8 flex items-center gap-3.5 rounded-xl bg-ink-2 p-4 text-[1.05rem] font-medium leading-snug" style={{ "--i": 3 } as CSSProperties}>
          <IconLock size={28} className="flex-none text-warn" />
          {no.live.ruleLine}
        </p>
        {error === "unsupported" && (
          <p className="mt-6 rounded-[var(--radius-ctl)] bg-danger/15 px-4 py-3 font-bold text-danger-text" style={{ "--i": 3 } as CSSProperties}>
            {no.map.noGps}
          </p>
        )}
      </div>
      <p className="mt-8 flex items-center justify-center gap-2 text-center text-base font-semibold text-txt-dim">
        <IconLocate size={18} className="flex-none" />
        {t.readyBody}
      </p>
      <Button size="xl" className="m-rise-in mt-3 w-full py-5" onClick={onReady} data-testid="ready">
        {t.ready}
      </Button>
      {safety}
    </main>
  );
}

function Fullscreen({ tone, title, body, link }: { tone: Tone; title: string; body?: string; link?: boolean }) {
  return (
    <main className={cx("theme-dark flex min-h-dvh flex-col", TONE_BG[tone])}>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <Brand name={no.brand} />
        <svg width="130" height="130" viewBox="0 0 76 76" className="mt-auto text-gold" aria-hidden>
          <circle cx="38" cy="38" r="33" fill="none" stroke="currentColor" strokeWidth={5} />
          <circle cx="38" cy="38" r="21" fill="none" stroke="currentColor" strokeWidth={5} className={link ? "" : "animate-pulse"} />
        </svg>
        <h1 className="text-6xl font-black leading-none">{title}</h1>
        {body && <p className="text-xl text-txt-dim">{body}</p>}
        {link && (
          <Link href="/j" className={buttonClass("primary", "xl", "mt-4 w-full")}>
            {t.toJoin}
          </Link>
        )}
      </div>
    </main>
  );
}

/** Simulator pad (PLAN §11.1, dev or SIM only): arrows/WASD move 5 m, accuracy, signal. */
function SimPad({ sim }: { sim: SimControls }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 20 : 5;
      const k = e.key.toLowerCase();
      if (k === "w" || k === "arrowup") sim.move(0, step);
      else if (k === "s" || k === "arrowdown") sim.move(0, -step);
      else if (k === "a" || k === "arrowleft") sim.move(-step, 0);
      else if (k === "d" || k === "arrowright") sim.move(step, 0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sim]);
  const b = "grid size-10 place-items-center rounded-lg bg-ink-3 text-lg font-black";
  return (
    <div className="absolute top-2 left-2 z-10 rounded-xl border border-line bg-ink-2/95 p-2 text-xs text-txt" data-testid="simpad">
      <p className="font-bold text-gold">{t.sim.title}</p>
      <div className="mt-1 grid grid-cols-3 gap-1">
        <span />
        <button className={b} onClick={() => sim.move(0, 10)} aria-label={t.dirs[0]}><IconArrowUp size={18} /></button>
        <span />
        <button className={b} onClick={() => sim.move(-10, 0)} aria-label={t.dirs[6]}><IconArrowUp size={18} className="-rotate-90" /></button>
        <button className={b} onClick={() => sim.move(0, -10)} aria-label={t.dirs[4]}><IconArrowUp size={18} className="rotate-180" /></button>
        <button className={b} onClick={() => sim.move(10, 0)} aria-label={t.dirs[2]}><IconArrowUp size={18} className="rotate-90" /></button>
      </div>
      <label className="mt-2 block">
        {t.sim.acc(sim.acc)}
        <input type="range" min={3} max={80} value={sim.acc} onChange={(e) => sim.setAcc(Number(e.target.value))} className="block w-28 accent-gold" />
      </label>
      <label className="mt-1 flex items-center gap-2">
        <input type="checkbox" checked={sim.signal} onChange={(e) => sim.setSignal(e.target.checked)} />
        {t.sim.signal}
      </label>
    </div>
  );
}

/** 0024: the live streak as a ring that fills toward the next step. Grey when frozen. Display only. */
function LiveRing({ live, tone }: { live: LiveView; tone: RingTone }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const frac = ringFraction(live);
  const mult = multLabel(live.mult);
  const next = live.next_s === null ? null : no.live.clock(live.next_s);
  return (
    <div
      className={cx("relative size-16 flex-none", tone === "on" ? "text-warn" : "text-lys")}
      role="img"
      aria-label={no.live.ringAria(no.live.clock(live.streak_s), mult, next)}
      data-testid="live-ring"
      data-tone={tone}
      data-mult={live.mult}
    >
      <svg viewBox="0 0 48 48" className="size-full -rotate-90" aria-hidden>
        <circle cx="24" cy="24" r={r} fill="none" stroke="#2c6450" strokeWidth={5} />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={5}
          strokeLinecap="round"
          strokeDasharray={`${c * frac} ${c}`}
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <span className="absolute inset-0 font-display grid place-items-center text-base font-extrabold leading-none text-white tabular-nums">
        {mult ?? (tone === "frozen" ? <IconPause size={18} /> : <IconZap size={18} />)}
      </span>
    </div>
  );
}

function nearestPost(fix: Fix | null, posts: PostView[]): { m: number; deg: number; lat: number; lng: number } | null {
  if (!fix || !posts.length) return null;
  let best: { m: number; deg: number; lat: number; lng: number } | null = null;
  for (const p of posts) {
    const m = haversine([fix.lng, fix.lat], [p.pos.lng, p.pos.lat]);
    if (!best || m < best.m) best = { m, deg: bearing([fix.lng, fix.lat], [p.pos.lng, p.pos.lat]), lat: p.pos.lat, lng: p.pos.lng };
  }
  return best;
}

/** After the last round: the whole session in my own numbers, no place or ranking. Shown before «Avslutt», which deletes the data. */
function SessionCard({ totals, bestStreak, scoreoLine }: { totals: SessionTotals; bestStreak: number | null; scoreoLine: string | null }) {
  const c = no.totals;
  const cells: [string, string, string?][] = [
    [t.meters(totals.distance_m), c.distance],
    [t.minutes(totals.active_s), c.active],
    ...(totals.posts > 0 ? [[String(totals.posts), c.posts] as [string, string]] : []),
    ...(bestStreak !== null ? [[no.live.clock(bestStreak), no.live.bestStreak, "best-streak"] as [string, string, string]] : []),
  ];
  return (
    <div className="m-rise-in absolute inset-x-3 bottom-3 z-10 rounded-2xl bg-ink p-5 text-txt shadow-[var(--shadow-float)]" data-testid="session-card">
      <p className="text-4xl font-black leading-none">{c.thanks}</p>
      <p className="mt-2 text-lg text-txt-dim">{scoreoLine ?? c.thanksBody}</p>
      <Numbers cells={cells} />
    </div>
  );
}

/** Big numbers on a ruled line, like the control description on a map. */
function Numbers({ cells }: { cells: [value: string, label: string, testId?: string][] }) {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4">
      {cells.map(([v, l, id]) => (
        <div key={l} className="flex flex-col-reverse justify-end border-t-[3px] border-current pt-2" data-testid={id}>
          <dt className="text-base font-medium lowercase text-txt-dim">{l}</dt>
          <dd className="font-display text-4xl font-black leading-none tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Breather / gathering: this round's effort (PLAN §13 phase 2 «rundeoppsummering»), my own numbers only. */
function SummaryCard({ summary, next, practice, scoreoLine, card }: { summary: RoundSummary; next: PlanRound | null; practice: boolean; scoreoLine: string | null; card?: boolean }) {
  return (
    <div className={card ? "m-rise-in absolute inset-x-3 bottom-3 z-10 rounded-2xl bg-ink p-5 text-txt shadow-[var(--shadow-float)]" : "my-auto"} data-testid="summary">
      <p className="text-2xl font-black">{t.summary(summary.round + 1)}</p>
      {(practice || scoreoLine || summary.move_pts > 0) && (
        <p className="mt-1 text-base font-medium text-txt-dim">{practice ? no.practice.badge : (scoreoLine ?? t.sumMove(summary.move_pts))}</p>
      )}
      <Numbers cells={[[String(summary.points), t.sumPoints], [String(summary.posts), t.sumPosts], [t.meters(summary.distance_m), t.sumDistance], [t.minutes(summary.active_s), t.sumActive]]} />
      {summary.badges.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {summary.badges.map((b) => {
            const BadgeIcon = BADGE_ICONS[b] ?? IconMedal;
            return (
              <li key={b} className="flex items-center gap-1.5 rounded-lg bg-ink-2 px-3 py-2 text-base font-semibold">
                <BadgeIcon size={18} className="text-gold" />
                {t.badges[b] ?? b}
              </li>
            );
          })}
        </ul>
      )}
      {next && (
        <p className="font-display mt-5 flex items-center gap-2 rounded-2xl bg-ink-2 p-4 text-2xl font-black">
          <IconArrowRight size={24} className="flex-none text-gold" />
          {t.next(roundTitle(next), Math.round(next.duration_s / 60))}
        </p>
      )}
    </div>
  );
}

/** 0020: short hint for the practice round, from the state of the round. */
function practiceHint(mode: string, role: string | undefined, qr: boolean, hasPost: boolean): string | undefined {
  if (mode === "tag") return role === "hunter" ? no.practice.hunter : role === "prey" ? no.practice.prey : t.modeHint.tag;
  if (mode === "posts") return qr && !hasPost ? no.practice.qr : no.practice.posts;
  return undefined;
}
