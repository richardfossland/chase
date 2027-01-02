// The phone's SOS sending (PLAN §6, CLAUDE.md rule 4). «Læreren er varslet» is only
// said when the server has the alarm. Until then the phone keeps trying, and after a
// while says plainly that it has not got through. No React here.
//
//   idle    -- fire --> sending
//   sending -- ok answer, or the server's view shows the alarm --> sent
//   sending -- GIVE_UP_LOOK_MS without an answer --> failed (still trying)
//   sending/failed -- the server says no (auth, ended, kicked) --> failed, fatal (stops)
//   failed  -- «Prøv igjen» --> sending
//   any     -- reset (the teacher has answered) --> idle
//
// raise_sos is safe to repeat: there is one open SOS per pupil.

import { ApiError } from "@/lib/client/api";

export type SosPhase = "idle" | "sending" | "sent" | "failed";
export interface SosSendState {
  phase: SosPhase;
  /** The server refuses this phone: trying again by itself cannot help. */
  fatal: boolean;
}

export const SOS_IDLE: SosSendState = { phase: "idle", fatal: false };
/** «Fikk ikke sendt» is shown after this long; the attempts go on. */
export const SOS_FAIL_AFTER_MS = 10_000;
/** Pause after the nth failed attempt (the last value repeats). */
export const SOS_RETRY_MS = [1000, 2000, 4000, 5000] as const;
/** An attempt still unanswered after this long gets company (a hung connection). */
export const SOS_HEDGE_MS = 5000;
const MAX_INFLIGHT = 2;
/** A position older than this is not sent; the server uses the last one it has (F11). */
export const SOS_FIX_MAX_AGE_MS = 30_000;

export function sosPosition(fix: { lat: number; lng: number; at: number } | null, now: number): { lat?: number; lng?: number } {
  return fix && now - fix.at <= SOS_FIX_MAX_AGE_MS ? { lat: fix.lat, lng: fix.lng } : {};
}

const FATAL_CODES = new Set(["auth", "bad_token", "ended", "kicked", "not_found", "no_player"]);

export function isFatalSosError(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 401 || e.status === 410 || FATAL_CODES.has(e.code));
}

export class SosSender {
  state: SosSendState = SOS_IDLE;
  /** Bumped by fire/reset: answers to an earlier alarm are ignored. */
  private gen = 0;
  private inflight = 0;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private hedgeTimer: ReturnType<typeof setTimeout> | null = null;
  private failTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly opts: {
      send: () => Promise<unknown>;
      onState: (s: SosSendState) => void;
      onSent?: () => void;
    },
  ) {}

  private get trying(): boolean {
    return (this.state.phase === "sending" || this.state.phase === "failed") && !this.state.fatal;
  }

  private set(phase: SosPhase, fatal = false) {
    if (this.state.phase === phase && this.state.fatal === fatal) return;
    this.state = { phase, fatal };
    this.opts.onState(this.state);
  }

  fire() {
    if (this.trying) return;
    this.reset();
    this.start();
  }

  /** «Prøv igjen». */
  retry() {
    if (this.state.phase !== "failed") return;
    this.start();
  }

  /** The network or the page is back: try now instead of waiting. */
  kick() {
    if (!this.trying) return;
    this.failures = 0;
    this.attempt(MAX_INFLIGHT + 1);
  }

  /** The server's view shows the alarm. */
  confirm() {
    if (this.state.phase !== "sending" && this.state.phase !== "failed") return;
    this.clearTimers();
    this.set("sent");
  }

  reset() {
    this.gen++;
    this.inflight = 0;
    this.failures = 0;
    this.clearTimers();
    this.set("idle");
  }

  private start() {
    this.failures = 0;
    this.set("sending");
    if (this.failTimer) clearTimeout(this.failTimer);
    this.failTimer = setTimeout(() => {
      this.failTimer = null;
      if (this.state.phase === "sending") this.set("failed");
    }, SOS_FAIL_AFTER_MS);
    this.attempt(MAX_INFLIGHT + 1);
  }

  private attempt(max: number) {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (!this.trying || this.inflight >= max) return;
    const gen = this.gen;
    this.inflight++;
    if (this.hedgeTimer) clearTimeout(this.hedgeTimer);
    this.hedgeTimer = setTimeout(() => {
      this.hedgeTimer = null;
      this.attempt(MAX_INFLIGHT);
    }, SOS_HEDGE_MS);
    let answer: Promise<unknown>;
    try {
      answer = this.opts.send();
    } catch (e) {
      answer = Promise.reject(e);
    }
    answer.then(
      () => {
        if (gen !== this.gen) return;
        this.inflight--;
        if (this.state.phase === "sent") return;
        this.clearTimers();
        this.set("sent");
        this.opts.onSent?.();
      },
      (e) => {
        if (gen !== this.gen) return;
        this.inflight--;
        if (!this.trying) return;
        if (isFatalSosError(e)) {
          this.clearTimers();
          this.set("failed", true);
          return;
        }
        if (this.retryTimer) return;
        const pause = SOS_RETRY_MS[Math.min(this.failures++, SOS_RETRY_MS.length - 1)];
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          this.attempt(MAX_INFLIGHT);
        }, pause);
      },
    );
  }

  private clearTimers() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.hedgeTimer) clearTimeout(this.hedgeTimer);
    if (this.failTimer) clearTimeout(this.failTimer);
    this.retryTimer = this.hedgeTimer = this.failTimer = null;
  }
}

export type SosScreen = "sending" | "sent" | "failed" | "acked" | null;

/**
 * What the red (or green) screen says. `view` is the server's word, `before` the id of
 * the SOS the view already showed when the pupil pressed (an old receipt).
 */
export function sosScreen(o: {
  local: SosPhase;
  view: { id: string; acked: boolean } | null | undefined;
  dismissed: string | null;
  before: string | null;
}): SosScreen {
  const { local, view, dismissed, before } = o;
  const pressing = local === "sending" || local === "failed";
  if (view && !view.acked) return "sent";
  if (view && view.id !== dismissed && !(pressing && view.id === before)) return "acked";
  return local === "idle" ? null : local;
}
