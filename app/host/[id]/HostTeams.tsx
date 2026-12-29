"use client";

// Teacher side of phase 5 (0009): team scores under the alarm strip, the
// teams sheet (deal / redeal before the first team round, members, move a
// pupil) and the move row on the player card. The server decides.

import { useState } from "react";

import type { HostPlayer, Snapshot } from "@/lib/client/api";
import { no } from "@/lib/locale/no";

import { buttonClass } from "@/lib/client/ui";

import { InfoNote } from "./InfoNote";
import type { HostSession } from "./useHostSession";

const tt = no.teams;
const th = no.teams.host;

function teamText(color: string) {
  return color === "#f5b800" ? "#10251d" : "#ffffff";
}

/** Live team points + the round objective, under the alarms (rule 4). */
export function TeamsChip({ snap, onOpen }: { snap: Snapshot; onOpen: () => void }) {
  const teams = snap.teams ?? [];
  if (teams.length < 2 || snap.status === "ceremony") return null;
  const r = snap.round;
  const live = snap.status === "live" || snap.status === "paused";
  const nameOf = (n: number | null) => teams.find((t) => t.n === n)?.name ?? null;
  let obj: string | null = null;
  if (live && r?.flags?.length) {
    obj = th.flags(teams.map((t) => `${t.name} ${r.flags!.filter((f) => f.owner === t.n).length}`).join(", "));
  } else if (live && r?.hill) obj = th.hill(nameOf(r.hill.holder));
  return (
    <button
      className="ui-press m-drop-in pointer-events-auto max-w-full rounded-xl text-left"
      onClick={onOpen}
      data-testid="teams-chip"
    >
      <div className="flex flex-wrap gap-1.5">
        {teams.map((t) => (
          <span key={t.n} className="font-display rounded-lg border-2 border-white px-3 py-1 text-lg font-bold tabular-nums" style={{ background: t.color, color: teamText(t.color) }}>
            {t.name} {t.points}
          </span>
        ))}
      </div>
      {obj && <p className="font-display mt-1.5 inline-block rounded-lg border-2 border-txt bg-ink-2 px-2.5 py-0.5 font-semibold">{obj}</p>}
    </button>
  );
}

/** Members per team, deal / redeal, tap a pupil to move them. */
export function TeamsSheet({ snap, hs, onSelect }: { snap: Snapshot; hs: HostSession; onSelect: (id: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const teams = snap.teams ?? [];
  const teamOf = snap.team_of ?? {};
  // Redeal only before a team round has been played (the server says teams_locked otherwise).
  const canDeal = snap.status === "lobby" || snap.status === "countdown" || snap.status === "breather";
  const deal = async () => {
    setBusy(true);
    const e = await hs.tryAct("teams_deal");
    setErr(e ? (th.errors[e] ?? no.host.errors.default) : null);
    setBusy(false);
  };
  const loose = snap.players.filter((p) => teamOf[p.id] === undefined && p.role !== "referee");
  return (
    <div className="space-y-4 pb-2" data-testid="teams-sheet">
      {!teams.length && <p className="text-txt-dim">{th.notDealt}</p>}
      <div className="flex items-start gap-2">
        {canDeal ? (
          <button className={buttonClass("primary", "lg", "flex-1")} disabled={busy} onClick={() => void deal()} data-testid="teams-deal">
            {teams.length ? th.redeal : th.deal}
          </button>
        ) : (
          <p className="flex min-h-12 flex-1 items-center text-sm font-bold text-txt-dim">{th.locked}</p>
        )}
        <InfoNote className="shrink-0">{th.dealHint}</InfoNote>
      </div>
      {err && <p className="m-drop-in rounded-2xl bg-warn/20 px-4 py-2.5 text-sm font-bold text-warn-text">{err}</p>}
      {teams.map((t) => (
        <div key={t.n} className="overflow-hidden rounded-2xl border-2 border-txt">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5" style={{ background: t.color, color: teamText(t.color) }}>
            <div>
              <p className="font-display text-2xl font-extrabold leading-tight">{tt.team(t.name)}</p>
              <p className="font-medium">{th.members(t.members)}</p>
            </div>
            <span className="font-display text-4xl font-black tabular-nums">{t.points}</span>
          </div>
          <div className="flex flex-wrap gap-2 p-3">
            {snap.players
              .filter((p) => teamOf[p.id] === t.n)
              .map((p) => (
                <button key={p.id} className="ui-press font-display min-h-12 rounded-xl bg-ink-3 px-3.5 text-lg font-semibold" onClick={() => onSelect(p.id)}>
                  {p.nickname}
                </button>
              ))}
          </div>
        </div>
      ))}
      {teams.length > 0 && loose.length > 0 && (
        <p className="text-sm text-txt-dim">
          <span className="font-bold">{th.noTeam}:</span> {loose.map((p) => p.nickname).join(", ")}
        </p>
      )}
    </div>
  );
}

/** On the player card: which team, and buttons to move. */
export function TeamMoveRow({ p, snap, hs }: { p: HostPlayer; snap: Snapshot; hs: HostSession }) {
  const teams = snap.teams ?? [];
  if (teams.length < 2 || p.role === "referee") return null;
  const mine = snap.team_of?.[p.id];
  return (
    <div data-testid="team-move">
      <p className="font-display text-lg font-bold">{th.move}</p>
      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
        {teams.map((t) => (
          <button
            key={t.n}
            disabled={t.n === mine}
            className="ui-press font-display min-h-12 rounded-xl text-lg font-bold disabled:ring-[3px] disabled:ring-txt disabled:ring-offset-2 disabled:ring-offset-ink-2"
            style={{ background: t.color, color: teamText(t.color) }}
            onClick={() => void hs.act("team_set", { player_id: p.id, team: t.n })}
            aria-pressed={t.n === mine}
          >
            {t.name}
          </button>
        ))}
      </div>
    </div>
  );
}
