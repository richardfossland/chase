// A pupil's phone that has stopped hearing from the server (rule 4). The server is
// still the truth (rule 1), but an old «inside» must not keep the warning away: the
// phone then checks its own position against the same thresholds (lib/live/urgent).

import { SAFE, fixSafety, type FixSafety, type SafetyGeo } from "@/lib/live/urgent";

/** A position older than this says nothing about where the pupil is now. */
const LOCAL_FIX_MAX_AGE_MS = 15_000;

/** How old the last answer may be. It must be longer than the gap between two questions. */
export function contactLimitMs(o: { fast: boolean; freshFix: boolean }): number {
  if (!o.fast) return 15_000; // lobby, pause: a tick every 10 s
  return o.freshFix ? 6000 : 11_000; // a tick every 2 s, or the screen alone every 6 s
}

export function freshFix(fix: { at: number } | null, now: number): boolean {
  return !!fix && now - fix.at <= LOCAL_FIX_MAX_AGE_MS;
}

export function contactLost(lastAnswerAt: number | null, now: number, limitMs: number): boolean {
  return lastAnswerAt !== null && now - lastAnswerAt > limitMs;
}

/** What the screen warns about: the server's word, or the phone's own while out of contact. */
export function effectiveSafety(o: {
  server: FixSafety | { geofence: number; forbidden: boolean } | null | undefined;
  lost: boolean;
  fix: { lat: number; lng: number; acc: number; at: number } | null;
  geo: SafetyGeo | null | undefined;
  now: number;
}): { geofence: number; forbidden: boolean } {
  if (o.lost && o.fix && freshFix(o.fix, o.now) && o.geo) return fixSafety(o.fix, o.geo);
  return o.server ?? SAFE;
}
