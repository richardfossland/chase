// What the server has really heard from this phone, geofence-wise (urgent check,
// ADR-038). A fix counts only once a view has come back after it was sent: one that
// vanished on a dead socket or a failed request is sent as urgent again.

import { escalates, type FixSafety } from "@/lib/live/urgent";

export class SafetyLedger {
  private heard: FixSafety | null = null;
  private waiting: { safety: FixSafety; at: number } | null = null;

  constructor(
    /** An unanswered urgent fix is not repeated as urgent before this (the room's pace). */
    private readonly repeatMs: number,
  ) {}

  /** Should a fix like this skip the pacing and go now? */
  urgent(next: FixSafety, now: number): boolean {
    if (!escalates(this.heard, next)) return false;
    const w = this.waiting;
    return !w || escalates(w.safety, next) || now - w.at >= this.repeatMs;
  }

  sent(safety: FixSafety, now: number): void {
    this.waiting = { safety, at: now };
  }

  /** A view came back. */
  answered(): void {
    if (!this.waiting) return;
    this.heard = this.waiting.safety;
    this.waiting = null;
  }

  /** What was in the air is gone (socket or request failed). */
  lost(): void {
    this.waiting = null;
  }
}
