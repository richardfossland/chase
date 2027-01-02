"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { HostAlarm, HostPlayer, Snapshot } from "@/lib/client/api";
import { awayIds, isAway } from "@/lib/client/liveRing";
import { ConfirmDialog } from "@/lib/client/ConfirmDialog";
import { planHasEvents, planHasTeamRound } from "@/lib/client/hostPlan";
import { identity } from "@/lib/client/identity";
import { QRCode } from "@/lib/client/QRCode";
import { useWakeLock } from "@/lib/client/gps";
import { hostSilentS, hostWarning } from "@/lib/client/live";
import { unlockAudio, watchAudio } from "@/lib/client/sound";
import { buttonClass, Chip, cx, Sheet, useCountUp } from "@/lib/client/ui";
import { RoleMark } from "@/lib/client/ui/brand";
import {
  IconAlert,
  IconBan,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconMap,
  IconSearch,
  IconSliders,
  IconVolume,
  IconList,
  IconLocate,
  IconMapPin,
  IconMessage,
  IconMove,
  IconPause,
  IconPencil,
  IconPlay,
  IconPrinter,
  IconQr,
  IconRadar,
  IconScreen,
  IconShield,
  IconStar,
  IconTarget,
  IconTrophy,
  IconUndo,
  IconUsers,
  IconVolumeOff,
  IconX,
  IconZap,
  IconLock,
} from "@/lib/client/ui/icons";
import { no } from "@/lib/locale/no";
import { formatClock, phaseLeftS, planTotalS } from "@/lib/rules/game";
import { SAFETY } from "@/lib/rules/safety";
import { CROWD_FROM } from "@/lib/rules/relay";

import { HostCeremony } from "./HostCeremony";
import { HostReport } from "./HostReport";
import { EventChip, EventSheet } from "./HostEvents";
import { TeamMoveRow, TeamsChip, TeamsSheet } from "./HostTeams";
import HostMap, { type HostMapHandle } from "./HostMap";
import { IconChevronUp, IconGather, IconMinusCircle } from "./icons";
import DemoBadge from "./DemoBadge";
import { useHostSession, type HostSession } from "./useHostSession";

const h = no.host;

function roundName(r: { mode: string; variant?: string | null; zone?: unknown; zoned?: boolean; team?: boolean; practice?: boolean }): string {
  const base = r.mode === "tag" ? h.round.variants[r.variant ?? "convert"] : h.round.modes[r.mode];
  const teamed = r.team === true && r.mode !== "flag" && r.mode !== "king" && r.mode !== "relay" ? base + h.round.teamTag : base;
  const zoned = r.zoned || r.zone === true ? teamed + h.round.zoneTag : teamed;
  return r.practice === true ? zoned + h.round.practiceTag : zoned;
}

type Tab = "map" | "players" | "control";

type Sheet =
  | null
  | { kind: "player"; id: string }
  | { kind: "message"; to: string | null }
  | { kind: "players" }
  | { kind: "gps" }
  | { kind: "rounds" }
  | { kind: "qr" }
  | { kind: "ceremony" }
  | { kind: "events" }
  | { kind: "teams" };

type Confirm = null | { message: string; label?: string; danger?: boolean; report?: boolean; run: () => void };

/** Alarm icon per kind. Icons only add to the text, they never replace it (rule 4). */
const ALARM_ICON: Record<string, typeof IconAlert> = {
  sos: IconAlert,
  forbidden: IconBan,
  outside: IconMapPin,
  signal: IconRadar,
  speed: IconZap,
};

/**
 * Teacher panel, mobile first (PLAN §6): full-screen map, alarm strip on top,
 * one fixed action bar at the bottom, player card, messages, gathering + roll call, end.
 * On wide screens a player list column is always visible.
 */
export default function HostPanel({ sessionId }: { sessionId: string }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is client-only
    setToken(identity.hostToken(sessionId));
  }, [sessionId]);

  const hs = useHostSession(sessionId, token ?? null);

  if (token === undefined) return null;
  if (!token || hs.error === "auth") {
    return (
      <Center>
        <p className="max-w-sm text-lg font-bold">{h.noToken}</p>
        <Link href="/" className={buttonClass("secondary", "md", "mt-8")}>
          {no.common.home}
        </Link>
      </Center>
    );
  }
  if (!hs.snap || !hs.geo) return <Center><span className="size-3 animate-pulse rounded-full bg-gold" aria-label="…" /></Center>;
  if (hs.snap.status === "ended") {
    return (
      <main className="theme-dark flex min-h-dvh flex-col bg-ink px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
          <svg width="116" height="116" viewBox="0 0 76 76" className="text-gold" aria-hidden>
            <circle cx="38" cy="38" r="33" fill="none" stroke="currentColor" strokeWidth={5} />
            <circle cx="38" cy="38" r="21" fill="none" stroke="currentColor" strokeWidth={5} />
          </svg>
          <h1 className="mt-auto text-5xl font-black leading-none">{h.end.ended}</h1>
          <p className="mt-4 text-xl text-txt-dim">{h.end.endedBody}</p>
          <Link href="/ny" className={buttonClass("primary", "xl", "mt-8 w-full")}>
            {h.end.newSession}
          </Link>
        </div>
      </main>
    );
  }
  return <Panel hs={hs as HostSession & { snap: Snapshot; geo: NonNullable<HostSession["geo"]> }} />;
}

