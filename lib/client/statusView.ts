// 0026 (ADR-043): the screen of a phone without a fresh GPS fix.
//
// The server answers without anything that depends on where the pupil stands. Inside the
// same round we keep what the last real tick said about those things; anything that
// claims somebody is near right now is dropped.

import type { SessionStatus, TickView } from "@/lib/client/api";

/** Shortest time between two status requests (hints and intervals share it). */
export const STATUS_GAP_MS = 3000;
/** The regular request in a fast phase: nothing asked for it, so it can wait longer. */
export const STATUS_POLL_MS = 6000;
/** Timers fire a little early or late; a poll this close to due is due. */
const POLL_SLACK_MS = 250;

/**
 * How long a status request must wait (0 = ask now). `poll` is the interval; anything
 * else (a hint, something the pupil just did, a new phase) only keeps the short gap.
 */
export function statusWaitMs(o: { now: number; lastAt: number | null; poll: boolean; fast: boolean }): number {
  if (o.lastAt === null) return 0;
  const gap = o.poll && o.fast ? STATUS_POLL_MS - POLL_SLACK_MS : STATUS_GAP_MS;
  return Math.max(0, o.lastAt + gap - o.now);
}

const inPlay = (s: SessionStatus) => s === "live" || s === "paused";

/** The view to show, or null when `next` is older than what is on the screen. */
export function mergeStatusView(prev: TickView | null, next: TickView): TickView | null {
  if (!prev) return next;
  if (Date.parse(next.server_now) < Date.parse(prev.server_now)) return null;
  if (prev.round_idx !== next.round_idx || !inPlay(prev.status) || !inPlay(next.status)) return next;
  const at = Date.parse(next.server_now);
  const out: TickView = { ...next };
  if (prev.zone) out.zone = prev.zone;
  if (prev.power) out.power = prev.power;
  if (prev.live) out.live = prev.live;
  if (prev.scoreo) out.scoreo = { ...prev.scoreo, claim: null };
  if (prev.event && Date.parse(prev.event.closes_at) > at) out.event = prev.event;
  if (prev.quiz && Date.parse(prev.quiz.until) > at) out.quiz = prev.quiz;
  return out;
}

/** Without GPS permission: show the help, except when the class is stopped and there is something to see. */
export function deniedCovers(status: SessionStatus, hasView: boolean): boolean {
  return !hasView || !(status === "paused" || status === "breather" || status === "gathering" || status === "ceremony");
}
