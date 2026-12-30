"use client";

// Storskjerm (fase 7, PLAN §2/§13): projector view for the gym hall — round
// clock, an overview map without names, team points and flags/hill, the
// event, and the ceremony in big format. Read-only; uses the teacher's host
// token from this browser (open it on the PC by the projector, or cast the tab).

import "maplibre-gl/dist/maplibre-gl.css";

import { useEffect, useMemo, useState } from "react";

import { identity } from "@/lib/client/identity";
import { QRCode } from "@/lib/client/QRCode";
import { cx } from "@/lib/client/ui";
import { Skjerm } from "@/lib/client/ui/brand";
import { IconCheck, IconZap } from "@/lib/client/ui/icons";
import { no } from "@/lib/locale/no";
import { formatClock, phaseLeftS } from "@/lib/rules/game";

import HostMap from "../HostMap";
import { useHostSession } from "../useHostSession";

const sc = no.screen;
const prize = no.host.prize;

export default function BigScreen({ sessionId }: { sessionId: string }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is client-only
    setToken(identity.hostToken(sessionId));
  }, [sessionId]);
  const hs = useHostSession(sessionId, token ?? null);
  const [now, setNow] = useState(() => Date.now());
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window is client-only
    setOrigin(window.location.origin);
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  const snap = hs.snap;
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- server clock offset from the last poll
    if (snap) setOffset(Date.parse(snap.server_now) - Date.now());
  }, [snap]);
  const noSos = useMemo(() => new Set<string>(), []);

  if (token === undefined) return null;
  if (!token || hs.error === "auth") return <Full><p className="text-3xl font-black">{sc.noToken}</p></Full>;
  if (!snap || !hs.geo) return <Full><p className="text-3xl font-black opacity-70">…</p></Full>;

  const r = snap.round;
  // 0020 Poengorientering: count to the time limit first, then to the end of the return window.
  const soLimitLeft = r?.mode === "scoreo" && r.scoreo ? phaseLeftS(r.scoreo.limit_at, offset, now) : null;
  const left = soLimitLeft ? soLimitLeft : phaseLeftS(r?.phase_ends_at, offset, now);
  const modes = no.host.round.modes;
  const roundName = r ? (r.mode === "tag" ? no.host.round.variants[r.variant ?? "convert"] : modes[r.mode]) + (r.practice ? no.host.round.practiceTag : "") : "";
  const teams = [...(snap.teams ?? [])].sort((a, b) => a.n - b.n);
  const ev = snap.event && !snap.event.done ? snap.event : null;
  // 0023 Gjemsel: the projector shows no player dots while the hunt is on (the teacher's own panel still sees everybody).
  const hideLive = r?.variant === "hide" && (snap.status === "live" || snap.status === "paused");
  const hideLeft = hideLive ? (phaseLeftS(r?.hide?.release_at ?? null, offset, now) ?? 0) : 0;

  if (snap.status === "ceremony" && snap.ceremony) {
    const c = snap.ceremony;
    const last = c.revealed[c.revealed.length - 1];
    return (
      <Full>
        {c.step === 0 || !last ? (
          <>
            <Skjerm size={96} />
            <p className="m-rise-in mt-8 text-8xl font-black">{prize.intro}</p>
          </>
        ) : (
          <div key={c.step} className="flex min-h-0 w-full max-w-6xl flex-1 flex-col self-stretch" data-testid="podium">
            <div className="flex items-end justify-between gap-6 text-left">
              <h1 className="text-6xl leading-none font-black xl:text-8xl">{no.ceremony.cats[last.cat] ?? last.cat}</h1>
              <p className="font-display text-3xl font-bold text-txt-dim">{prize.of(Math.min(c.step, c.total), c.total)}</p>
            </div>
            <ol className="mx-auto mt-auto -mb-8 flex w-full max-w-5xl items-end justify-center gap-4">
              {[1, 0, 2].map((k) => {
                const e = last.entries[k];
                if (!e) return null;
                return (
                  <li key={k} className="min-w-0 flex-1">
                    <p className="flex items-center justify-center gap-3 text-4xl leading-tight font-black [overflow-wrap:anywhere] xl:text-6xl">
                      {e.color && <span className="size-8 flex-none rounded-full border-4 border-white" style={{ background: e.color }} aria-hidden />}
                      <span className="min-w-0">{e.nickname}</span>
                    </p>
                    <p className="mt-2 mb-4 text-3xl font-semibold tabular-nums xl:text-4xl">{no.ceremony.value(last.cat, e.value === null ? null : Number(e.value))}</p>
                    <p
                      className={cx("m-sheet-in rounded-t-2xl pt-6 text-8xl leading-none font-black text-on-accent", k === 0 ? "h-[45vh] bg-gold" : k === 1 ? "h-[31vh] bg-white" : "h-[22vh] bg-white")}
                    >
                      {e.place}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </Full>
    );
  }

  if (snap.status === "lobby") {
    return (
      <Full>
        <div className="flex flex-wrap items-center justify-center gap-16 text-left">
          {origin && (
            <div className="rounded-3xl bg-white p-8">
              <QRCode value={`${origin}/j/${snap.pin}`} size={420} />
            </div>
          )}
          <div>
            <p className="flex items-center gap-5 text-5xl font-black">
              <Skjerm size={52} />
              {no.landing.join}
            </p>
            <p className="font-display mt-4 text-[10rem] leading-none font-extrabold tabular-nums">
              {snap.pin.slice(0, 3)} {snap.pin.slice(3)}
            </p>
            {origin && <p className="font-display mt-5 text-4xl font-bold text-txt-dim">{origin.replace(/^https?:\/\//, "")}</p>}
            <p className="mt-10 text-5xl font-black">
              <span key={snap.players.length} className="m-pop mr-4 inline-block text-8xl text-gold tabular-nums">
                {snap.players.length}
              </span>
              {sc.joined(snap.players.length)}
            </p>
          </div>
        </div>
      </Full>
    );
  }

  return (
    <div className="theme-dark m-fade-in grid h-dvh w-full grid-cols-[1fr_30rem] bg-ink text-txt" data-testid="big-screen">
      <div className="relative">
        <HostMap
          geo={hs.geo}
          players={hideLive ? [] : snap.players}
          posts={snap.posts ?? []}
          sosPlayers={noSos}
          status={snap.status}
          zone={r?.zone ?? null}
          serverNow={snap.server_now}
          eventTarget={ev && ev.kind === "sprint" ? ev.target : null}
          teams={snap.teams}
          teamOf={snap.team_of}
          flags={r?.flags ?? null}
          hill={r?.hill ?? null}
          relay={r?.relay ?? null}
          anonymous
          onSelect={() => {}}
        />
      </div>
      <aside className="flex flex-col gap-8 bg-ink p-10">
        <div key={`${snap.status}-${r?.idx ?? -1}`}>
          <p className="text-5xl leading-tight font-black">{r ? roundName : no.host.status[snap.status]}</p>
          {r && (
            <p className="font-display mt-1 text-2xl font-bold text-txt-dim">
              {no.host.round.of(r.idx + 1, r.count)}
              {snap.status !== "live" && `, ${(no.host.status[snap.status] ?? snap.status).toLowerCase()}`}
            </p>
          )}
          {r?.practice && <p className="mt-2 text-2xl font-black text-gold-text">{no.host.round.practice}</p>}
          {hideLive && <p className="mt-2 text-2xl font-black text-gold-text">{hideLeft > 0 ? no.host.round.hideBoard(hideLeft) : no.host.round.hideBoardLive}</p>}
          {snap.playlist_done ? (
            <p className="mt-8 flex items-start gap-4 text-4xl leading-tight font-black">
              <IconCheck size={44} className="shrink-0 text-ok-text" />
              {no.host.round.done}
            </p>
          ) : (
            <p className="font-display mt-6 text-[9rem] leading-none font-extrabold tabular-nums">{formatClock(left)}</p>
          )}
        </div>
        {ev && (
          <div key={ev.kind} className="m-drop-in rounded-2xl bg-warn px-6 py-5 text-on-accent">
            <p className="flex items-center gap-3 text-3xl font-black">
              <IconZap size={30} className="shrink-0" />
              {no.events.kinds[ev.kind]}
            </p>
            {ev.mission_text && <p className="mt-1 text-xl font-bold">{ev.mission_text}</p>}
          </div>
        )}
        {teams.length >= 2 && (
          <div>
            <p className="sr-only">{sc.teams}</p>
            <div className="space-y-3">
              {teams.map((t) => (
                <div key={t.n} className="flex items-center justify-between rounded-2xl px-6 py-4 text-4xl font-black transition-transform duration-[var(--dur-3)]" style={{ background: t.color, color: t.color === "#f5b800" ? "#10251d" : "#fff" }}>
                  <span>{t.name}</span>
                  <span className="tabular-nums">
                    {r?.relay && <span className="mr-3 text-xl opacity-80">{no.relay.legs(r.relay.legs[String(t.n)] ?? 0)}</span>}
                    <span key={t.points} className="m-bump inline-block">{t.points}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="font-display mt-auto text-3xl font-bold text-txt-dim">{sc.join(snap.pin)}</p>
      </aside>
    </div>
  );
}

function Full({ children }: { children: React.ReactNode }) {
  return <main className="theme-dark flex h-dvh w-full flex-col items-center justify-center bg-ink p-8 text-center text-txt">{children}</main>;
}