/** The teacher must know when the map and the alarms on it are old. */
function ContactWarning({ error, lastOkAt }: { error: string | null; lastOkAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  const w = hostWarning(error, hostSilentS(lastOkAt, Math.max(now, lastOkAt ?? 0)));
  if (!w) return null;
  return (
    <div className="bg-warn px-4 py-2.5 font-bold text-on-accent" role="status" data-testid="host-contact">
      {w.silentS !== null && <p className="text-lg">{h.silent(w.silentS)}</p>}
      {w.error && <p>{w.error === "timeout" ? h.errors.network : (h.errors[w.error] ?? h.errors.default)}</p>}
    </div>
  );
}

function Panel({ hs }: { hs: HostSession & { snap: Snapshot; geo: NonNullable<HostSession["geo"]> } }) {
  const { snap, geo } = hs;
  const mapRef = useRef<HostMapHandle>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tab, setTab] = useState<Tab>("map");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [sound, setSound] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window/audio are client-only
    setOrigin(window.location.origin);
  }, []);
  // The siren only reaches the teacher while the screen is awake and the audio runs:
  // iOS can stop both at any time, so both are watched for the whole session.
  useWakeLock(true);
  useEffect(() => watchAudio(setSound), []);

  const sosPlayers = useMemo(
    () => new Set(snap.alarms.filter((a) => a.kind === "sos" && !a.resolved).map((a) => a.player_id ?? "")),
    [snap.alarms],
  );
  const byId = useMemo(() => new Map(snap.players.map((p) => [p.id, p])), [snap.players]);
  const select = useCallback((id: string) => setSheet({ kind: "player", id }), []);
  const closeSheet = useCallback(() => setSheet(null), []);
  const lobby = snap.status === "lobby";
  const gathering = snap.status === "gathering";
  const ceremony = snap.status === "ceremony";
  const paused = snap.status === "paused";
  const live = snap.status === "live";
  const between = snap.status === "countdown" || snap.status === "breather";
  const joinUrl = origin ? `${origin}/j/${snap.pin}` : "";
  const playlistDone = snap.playlist_done;
  const qrCount = snap.plan?.qr_posts ?? 0;
  const hasEvents = planHasEvents(snap.plan);
  const hasTeams = planHasTeamRound(snap.plan);
  const roundControls = !!snap.round && !playlistDone && (live || between);

  function focusAlarm(a: HostAlarm) {
    setTab("map");
    if (a.pos) mapRef.current?.flyTo(a.pos.lat, a.pos.lng);
    if (a.player_id && byId.has(a.player_id)) setSheet({ kind: "player", id: a.player_id });
  }

  function endFlow() {
    setSheet(null);
    setConfirm({
      message: h.end.confirm,
      label: h.endSession,
      danger: true,
      report: true,
      run: async () => {
        const r = await hs.end(false);
        if (!r.ok && r.missing.length) {
          setConfirm({
            message: h.end.missing(r.missing.map((m) => m.nickname).join(", ")),
            label: h.end.force,
            danger: true,
            run: () => void hs.end(true),
          });
        }
      },
    });
  }

  function nextRound() {
    setSheet(null);
    if (live) setConfirm({ message: h.round.nextConfirm, label: h.round.next, run: () => void hs.act("next") });
    else void hs.act("next");
  }

  const checkedIn = snap.players.filter((p) => p.checked_in).length;
  const missing = snap.players.filter((p) => !p.checked_in && p.role !== "referee");

  const sheetTitle: Record<NonNullable<Sheet>["kind"], string> = {
    player: sheet?.kind === "player" ? (byId.get(sheet.id)?.nickname ?? "") : "",
    message: h.msg.title(sheet?.kind === "message" && sheet.to ? (byId.get(sheet.to)?.nickname ?? null) : null),
    players: h.playersList,
    gps: h.gpsTitle,
    rounds: h.roundsTitle,
    qr: h.showQr,
    ceremony: h.prize.start,
    events: no.events.title,
    teams: no.teams.host.title,
  };

  const roundMin = snap.round?.next ? Math.round(snap.round.next.duration_s / 60) : 0;

  return (
    <div
      className="host-panel relative grid h-dvh w-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden bg-ink lg:grid-cols-[minmax(0,1fr)_25rem]"
      onPointerDown={() => unlockAudio()}
    >
      {/* 1. What is on, how long is left. */}
      <div className="col-start-1 row-start-1">
        <TopBar snap={snap} act={hs.act} here={checkedIn} />
        {!sound && (
          <button className="font-display flex min-h-12 w-full items-center justify-center gap-2.5 bg-danger px-4 text-lg font-bold text-white" onClick={() => unlockAudio()}>
            <IconVolumeOff size={22} />
            {h.soundOff}
          </button>
        )}
        <ContactWarning error={hs.error} lastOkAt={hs.lastOkAt} />
        {paused && <p className="bg-warn px-4 py-2.5 font-bold text-on-accent">{h.pausedHint}</p>}
      </div>

      {/* 2. Alarms: always in view, over every tab, never animated in (rule 4). */}
      <div className="col-start-1 row-start-2 min-h-0">
        <AlarmStrip alarms={snap.alarms} away={awayIds(snap.players)} onAck={(ids) => ids.forEach((id) => void hs.ack(id))} onFocus={focusAlarm} />
        <DemoBadge sessionId={hs.sessionId} />
      </div>

      {/* 3. Map (or lobby), with the other tabs on top. The map stays mounted. */}
      <div className="relative col-start-1 row-start-3 flex min-h-0 flex-col overflow-hidden">
        <div className="relative min-h-0 flex-1">
          {lobby ? (
            <LobbyBoard pin={snap.pin} joinUrl={joinUrl} players={snap.players} onSelect={select} onGps={() => setSheet({ kind: "gps" })} />
          ) : (
            <HostMap
              ref={mapRef}
              geo={geo}
              players={snap.players}
              posts={snap.posts ?? []}
              sosPlayers={sosPlayers}
              status={snap.status}
              zone={snap.round?.zone ?? null}
              serverNow={snap.server_now}
              eventTarget={snap.event && !snap.event.done && snap.event.kind === "sprint" ? snap.event.target : null}
              teams={snap.teams}
              teamOf={snap.team_of}
              flags={snap.round?.flags ?? null}
              hill={snap.round?.hill ?? null}
              relay={snap.round?.relay ?? null}
              selectedId={sheet?.kind === "player" ? sheet.id : null}
              onSelect={select}
            />
          )}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col items-start gap-2 p-3">
            {!ceremony && <EventChip snap={snap} onOpen={() => setSheet({ kind: "events" })} />}
            {hasTeams && !lobby && <TeamsChip snap={snap} onOpen={() => setSheet({ kind: "teams" })} />}
          </div>
          {!lobby && !ceremony && <RoleCounts snap={snap} />}
        </div>

        {gathering && (
          <section className="max-h-[52%] flex-none overflow-y-auto border-t-2 border-txt bg-ink-2 px-4 pt-3.5 pb-1 lg:hidden">
            <h2 className={cx("text-xl font-extrabold", !missing.length && "text-ok-text")}>{h.gatherPanel.missing(missing.length)}</h2>
            <PlayerList players={missing} status={snap.status} sosPlayers={sosPlayers} onSelect={select} act={hs.act} onMessage={(id) => setSheet({ kind: "message", to: id })} plain />
          </section>
        )}
        {between && snap.round && (
          <section className="flex flex-none items-center gap-3 bg-skog px-4 py-3 text-white" data-testid="next-round">
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl font-bold leading-tight">{snap.status === "breather" && snap.round.next ? h.nextUp(roundName(snap.round.next), roundMin) : roundName(snap.round)}</p>
              <p className="text-sm text-lys">{h.round.of(Math.min(snap.round.idx + (snap.status === "breather" ? 2 : 1), snap.round.count), snap.round.count)}</p>
            </div>
            <button className={buttonClass("primary", "lg", "flex-none")} onClick={() => void hs.act("next")}>
              <IconPlay size={20} />
              {h.round.startNow}
            </button>
          </section>
        )}
        {ceremony && <span className="theme-dark hidden" />}
        {ceremony && snap.ceremony && <HostCeremony view={snap.ceremony} act={hs.act} onEnd={endFlow} onReport={() => setReportOpen(true)} />}
      </div>

      {/* Elever / Styr: a tab on phones, a column on wide screens. */}
      <aside
        className={cx(
          "z-10 col-start-1 row-start-3 min-h-0 overflow-y-auto overscroll-contain bg-ink-2 px-4 pt-3 pb-6 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:block lg:border-l-2 lg:border-line lg:px-5 lg:pt-5",
          (tab === "map" || ceremony) && "hidden",
        )}
      >
        {tab === "control" ? (
          <ControlPanel
            snap={snap}
            hs={hs}
            roundControls={roundControls}
            between={between}
            hasEvents={hasEvents}
            hasTeams={hasTeams && (snap.plan?.teams ?? 0) >= 2}
            qrCount={qrCount}
            onNext={nextRound}
            open={(kind) => setSheet({ kind })}
            onMessage={() => setSheet({ kind: "message", to: null })}
            onReport={() => setReportOpen(true)}
            onEnd={endFlow}
          />
        ) : (
          <>
            {gathering && <h2 className="mb-3 text-2xl font-black max-lg:hidden">{h.gatherPanel.here(checkedIn, snap.players.length)}</h2>}
            <PlayerList players={snap.players} status={snap.status} sosPlayers={sosPlayers} onSelect={select} act={hs.act} onQr={() => setSheet({ kind: "qr" })} />
          </>
        )}
      </aside>

      {/* 4. The three things you need while running, then the tabs. */}
      {!ceremony && (
        <nav className="z-20 col-start-1 row-start-4 border-t-2 border-txt bg-ink-2 px-3 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-2xl">
            {lobby ? (
              <button
                className={buttonClass("primary", "xl", "w-full")}
                disabled={snap.players.length === 0}
                onClick={() => setConfirm({ message: h.startConfirm(snap.players.length), label: h.start, run: () => void hs.act("start") })}
                data-testid="start"
              >
                <IconPlay size={24} />
                {h.startWith(snap.players.length)}
              </button>
            ) : gathering && playlistDone ? (
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <button className={buttonClass("primary", "xl")} onClick={() => setReportOpen(true)}>
                  <IconTrophy size={24} />
                  {h.simple.showResults}
                </button>
                <button className={buttonClass("soft", "xl", "px-5")} onClick={() => setSheet({ kind: "message", to: null })} aria-label={h.message}>
                  <IconMessage size={24} />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-[1.3fr_1fr_1fr] gap-2">
                <button className={buttonClass(paused ? "primary" : "dark", "lg", "min-w-0 px-2")} onClick={() => void hs.act(paused ? "resume" : "pause")}>
                  {paused ? <IconPlay size={22} className="flex-none" /> : <IconPause size={22} className="flex-none" />}
                  {paused ? h.resume : h.pause}
                </button>
                <button
                  className={buttonClass(gathering ? "ok" : "soft", "lg", "min-w-0 gap-1.5 px-1 leading-tight max-sm:text-lg")}
                  onClick={() => void hs.act(gathering ? "end_gather" : "gather")}
                  aria-label={gathering ? h.endGather : h.gather}
                >
                  {gathering ? <IconPlay size={20} className="flex-none" /> : <IconGather size={20} className="flex-none" />}
                  {gathering ? h.endGather : h.gatherShort}
                </button>
                <button className={buttonClass("soft", "lg", "min-w-0 gap-1.5 px-1 max-sm:text-lg")} onClick={() => setSheet({ kind: "message", to: null })}>
                  <IconMessage size={20} className="flex-none" />
                  {h.message}
                </button>
              </div>
            )}
            <div className="mt-2 grid grid-cols-3 gap-2 lg:grid-cols-2" role="group">
              <TabButton icon={lobby ? <IconQr size={22} /> : <IconMap size={22} />} label={lobby ? h.tabs.join : h.tabs.map} on={tab === "map"} onClick={() => setTab("map")} className="lg:hidden" />
              <TabButton icon={<IconUsers size={22} />} label={h.tabs.players} on={tab === "players"} wideOn={tab !== "control"} onClick={() => setTab("players")} />
              <TabButton icon={<IconSliders size={22} />} label={h.tabs.control} on={tab === "control"} onClick={() => setTab("control")} testId="tab-control" />
            </div>
          </div>
        </nav>
      )}

      <Sheet open={!!sheet} onClose={closeSheet} title={sheet ? sheetTitle[sheet.kind] : undefined} closeLabel={h.close}>
        {sheet && (
          <div key={sheet.kind === "player" ? `p-${sheet.id}` : sheet.kind} className="m-fade-in">
            {sheet.kind === "player" && byId.get(sheet.id) && (
              <PlayerCard
                p={byId.get(sheet.id)!}
                status={snap.status}
                hs={hs}
                tagLive={(snap.status === "live" || snap.status === "paused") && snap.round?.mode === "tag"}
                practice={(snap.status === "live" || snap.status === "paused") && snap.round?.practice === true}
                awarded={(snap.referee_awards ?? []).includes(sheet.id)}
                onMessage={() => setSheet({ kind: "message", to: sheet.id })}
                onShow={(lat, lng) => {
                  setTab("map");
                  mapRef.current?.flyTo(lat, lng);
                  setSheet(null);
                }}
                onKick={(p) =>
                  setConfirm({
                    message: h.card.kickConfirm(p.nickname),
                    label: h.card.kick,
                    danger: true,
                    run: () => {
                      void hs.act("kick", { player_id: p.id });
                      setSheet(null);
                    },
                  })
                }
              />
            )}
            {sheet.kind === "message" && (
              <MessageSheet
                onSend={async (text) => {
                  const ok = await hs.act("message", sheet.to ? { text, player_id: sheet.to } : { text });
                  if (ok) setSheet(null);
                }}
              />
            )}
            {sheet.kind === "players" && (
              <PlayerList
                players={snap.players}
                status={snap.status}
                sosPlayers={sosPlayers}
                onSelect={select}
                act={hs.act}
              />
            )}
            {sheet.kind === "gps" && <GpsList players={snap.players} onSelect={select} />}
            {sheet.kind === "rounds" && <RoundList snap={snap} />}
            {sheet.kind === "qr" && (
              <div className="flex flex-col items-center gap-5 py-4">
                {joinUrl && (
                  <div className="rounded-2xl border-2 border-txt bg-white p-3">
                    <QRCode value={joinUrl} size={250} />
                  </div>
                )}
                <div className="text-center">
                  <p className="text-lg text-txt-dim">{h.pin}</p>
                  <p className="font-display text-6xl font-black tracking-[0.08em] tabular-nums">{snap.pin}</p>
                </div>
              </div>
            )}
            {sheet.kind === "ceremony" && (
              <CeremonyStart
                onStart={async (spread) => {
                  if (await hs.act("ceremony_start", { spread })) setSheet(null);
                }}
              />
            )}
            {sheet.kind === "events" && <EventSheet snap={snap} hs={hs} />}
            {sheet.kind === "teams" && <TeamsSheet snap={snap} hs={hs} onSelect={select} />}
          </div>
        )}
      </Sheet>

      {reportOpen && <HostReport
          load={hs.loadReport}
          alarms={snap.alarms}
          onClose={() => setReportOpen(false)}
          onEnd={
            gathering
              ? () => {
                  setReportOpen(false);
                  endFlow();
                }
              : undefined
          }
        />}

      {confirm && !reportOpen && (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel={confirm.label}
          danger={confirm.danger}
          extraLabel={confirm.report ? no.report.button : undefined}
          onExtra={() => setReportOpen(true)}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const run = confirm.run;
            setConfirm(null);
            run();
          }}
        />
      )}
    </div>
  );
}

