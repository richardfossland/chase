"use client";

// Teacher's «Overraskelse» (0007, PLAN §4/§6): start one in two taps (button, then kind),
// follow it (countdown, who made it), stop it, confirm missions, and switch
// the automatic events on/off. The server decides what fits the round.

import { useEffect, useState } from "react";

import type { HostEventView, Snapshot } from "@/lib/client/api";
import { no } from "@/lib/locale/no";
import { formatClock } from "@/lib/rules/game";
import type { EventKind } from "@/lib/rules/events";

import { buttonClass, cx } from "@/lib/client/ui";
import { IconCheck, IconStop, IconZap } from "@/lib/client/ui/icons";

import type { HostSession } from "./useHostSession";

const e = no.events;

function useLeftS(until: string | null | undefined, serverNow: string): number | null {
  const [now, setNow] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- server clock offset from the last poll
    setOffset(Date.parse(serverNow) - Date.now());
  }, [serverNow]);
  if (!until) return null;
  return Math.max(0, Math.ceil((Date.parse(until) - (now + offset)) / 1000));
}

/** Small chip under the alarms while a surprise runs. Tap opens the sheet. */
export function EventChip({ snap, onOpen }: { snap: Snapshot; onOpen: () => void }) {
  const ev = snap.event;
  const left = useLeftS(ev?.ends_at, snap.server_now);
  const pending = snap.mission_pending?.length ?? 0;
  if ((!ev || ev.done) && !pending) return null;
  return (
    <button
      className="ui-press m-drop-in font-display pointer-events-auto flex min-h-12 w-full max-w-md items-center gap-3 rounded-xl border-2 border-on-accent bg-warn px-3.5 py-2 text-left text-lg font-bold text-on-accent"
      onClick={onOpen}
      data-testid="event-chip"
    >
      <IconZap size={18} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        {ev && !ev.done ? `${e.kinds[ev.kind]}, ${e.entries(ev.entries.filter((x) => x.state !== "pending").length)}` : e.pendingTitle(pending)}
      </span>
      {ev && !ev.done && <span className="tabular-nums">{formatClock(left)}</span>}
      {pending > 0 && ev && !ev.done && <span className="rounded-full bg-white/80 px-2 py-0.5 text-on-accent">{pending}</span>}
    </button>
  );
}

export function EventSheet({ snap, hs }: { snap: Snapshot; hs: HostSession }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ev = snap.event;
  const running = ev && !ev.done ? ev : null;
  // 0023 Gjemsel: no events (the server refuses event_start with `hide`); the buttons are hidden.
  const kinds = snap.round?.variant === "hide" ? [] : (snap.event_kinds ?? []);
  const pending = snap.mission_pending ?? [];

  async function run(action: Parameters<HostSession["tryAct"]>[0], payload?: Record<string, unknown>) {
    setBusy(true);
    const code = await hs.tryAct(action, payload);
    setBusy(false);
    setErr(code ? (e.errors[code] ?? no.host.errors.default) : null);
    return !code;
  }

  return (
    <div className="space-y-5 pb-2" data-testid="event-sheet">
      {err && <p className="m-drop-in rounded-2xl bg-warn/20 px-4 py-2.5 text-sm font-bold text-warn-text">{err}</p>}

      {running ? (
        <RunningEvent ev={running} serverNow={snap.server_now} onStop={() => void run("event_stop")} />
      ) : kinds.length ? (
        <div className="m-stagger grid grid-cols-2 gap-2.5">
          {kinds.map((k: EventKind, i) => (
            <button
              key={k}
              disabled={busy}
              style={{ "--i": i } as React.CSSProperties}
              className="ui-press flex min-h-24 flex-col justify-start rounded-xl border-2 border-line px-3.5 py-3 text-left hover:border-txt disabled:opacity-50"
              onClick={() => void run("event_start", { kind: k })}
              data-testid={`event-${k}`}
            >
              <span className="font-display block text-xl font-bold leading-tight">{e.kinds[k]}</span>
              <span className="mt-1 block text-[0.95rem] leading-snug text-txt-dim">{e.hostDesc[k]}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="py-2 text-txt-dim">{e.notLive}</p>
      )}

      {pending.length > 0 && (
        <div className="m-rise-in rounded-2xl bg-ink-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-display text-xl font-bold leading-tight">{e.pendingTitle(pending.length)}</p>
            <button className={buttonClass("dark", "md", "flex-none")} onClick={() => void run("mission_confirm")} data-testid="confirm-all">
              {e.confirmAll}
            </button>
          </div>
          <ul className="mt-3 space-y-1.5">
            {pending.map((p) => (
              <li key={p.player_id} className="host-join flex items-center justify-between gap-2">
                <span className="font-display truncate text-lg font-semibold">{p.nickname}</span>
                <button className={buttonClass("secondary", "md", "px-4")} onClick={() => void run("mission_confirm", { player_id: p.player_id })}>
                  <IconCheck size={16} />
                  {e.confirm}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {snap.events_every_s > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
          <span className="font-display text-lg font-semibold">{e.autoState(snap.events_auto, snap.events_every_s)}</span>
          <button className={buttonClass("secondary", "md", "flex-none")} onClick={() => void run("events_auto", { on: !snap.events_auto })}>
            {snap.events_auto ? e.autoOff : e.autoOn}
          </button>
        </div>
      )}
    </div>
  );
}

function RunningEvent({ ev, serverNow, onStop }: { ev: HostEventView; serverNow: string; onStop: () => void }) {
  const left = useLeftS(ev.ends_at, serverNow);
  const made = ev.entries.filter((x) => x.state !== "pending");
  return (
    <div className="m-rise-in rounded-2xl border-2 border-txt bg-warn p-5 text-on-accent">
      <div className="flex items-center justify-between">
        <p className="font-display text-2xl font-black">{e.kinds[ev.kind]}</p>
        <p className="font-display text-4xl font-black tabular-nums">{formatClock(left)}</p>
      </div>
      {ev.kind === "mission" && (ev.mission_text || ev.mission !== null) && (
        <p className="mt-1 text-lg font-bold">{ev.mission_text ?? e.missions[ev.mission!]}</p>
      )}
      <p className="mt-1 font-medium">{e.hostDesc[ev.kind]}</p>
      {made.length > 0 && (
        <ol className="mt-3 space-y-1">
          {made.map((x) => (
            <li key={x.player_id} className="host-join flex justify-between gap-2 rounded-lg bg-white px-3 py-1.5">
              <span className="font-bold">{x.place ? `${x.place}. ` : ""}{x.nickname}</span>
              <span className="font-bold tabular-nums">+{x.points}{x.powerup ? `, ${e.powerups[x.powerup]}` : ""}</span>
            </li>
          ))}
        </ol>
      )}
      <button
        className={cx("ui-press mt-5 flex min-h-12 w-full items-center justify-center gap-2 font-display rounded-[var(--radius-ctl)] bg-white text-lg font-bold text-danger")}
        onClick={onStop}
      >
        <IconStop size={16} />
        {e.stop}
      </button>
    </div>
  );
}