function TabButton({ icon, label, on, wideOn = on, onClick, className, testId }: { icon: React.ReactNode; label: string; on: boolean; wideOn?: boolean; onClick: () => void; className?: string; testId?: string }) {
  return (
    <button
      className={cx("ui-press font-display flex min-h-12 items-center justify-center gap-2 rounded-xl text-lg font-semibold", on ? "bg-ink-3 font-bold text-txt" : cx("text-txt-dim", wideOn && "lg:bg-ink-3 lg:text-txt"), className)}
      onClick={onClick}
      aria-pressed={on}
      data-testid={testId}
    >
      {icon}
      {label}
    </button>
  );
}

/** «4 jegere, 20 bytter» with their map symbols: the legend and the score in one. */
function RoleCounts({ snap }: { snap: Snapshot }) {
  const r = snap.round;
  if (!r || (snap.status !== "live" && snap.status !== "paused")) return null;
  const n = (role: HostPlayer["role"]) => snap.players.filter((p) => p.role === role).length;
  if (r.mode !== "tag") return null;
  return (
    <p className="font-display pointer-events-none absolute bottom-3 left-3 z-[5] flex items-center gap-4 rounded-xl border-2 border-txt bg-ink-2 px-3 py-1.5 text-lg font-bold">
      <span className="flex items-center gap-1.5">
        <RoleMark role="hunter" size={16} className="text-hunter" />
        {n("hunter")}
      </span>
      <span className="flex items-center gap-1.5">
        <RoleMark role="prey" size={16} className="text-prey" />
        {n("prey")}
      </span>
    </p>
  );
}

/** «Styr»: the course, then everything you need now and then. */
function ControlPanel({
  snap, hs, roundControls, between, hasEvents, hasTeams, qrCount, onNext, open, onMessage, onReport, onEnd,
}: {
  snap: Snapshot;
  hs: HostSession;
  roundControls: boolean;
  between: boolean;
  hasEvents: boolean;
  hasTeams: boolean;
  qrCount: number;
  onNext: () => void;
  open: (kind: "events" | "teams" | "qr" | "rounds" | "ceremony") => void;
  onMessage: () => void;
  onReport: () => void;
  onEnd: () => void;
}) {
  const lobby = snap.status === "lobby";
  const gathering = snap.status === "gathering";
  const plan = snap.plan;
  const voice = snap.voice === true;
  const running = snap.event && !snap.event.done ? no.events.kinds[snap.event.kind] : null;
  return (
    <div className="space-y-6 pb-2">
      {!!plan?.rounds?.length && (
        <section className="rounded-2xl border-2 border-txt p-3.5">
          <Course snap={snap} onOpen={() => open("rounds")} />
          {roundControls && (
            <div className="mt-3.5 grid grid-cols-[1fr_1.4fr] gap-2.5">
              <button className={buttonClass("soft", "lg")} disabled={snap.status !== "live"} onClick={() => void hs.act("extend", { seconds: 60 })}>
                {h.round.extend}
              </button>
              <button className={buttonClass("primary", "lg", "px-3")} onClick={onNext}>
                {between ? h.round.startNow : h.round.next}
              </button>
            </div>
          )}
        </section>
      )}
      <div>
        {(hasEvents || snap.status === "live" || snap.status === "paused") && (
          <Row icon={<IconZap />} onClick={() => open("events")} sub={running ?? (snap.events_every_s > 0 && snap.events_auto ? h.surpriseAuto(snap.events_every_s) : undefined)}>
            {h.surprise}
          </Row>
        )}
        {hasTeams && (
          <Row icon={<IconUsers />} onClick={() => open("teams")} sub={(snap.teams ?? []).map((t) => `${t.name} ${t.points}`).join(", ") || undefined}>
            {no.teams.host.title}
          </Row>
        )}
        {lobby ? (
          <Row icon={<IconMessage />} onClick={onMessage}>{h.message}</Row>
        ) : (
          <Row icon={<IconQr />} onClick={() => open("qr")} sub={`${h.pin} ${snap.pin}`}>{h.showQr}</Row>
        )}
      </div>
      <section>
        <h2 className="text-xl font-extrabold">{h.moreGroups.show}</h2>
        <Row icon={<IconScreen />} href={`/host/${hs.sessionId}/tavle`} blank sub={h.screenHint} testId="open-screen">{no.screen.open}</Row>
        {qrCount > 0 && <Row icon={<IconPrinter />} href={`/host/${hs.sessionId}/poster`} sub={h.qrCardsN(qrCount)}>{h.qrCards}</Row>}
        <Row icon={<IconList />} onClick={onReport}>{no.report.button}</Row>
      </section>
      <section>
        <h2 className="text-xl font-extrabold">{h.moreGroups.session}</h2>
        <button
          type="button"
          role="switch"
          aria-checked={voice}
          disabled={hs.voiceBusy}
          className={rowClass}
          onClick={() => void hs.setVoice(!voice)}
          data-testid="voice-toggle"
        >
          <IconVolume className="flex-none" />
          <RowText sub={h.voice.hint}>{h.voice.label}</RowText>
          <span className={cx("font-display text-lg font-bold", voice ? "text-ok-text" : "text-txt-dim")}>{voice ? h.voice.on : h.voice.off}</span>
        </button>
        {gathering && <Row icon={<IconTrophy />} onClick={() => open("ceremony")} sub={h.prizeHint}>{h.prize.title}</Row>}
      </section>
      <button className={buttonClass("secondary", "lg", "w-full text-danger-text")} onClick={onEnd} data-testid="end-session">
        {h.endSession}
      </button>
    </div>
  );
}

const rowClass = "ui-press flex min-h-16 w-full items-center gap-4 border-b border-line py-2.5 text-left hover:bg-ink-3 disabled:opacity-50";

function RowText({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="font-display block text-xl font-bold leading-tight">{children}</span>
      {sub && <span className="block text-[0.95rem] leading-snug text-txt-dim">{sub}</span>}
    </span>
  );
}

function Row({ icon, children, sub, onClick, href, blank, testId }: { icon: React.ReactNode; children: React.ReactNode; sub?: string; onClick?: () => void; href?: string; blank?: boolean; testId?: string }) {
  const inner = (
    <>
      <span className="flex-none" aria-hidden>{icon}</span>
      <RowText sub={sub}>{children}</RowText>
      <IconChevronRight size={20} className="flex-none text-txt-dim" />
    </>
  );
  if (href && blank) return <a href={href} target="_blank" rel="noopener" className={rowClass} data-testid={testId}>{inner}</a>;
  if (href) return <Link href={href} className={rowClass} data-testid={testId}>{inner}</Link>;
  return <button className={rowClass} onClick={onClick} data-testid={testId}>{inner}</button>;
}

/** The rounds as a course on a map: controls joined by a line, the current one ringed. */
function Course({ snap, onOpen }: { snap: Snapshot; onOpen: () => void }) {
  const rounds = snap.plan?.rounds ?? [];
  const at = snap.playlist_done ? rounds.length : (snap.round?.idx ?? -1);
  if (rounds.length > 4)
    return (
      <button className="ui-press flex min-h-12 w-full items-center gap-3 text-left" onClick={onOpen}>
        <span className="font-display min-w-0 flex-1 truncate text-xl font-bold">{snap.round ? roundName(snap.round) : h.roundsTitle}</span>
        <span className="text-txt-dim">{at >= 0 && at < rounds.length ? h.round.of(at + 1, rounds.length) : h.round.playlist(rounds.length, Math.round(planTotalS(snap.plan!) / 60))}</span>
        <IconChevronRight size={20} className="flex-none text-txt-dim" />
      </button>
    );
  return (
    <button className="ui-press flex w-full items-start" onClick={onOpen} aria-label={h.roundsTitle}>
      {rounds.map((r, i) => (
        <span key={i} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5">
          {i > 0 && <span className={cx("absolute top-[0.8rem] right-[calc(50%+1.35rem)] left-[calc(-50%+1.35rem)] h-1", i <= at ? "bg-gold" : "bg-line")} aria-hidden />}
          <span className={cx("size-7 rounded-full border-4", i < at ? "border-gold bg-gold" : i === at ? "border-gold bg-ink-2" : "border-txt-dim bg-ink-2")} aria-hidden />
          <span className={cx("font-display w-full px-0.5 text-center text-base leading-tight font-semibold", i === at ? "font-bold" : "text-txt-dim")}>{roundName(r)}</span>
        </span>
      ))}
    </button>
  );
}

/** One row per (pupil, kind): a re-entry while an earlier one is unacked would
 * otherwise show twice. The row is as urgent as its most urgent alarm, and
 * «Kvitter» acks every alarm in the group. Input is already severity-sorted. */
export function groupAlarms(alarms: HostAlarm[]) {
  const groups = new Map<string, { a: HostAlarm; ids: string[] }>();
  for (const a of alarms) {
    const key = `${a.player_id ?? a.id}:${a.kind}`;
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { a: { ...a }, ids: a.acked ? [] : [a.id] });
      continue;
    }
    if (!a.acked) g.ids.push(a.id);
    g.a.acked = g.a.acked && a.acked;
    g.a.resolved = g.a.resolved && a.resolved;
    g.a.level = Math.max(g.a.level, a.level);
    if (a.pos && !a.resolved) g.a.pos = a.pos;
  }
  return [...groups.values()];
}

function AlarmStrip({ alarms, away, onAck, onFocus }: { alarms: HostAlarm[]; away: Set<string>; onAck: (ids: string[]) => void; onFocus: (a: HostAlarm) => void }) {
  const [expanded, setExpanded] = useState(false);
  if (!alarms.length) return null;
  // Server order (unacked first, then sos, forbidden, outside, signal, speed) is kept.
  const groups = groupAlarms(alarms);
  // Always in sight, no tap needed (rule 4): the most severe row and every open SOS.
  const pinned = groups.filter((g, i) => i === 0 || (g.a.kind === "sos" && !g.a.acked));
  const rest = groups.filter((g) => !pinned.includes(g));
  const restOpen = rest.filter((g) => !g.a.acked).length;
  const shown = expanded ? groups : pinned;
  return (
    <ul className="max-h-[45dvh] overflow-y-auto overscroll-contain" aria-live="assertive" data-testid="alarm-strip">
      {shown.map(({ a, ids }, i) => {
        const urgent = !a.acked;
        const sos = a.kind === "sos";
        const Icon = ALARM_ICON[a.kind] ?? IconAlert;
        return (
          <li
            key={a.id}
            className={cx(
              "flex items-center gap-2.5 py-2 pr-3 pl-4",
              urgent ? cx("bg-danger text-white", i > 0 && "border-t border-white/35", sos && "host-sos") : "border-b border-line bg-ink-2 text-txt-dim",
            )}
          >
            <button className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onFocus(a)} data-testid="alarm-focus">
              <span
                className="shrink-0"
                aria-hidden
              >
                <Icon size={sos ? 32 : 26} />
              </span>
              <span className="min-w-0">
                {/* The name must never be cut off: that is what the teacher needs first. */}
                <span className={cx("font-display block leading-tight font-extrabold [overflow-wrap:anywhere]", sos ? "text-2xl" : "text-xl")}>
                  {sos ? `${h.alarms[a.kind] ?? a.kind}: ${a.nickname ?? "?"}` : (a.nickname ?? "?")}
                </span>
                <span className={cx("block leading-tight font-semibold empty:hidden", urgent ? "text-white" : "text-txt-dim")}>
                  {/* 0024: only a label beside the text; the alarm itself is shown as before (rule 4). */}
                  {[sos ? "" : (h.alarms[a.kind] ?? a.kind), a.level >= 2 && a.kind === "outside" ? h.alarmHigh : "", a.kind === "signal" && a.player_id && away.has(a.player_id) ? h.awayNote : "", a.resolved ? h.over : ""].filter(Boolean).join(", ")}
                </span>
              </span>
            </button>
            {i === 0 && rest.length > 0 && (
              <button
                className={cx(
                  "ui-press relative flex min-h-12 font-display min-w-12 shrink-0 items-center justify-center rounded-xl px-3 text-lg font-bold tabular-nums",
                  urgent ? "bg-white/20 text-white hover:bg-white/30" : "bg-ink-3 text-txt",
                )}
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-label={expanded ? h.alarmLess : h.alarmMore(rest.length, restOpen)}
                data-testid="alarm-more"
              >
                {expanded ? <IconChevronUp size={20} /> : `+${rest.length}`}
                {!expanded && restOpen > 0 && (
                  <span className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-danger bg-white" aria-hidden />
                )}
              </button>
            )}
            {urgent ? (
              <button className="ui-press font-display min-h-12 shrink-0 rounded-xl bg-white px-4 text-lg font-bold text-on-accent" onClick={() => onAck(ids)}>
                {h.ack}
              </button>
            ) : (
              <span className="shrink-0 px-2 font-bold">{h.seen}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Ids that were not in the previous list: only those rows pop in (not the whole list on every poll). */
function useFreshIds(ids: string[]): Set<string> {
  const key = ids.join(",");
  const [prevKey, setPrevKey] = useState(key);
  const [known, setKnown] = useState(() => new Set(ids));
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  if (prevKey !== key) {
    setPrevKey(key);
    setFresh(new Set(ids.filter((id) => !known.has(id))));
    setKnown(new Set(ids));
  }
  return fresh;
}

/** 0 good, 1 weak, 2 missing/bad. */
function gpsLevel(p: HostPlayer): 0 | 1 | 2 {
  return p.acc === null || p.signal === "none" || p.signal === "lost" ? 2 : p.acc < 15 ? 0 : p.acc <= 30 ? 1 : 2;
}

/** Lobby: a big QR and PIN on forest green, then who is in and which phones need help. */
function LobbyBoard({ pin, joinUrl, players, onSelect, onGps }: { pin: string; joinUrl: string; players: HostPlayer[]; onSelect: (id: string) => void; onGps: () => void }) {
  const crowd = players.length >= CROWD_FROM;
  const help = players.filter((p) => gpsLevel(p) > 0).sort((a, b) => gpsLevel(b) - gpsLevel(a));
  const ok = players.length - help.length;
  const fresh = useFreshIds(players.map((p) => p.id));
  const count = useCountUp(players.length);
  const host = joinUrl.replace(/^https?:\/\//, "").replace(/\/j\/\d+$/, "");
  return (
    <div className="h-full overflow-y-auto">
      <div className="bg-skog px-5 pb-6 text-white">
        <h1 className="sr-only">{h.lobbyTitle}</h1>
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 text-center md:flex-row md:justify-center md:gap-12 md:text-left">
          <div className="rounded-2xl bg-white p-2.5">
            {joinUrl ? <QRCode value={joinUrl} size={220} /> : <div className="size-[220px]" />}
          </div>
          <div>
            <p className="font-display text-[4.5rem] font-black leading-none tracking-[0.04em] tabular-nums" data-testid="pin">
              {pin.slice(0, 3)}
              <span className="inline-block w-[0.25em]" aria-hidden />
              {pin.slice(3)}
            </p>
            <p className="mt-2 text-lg text-lys">
              {h.scan} <span className="font-semibold whitespace-nowrap text-white">{host}</span>
            </p>
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-3xl px-5 py-5">
        {players.length ? (
          <div className="flex items-baseline gap-3" aria-live="polite">
            <span className="font-display text-6xl font-black leading-none tabular-nums">{count}</span>
            <span className="font-display text-2xl font-bold">{h.joined(players.length)}</span>
            <button className="ml-auto min-h-12 font-semibold text-gold-text underline underline-offset-4" onClick={onGps} data-testid="gps-summary">
              {h.seeAll}
            </button>
          </div>
        ) : (
          <p className="flex items-center gap-3 text-xl font-semibold text-txt-dim">
            <span className="size-3 animate-pulse rounded-full bg-gold" aria-hidden />
            {h.waiting}
          </p>
        )}
        {players.length > 0 && <p className="mt-2 text-lg text-txt-dim">{help.length ? h.gpsHelp(ok) : h.gpsAllOk}</p>}
        {help.length > 0 && (
          <ul className="mt-1">
            {help.slice(0, crowd ? 8 : 40).map((p) => {
              const b = gpsBadge(p);
              return (
                <li key={p.id}>
                  <button className="flex min-h-14 w-full items-center gap-3 border-b border-line text-left" onClick={() => onSelect(p.id)}>
                    {b.tone === "danger" ? <IconAlert size={22} className="text-danger-text" /> : <IconLocate size={22} className="text-gold-text" />}
                    <span className="font-display min-w-0 flex-1 truncate text-xl font-semibold">{p.nickname}</span>
                    <span className={cx("font-semibold", b.tone === "danger" ? "text-danger-text" : "text-gold-text")}>{b.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {!crowd && ok > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2 lg:hidden">
            {players
              .filter((p) => gpsLevel(p) === 0)
              .map((p) => (
                <li key={p.id} className={fresh.has(p.id) ? "host-join" : undefined}>
                  <button className="ui-press font-display min-h-12 rounded-xl bg-ink-3 px-4 text-lg font-semibold" onClick={() => onSelect(p.id)}>
                    {p.nickname}
                  </button>
                </li>
              ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The planned rounds, in order. */
function RoundList({ snap }: { snap: Snapshot }) {
  const rounds = snap.plan?.rounds ?? [];
  return (
    <ol className="overflow-hidden rounded-xl border-2 border-txt">
      {rounds.map((r, i) => (
        <li key={i} className="font-display flex min-h-14 items-stretch border-b border-txt text-lg font-semibold last:border-b-0">
          <span className="grid w-12 shrink-0 place-items-center border-r border-txt tabular-nums">{i + 1}</span>
          <span className="flex min-w-0 flex-1 items-center px-3">{roundName(r)}</span>
          <span className="grid w-20 shrink-0 place-items-center border-l border-txt tabular-nums">{h.round.minutes(Math.round(r.duration_s / 60))}</span>
        </li>
      ))}
    </ol>
  );
}

/** GPS details per pupil. A big group lists only the phones that need help (0013). */
function GpsList({ players, onSelect }: { players: HostPlayer[]; onSelect: (id: string) => void }) {
  const [showAll, setShowAll] = useState(false);
  const crowd = players.length >= CROWD_FROM;
  const counts = [0, 0, 0];
  for (const p of players) counts[gpsLevel(p)]++;
  const shown = (crowd && !showAll ? players.filter((p) => gpsLevel(p) > 0) : players)
    .slice()
    .sort((a, b) => gpsLevel(b) - gpsLevel(a));
  return (
    <div className="pb-2">
      <p className="text-sm font-bold text-txt-dim">{no.crowd.summary(counts[0], counts[1], counts[2])}</p>
      {crowd && (
        <button className={buttonClass("secondary", "sm", "mt-3 min-h-12")} onClick={() => setShowAll((v) => !v)} data-testid="crowd-toggle">
          {showAll ? no.crowd.issuesOnly(counts[1] + counts[2]) : no.crowd.showAll(players.length)}
        </button>
      )}
      <ul className="mt-3">
        {shown.map((p) => {
          const b = gpsBadge(p);
          return (
            <li key={p.id}>
              <button
                className="ui-press flex min-h-14 w-full items-center justify-between gap-3 border-b border-line py-2 text-left hover:bg-ink-3"
                onClick={() => onSelect(p.id)}
              >
                <span className="truncate font-bold">{p.nickname}</span>
                <Chip tone={b.tone}>{b.label}</Chip>
              </button>
            </li>
          );
        })}
      </ul>
      {crowd && !showAll && counts[0] > 0 && <p className="mt-3 px-1 text-sm text-txt-dim">{no.crowd.others(counts[0])}</p>}
    </div>
  );
}

function gpsBadge(p: HostPlayer): { label: string; tone: "ok" | "warn" | "danger" } {
  if (p.acc === null || p.signal === "none" || p.signal === "lost") return { label: h.gps.none, tone: "danger" };
  const m = `${Math.round(p.acc)} m`;
  if (p.acc < 15) return { label: `${h.gps.ok}, ${m}`, tone: "ok" };
  if (p.acc <= 30) return { label: `${h.gps.warn}, ${m}`, tone: "warn" };
  return { label: `${h.gps.bad}, ${m}`, tone: "danger" };
}

/** What this pupil needs from the teacher, most severe first. Null = nothing. */
function needOf(p: HostPlayer, sos: boolean, status: Snapshot["status"]): { text: string; tone: "danger" | "warn"; Icon: typeof IconAlert } | null {
  if (sos) return { text: h.alarms.sos, tone: "danger", Icon: IconAlert };
  if (p.forbidden) return { text: h.alarms.forbidden, tone: "danger", Icon: IconBan };
  if (p.geofence >= 2) return { text: `${h.alarms.outside}, ${Math.round(p.outside_m)} m`, tone: "danger", Icon: IconMapPin };
  if (p.role === "referee") return null;
  if (p.signal === "lost" || p.signal === "none") return { text: `${h.alarms.signal}${isAway(p) ? ` ${h.awayNote}` : ""}`, tone: "warn", Icon: isAway(p) ? IconLock : IconRadar };
  if (p.still_s !== null && p.still_s > SAFETY.still_alert_s && status === "live") return { text: h.still(p.still_s), tone: "warn", Icon: IconClock };
  return null;
}

function PlayerMark({ p }: { p: HostPlayer }) {
  if (p.role === "hunter") return <RoleMark role="hunter" size={22} className="text-hunter" />;
  if (p.role === "prey") return <RoleMark role="prey" size={22} className="text-prey" />;
  if (p.role === "referee") return <span className="mx-px size-5 flex-none bg-skog-3" aria-hidden />;
  return <span className={cx("mx-px size-5 flex-none rounded-full", p.role === "sitting_out" ? "border-4 border-txt-dim" : "bg-skog-3")} aria-hidden />;
}

function PlayerList({
  players,
  status,
  sosPlayers,
  onSelect,
  act,
  onQr,
  onMessage,
  plain,
}: {
  players: HostPlayer[];
  status: Snapshot["status"];
  sosPlayers: Set<string>;
  onSelect: (id: string) => void;
  act: HostSession["act"];
  onQr?: () => void;
  onMessage?: (id: string) => void;
  /** No search and no groups (the roll call under the map). */
  plain?: boolean;
}) {
  const gathering = status === "gathering";
  const [q, setQ] = useState("");
  const needle = q.trim().toLocaleLowerCase("nb");
  const list = needle ? players.filter((p) => p.nickname.toLocaleLowerCase("nb").includes(needle)) : players;
  const rows = list.map((p) => ({ p, need: status === "lobby" ? null : needOf(p, sosPlayers.has(p.id), status) }));
  const urgent = plain ? [] : rows.filter((x) => x.need).sort((a, b) => (a.need!.tone === b.need!.tone ? 0 : a.need!.tone === "danger" ? -1 : 1));
  const rest = plain ? rows : rows.filter((x) => !x.need);
  const row = ({ p, need }: (typeof rows)[number]) => (
    <li
      key={p.id}
      className={cx("flex min-h-16 items-center gap-3 border-b border-line", !plain && need && cx("-mx-4 px-4 lg:-mx-5 lg:px-5", need.tone === "danger" ? "bg-danger/10" : "bg-warn/25"))}
    >
      <button className="flex min-h-16 min-w-0 flex-1 items-center gap-3.5 text-left" onClick={() => onSelect(p.id)}>
        <PlayerMark p={p} />
        <span className="min-w-0 flex-1">
          <span className="font-display block truncate text-xl font-bold leading-tight">{p.nickname}</span>
          <span className={cx("flex items-center gap-1.5 truncate text-[0.95rem] leading-snug", need ? cx("font-semibold", need.tone === "danger" ? "text-danger-text" : "text-gold-text") : "text-txt-dim")}>
            {need ? need.text : [h.card.role[p.role] ?? p.role, p.signal !== "ok" ? h.card.signal[p.signal] : ""].filter(Boolean).join(", ")}
            {!need && isAway(p) && (
              <span className="inline-flex items-center gap-1" data-testid="away-badge">
                <IconLock size={14} />
                {h.away}
              </span>
            )}
          </span>
        </span>
        {!gathering && status !== "lobby" && <span className="font-display text-xl font-bold tabular-nums">{p.points}</span>}
      </button>
      {gathering && onMessage && (
        <button className="ui-press grid size-12 flex-none place-items-center rounded-xl bg-ink-3" onClick={() => onMessage(p.id)} aria-label={h.toPlayer(p.nickname)}>
          <IconMessage size={22} />
        </button>
      )}
      {gathering &&
        p.role !== "referee" &&
        (p.checked_in ? (
          <IconCheck size={26} role="img" aria-hidden={false} aria-label={h.card.checkedIn} className="mx-3 flex-none text-ok-text" />
        ) : (
          <button className={buttonClass("secondary", "md", "flex-none px-4")} onClick={() => void act("check_in", { player_id: p.id })}>
            {h.card.checkIn}
          </button>
        ))}
    </li>
  );
  return (
    <>
      {!plain && (
        <div className="mb-4 flex gap-2.5">
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-ctl)] border-2 border-txt px-3.5 focus-within:outline-3 focus-within:outline-prey">
            <IconSearch size={22} className="flex-none text-txt-dim" />
            <input
              type="search"
              className="min-w-0 flex-1 bg-transparent text-lg font-medium outline-none placeholder:text-txt-dim"
              placeholder={no.crowd.search}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label={no.crowd.search}
              data-testid="player-search"
            />
          </label>
          {onQr && status !== "lobby" && (
            <button className={buttonClass("soft", "md", "flex-none px-3.5")} onClick={onQr}>
              <IconQr size={22} />
              {h.newPlayer}
            </button>
          )}
        </div>
      )}
      {needle && list.length === 0 && <p className="text-lg text-txt-dim">{no.crowd.noMatch}</p>}
      {urgent.length > 0 && (
        <>
          <h3 className="mb-1.5 text-xl font-extrabold">{h.needsYou}</h3>
          <ul className="mb-5">{urgent.map(row)}</ul>
        </>
      )}
      {!plain && rest.length > 0 && (
        <div className="flex items-baseline justify-between">
          <h3 className="text-xl font-extrabold">{status === "lobby" || urgent.length > 0 ? h.playersList : h.allIn}</h3>
          <span className="text-txt-dim">{no.screen.players(rest.length)}</span>
        </div>
      )}
      <ul>{rest.map(row)}</ul>
    </>
  );
}

function PlayerCard({
  p,
  status,
  hs,
  tagLive,
  practice,
  awarded,
  onMessage,
  onShow,
  onKick,
}: {
  p: HostPlayer;
  status: Snapshot["status"];
  hs: HostSession;
  tagLive: boolean;
  /** 0020: a prøverunde is on: points cannot be adjusted. */
  practice: boolean;
  awarded: boolean;
  onMessage: () => void;
  onShow: (lat: number, lng: number) => void;
  onKick: (p: HostPlayer) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(p.nickname);
  const [err, setErr] = useState<string | null>(null);
  const sitting = p.role === "sitting_out";
  const [adjusting, setAdjusting] = useState(false);
  const [delta, setDelta] = useState(5);
  const [reason, setReason] = useState("");
  const live = status !== "lobby" && status !== "ceremony" && status !== "ended";
  const points = useCountUp(p.points);
  const field = "min-h-12 rounded-[var(--radius-ctl)] border-2 border-txt bg-ink-2 px-4 text-lg font-medium";

  return (
    <div className="pb-2">
      <div className="-mt-2 flex items-center gap-2.5 text-lg text-txt-dim">
        <PlayerMark p={p} />
        {h.card.role[p.role] ?? p.role}
      </div>
      <ul className="mt-2 space-y-1 font-semibold">
        <li className={cx("flex items-center gap-2", p.forbidden || p.geofence >= 2 ? "text-danger-text" : p.geofence >= 1 ? "text-gold-text" : "text-ok-text")}>
          {p.forbidden ? <IconBan size={20} /> : <IconMapPin size={20} />}
          {p.forbidden ? h.alarms.forbidden : h.card.geofence[p.geofence]}
          {p.geofence >= 2 ? `, ${Math.round(p.outside_m)} m` : ""}
        </li>
        <li className={cx("flex items-center gap-2", p.signal !== "ok" ? "text-gold-text" : "text-ok-text")}>
          <IconLocate size={20} />
          {h.card.signal[p.signal]}
          {p.acc !== null ? `, ${h.card.accuracy(p.acc)}` : ""}
          {p.fix_age_s !== null ? `, ${h.card.age(p.fix_age_s)}` : ""}
        </li>
        {isAway(p) && (
          <li className="flex items-center gap-2 text-txt-dim">
            <IconLock size={20} />
            {h.away}
          </li>
        )}
        {p.still_s !== null && p.still_s > SAFETY.still_alert_s && status === "live" && (
          <li className="flex items-center gap-2 text-gold-text">
            <IconClock size={20} />
            {h.still(p.still_s)}
          </li>
        )}
      </ul>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <Stat label={h.card.points} value={String(points)} />
        <Stat label={h.card.distance} value={no.play.meters(p.distance_m)} />
        <Stat label={h.card.active} value={no.play.minutes(p.active_s)} />
      </dl>
      {(p.catches > 0 || p.times_caught > 0 || p.posts > 0 || p.badges > 0) && (
        <p className="mt-3 text-txt-dim">
          {p.catches > 0 || p.times_caught > 0 ? `${h.card.tagStats(p.catches, p.times_caught)}. ` : ""}
          {p.posts > 0 || p.badges > 0 ? `${h.card.extra(p.posts, p.badges, p.round_points)}.` : ""}
        </p>
      )}

      {renaming ? (
        <form
          className="m-rise-in mt-5 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            const ok = await hs.act("rename", { player_id: p.id, nickname: name.trim() });
            if (ok) setRenaming(false);
            else setErr(h.errors.nickname_taken);
          }}
        >
          <input className={cx(field, "min-w-0 flex-1")} value={name} maxLength={20} onChange={(e) => setName(e.target.value)} autoFocus />
          <button className={buttonClass("primary", "md", "min-h-12")}>{h.card.save}</button>
        </form>
      ) : null}
      {adjusting && (
        <form
          className="m-rise-in mt-5 space-y-3 rounded-2xl border-2 border-txt p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            if (await hs.act("adjust_points", { player_id: p.id, delta, reason: reason.trim() })) {
              setAdjusting(false);
              setReason("");
            }
          }}
          data-testid="adjust-form"
        >
          <div className="flex gap-1.5">
            {[-10, -5, 5, 10].map((d) => (
              <button
                key={d}
                type="button"
                className={cx(
                  "ui-press font-display min-h-12 flex-1 rounded-xl text-lg font-bold tabular-nums",
                  delta === d ? "bg-skog text-white" : "bg-ink-3",
                )}
                onClick={() => setDelta(d)}
              >
                {d > 0 ? `+${d}` : d}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {h.card.adjustQuick.map((q) => (
              <button
                key={q}
                type="button"
                className={cx(
                  "ui-press font-display min-h-12 rounded-xl border-2 px-4 text-lg font-semibold",
                  reason === q ? "border-skog bg-skog text-white" : "border-line",
                )}
                onClick={() => setReason(q)}
              >
                {q}
              </button>
            ))}
          </div>
          <input className={cx(field, "w-full")} placeholder={h.card.adjustReason} value={reason} maxLength={80} onChange={(e) => setReason(e.target.value)} />
          <button className={buttonClass("primary", "md", "min-h-12 w-full")} disabled={!reason.trim()}>
            {h.card.adjustSave(delta)}
          </button>
        </form>
      )}
      {err && <p className="mt-2 text-sm font-semibold text-danger-text">{err}</p>}

      {hs.snap && status !== "ceremony" && (
        <div className="mt-5">
          <TeamMoveRow p={p} snap={hs.snap} hs={hs} />
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-2">
        {p.pos && (
          <SheetButton icon={<IconMapPin />} onClick={() => onShow(p.pos!.lat, p.pos!.lng)}>
            {h.card.showOnMap}
          </SheetButton>
        )}
        <SheetButton icon={<IconMessage />} onClick={onMessage}>
          {h.card.sendMessage}
        </SheetButton>
        {status === "gathering" && (
          <SheetButton
            tone={p.checked_in ? undefined : "ok"}
            icon={p.checked_in ? <IconUndo /> : <IconCheck />}
            onClick={() => void hs.act("check_in", { player_id: p.id, checked: !p.checked_in })}
          >
            {p.checked_in ? h.card.uncheck : h.card.checkIn}
          </SheetButton>
        )}
        <SheetButton icon={sitting ? <IconUndo /> : <IconMinusCircle />} onClick={() => void hs.act("sit_out", { player_id: p.id, on: !sitting })}>
          {sitting ? h.card.sitIn : h.card.sitOut}
        </SheetButton>
        {live && !practice && (
          <SheetButton icon={<IconStar />} onClick={() => setAdjusting((a) => !a)}>
            {h.card.adjust}
          </SheetButton>
        )}
        {live && practice && <p className="px-1 text-sm font-semibold text-txt-dim">{h.card.adjustPractice}</p>}
        <SheetButton icon={<IconPencil />} onClick={() => setRenaming((r) => !r)}>
          {h.card.rename}
        </SheetButton>
        {tagLive && p.role === "prey" && (
          <SheetButton icon={<IconTarget />} onClick={() => void hs.act("set_role", { player_id: p.id, role: "hunter" })}>
            {h.card.makeHunter}
          </SheetButton>
        )}
        {tagLive && p.role === "hunter" && (
          <SheetButton icon={<IconMove />} onClick={() => void hs.act("set_role", { player_id: p.id, role: "prey" })}>
            {h.card.makePrey}
          </SheetButton>
        )}
        {status !== "ceremony" && (
          <SheetButton
            icon={p.role === "referee" ? <IconUndo /> : <IconShield />}
            onClick={() => void hs.act("set_role", { player_id: p.id, role: p.role === "referee" ? "player" : "referee" })}
          >
            {p.role === "referee" ? h.card.backToPlay : h.card.makeReferee}
          </SheetButton>
        )}
        {status !== "ceremony" && (p.role === "referee" || awarded) && (
          <SheetButton
            icon={<IconTrophy />}
            onClick={async () => {
              setErr(null);
              if (!(await hs.act("referee_award", { player_id: p.id, on: !awarded })) && !awarded) setErr(h.card.awardFull);
            }}
          >
            {awarded ? h.card.unaward : h.card.award}
          </SheetButton>
        )}
      </div>
      <div className="mt-6 border-t border-line pt-6">
        <SheetButton tone="danger" icon={<IconX />} onClick={() => onKick(p)}>
          {h.card.kick}
        </SheetButton>
      </div>
    </div>
  );
}

function MessageSheet({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSend(text.trim());
      }}
    >
      <h3 className="text-xl font-extrabold">{h.quickSend}</h3>
      <div className="mt-2 grid gap-2">
        {h.msg.quick.map((q) => (
          <button key={q} type="button" className="ui-press font-display flex min-h-14 items-center justify-between gap-3 rounded-[var(--radius-ctl)] bg-ink-3 px-4 text-left text-xl font-semibold" onClick={() => onSend(q)}>
            {q}
            <IconMessage size={22} className="flex-none" />
          </button>
        ))}
      </div>
      <h3 className="mt-6 text-xl font-extrabold">{h.writeOwn}</h3>
      <textarea
        className="mt-2 min-h-24 w-full rounded-[var(--radius-ctl)] border-2 border-txt bg-ink-2 p-3.5 text-lg"
        placeholder={h.msg.placeholder}
        maxLength={200}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={h.msg.placeholder}
      />
      <button className={buttonClass("primary", "xl", "mt-2 w-full")} disabled={!text.trim()}>
        {h.msg.send}
      </button>
    </form>
  );
}

function sheetBtn(tone?: "danger" | "ok") {
  return cx(
    "ui-press font-display flex min-h-14 w-full items-center gap-3 rounded-[var(--radius-ctl)] px-3.5 py-2.5 text-left text-lg leading-tight font-semibold",
    tone === "danger" ? "justify-center text-danger-text hover:bg-danger/10" : tone === "ok" ? "bg-ok text-white" : "bg-ink-3 hover:brightness-95",
  );
}

function SheetButton({
  children,
  onClick,
  tone,
  icon,
}: {
  children: React.ReactNode;
  onClick: () => void;
  tone?: "danger" | "ok";
  icon?: React.ReactNode;
}) {
  return (
    <button className={sheetBtn(tone)} onClick={onClick}>
      {icon && (
        <span className={"shrink-0"} aria-hidden>
          {icon}
        </span>
      )}
      {children}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse justify-end border-t-2 border-txt pt-2">
      <dt className="lowercase text-txt-dim">{label}</dt>
      <dd className="font-display text-2xl font-black leading-tight tabular-nums">{value}</dd>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <main className="m-fade-in flex min-h-dvh flex-col items-center justify-center bg-ink px-6 text-center">{children}</main>;
}

/** The forest header: game, round and what is happening on the left, the clock on the right. */
function TopBar({ snap, act, here }: { snap: Snapshot; act: HostSession["act"]; here: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- server clock offset from the last poll
    setOffset(Date.parse(snap.server_now) - Date.now());
  }, [snap.server_now]);

  const r = snap.round;
  const status = h.status[snap.status] ?? snap.status;
  const gathering = snap.status === "gathering";
  const shell = (title: string, sub: string, right?: React.ReactNode, bg = "bg-skog") => (
    <header className={cx("flex min-h-[4.75rem] items-center gap-3 px-4 pt-[max(0.6rem,env(safe-area-inset-top))] pb-2.5 text-white", bg)} data-testid="round-bar">
      <div className="min-w-0 flex-1">
        <p className="font-display truncate text-2xl font-extrabold leading-tight">{title}</p>
        <p className="line-clamp-2 leading-snug text-lys">{sub}</p>
      </div>
      {right}
    </header>
  );
  if (snap.status === "lobby")
    return shell(snap.plan?.rounds?.length ? h.round.playlist(snap.plan.rounds.length, Math.round(planTotalS(snap.plan) / 60)) : status, (snap.plan?.rounds ?? []).map(roundName).join(", "));
  if (snap.status === "ceremony") return shell(h.prize.title, `${h.pin} ${snap.pin}`);
  if (gathering) return shell(h.gatherPanel.here(here, snap.players.length), snap.playlist_done ? h.round.done : h.gatherHint);
  if (!r) return shell(status, `${h.pin} ${snap.pin}`);
  // 0020 Poengorientering: the clock counts to the time limit first, then to the end of the return window.
  const soLimitLeft = r.mode === "scoreo" && r.scoreo ? phaseLeftS(r.scoreo.limit_at, offset, now) : null;
  const soPast = r.mode === "scoreo" && !!r.scoreo && soLimitLeft === 0;
  const left = soLimitLeft && !soPast ? soLimitLeft : phaseLeftS(r.phase_ends_at, offset, now);
  const live = snap.status === "live";
  const paused = snap.status === "paused";
  const open = (snap.posts ?? []).filter((p) => !p.claimed_by).length;
  const taken = (snap.posts ?? []).filter((p) => p.claimed_by).length;
  const detail =
    live && r.mode === "scoreo"
      ? soPast ? `${h.round.scoreoLimit} ${h.round.scoreo(r.scoreo?.in ?? 0, r.scoreo?.of ?? 0)}` : h.round.scoreoPosts(r.scoreo?.total ?? 0)
    : live && r.mode === "posts"
      ? h.round.posts(open, taken)
      : live && r.mode === "tag"
        ? r.variant === "hide"
          ? [
              h.round.hideCounts(snap.players.filter((p) => p.role === "hunter").length, snap.players.filter((p) => p.role === "prey").length),
              (phaseLeftS(r.hide?.release_at ?? null, offset, now) ?? 0) > 0 ? h.round.hideRelease(phaseLeftS(r.hide?.release_at ?? null, offset, now) ?? 0) : h.round.hideReleased,
            ].join(", ")
        : r.variant === "fox"
          ? h.round.foxCounts(snap.players.filter((p) => p.role === "hunter").length)
          : h.round.counts(snap.players.filter((p) => p.role === "hunter").length, snap.players.filter((p) => p.role === "prey").length)
        : live && r.relay
          ? h.round.relay((snap.teams ?? []).map((t) => `${t.name} ${r.relay?.legs[String(t.n)] ?? 0}`).join(", "))
          : null;
  const sub = [h.round.of(r.idx + 1, r.count), detail ?? status.toLocaleLowerCase("nb"), r.practice ? h.round.practice : null].filter(Boolean).join(", ");
  return shell(
    snap.status === "breather" ? status : roundName(r),
    sub,
    <>
      {live && (
        <button className="ui-press font-display min-h-12 flex-none rounded-xl bg-skog-2 px-3 text-lg font-bold whitespace-nowrap" onClick={() => void act("extend", { seconds: 60 })} data-testid="round-extend">
          {h.round.extend}
        </button>
      )}
      <span className="font-display flex-none text-5xl font-black leading-none tabular-nums">{formatClock(left)}</span>
    </>,
    paused ? "bg-[#7a5200]" : undefined,
  );
}

/** «Start premieutdeling»: the spreading rule is on unless the teacher switches it off (PLAN §5.2). */
function CeremonyStart({ onStart }: { onStart: (spread: boolean) => void }) {
  const [spread, setSpread] = useState(true);
  return (
    <div className="space-y-5 pb-2">
      <p className="text-txt-dim">{h.prize.introBody}</p>
      <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-[var(--radius-ctl)] bg-ink-3 px-4 py-3 text-lg font-semibold">
        <input type="checkbox" className="size-6 accent-[var(--color-skog)]" checked={spread} onChange={(e) => setSpread(e.target.checked)} />
        {h.prize.spread}
      </label>
      <button className={buttonClass("primary", "xl", "w-full")} onClick={() => onStart(spread)} data-testid="ceremony-start">
        <IconTrophy size={22} />
        {h.prize.start}
      </button>
    </div>
  );
}
