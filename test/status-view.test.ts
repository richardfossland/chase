import { describe, expect, it } from "vitest";

import type { TickView } from "@/lib/client/api";
import { deniedCovers, mergeStatusView, statusWaitMs } from "@/lib/client/statusView";

const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 12, 0, s)).toISOString();
const view = (o: Partial<TickView>): TickView => ({ server_now: at(10), status: "live", round_idx: 0, claim: null, ...o }) as TickView;
const tag = { variant: "convert", code: "1234", immune_until: null, role_changed_at: null, hunters: 1, prey: 2 } as const;

describe("mergeStatusView", () => {
  it("shows the answer as it is without an earlier view, or when the class is stopped", () => {
    const next = view({ status: "gathering", server_now: at(20) });
    expect(mergeStatusView(null, next)).toBe(next);
    expect(mergeStatusView(view({ zone: { inside: false, dist_m: 1, pen: 2, hits: 0 } }), next)).toBe(next);
  });
  it("never lets an older answer replace a newer screen", () => {
    expect(mergeStatusView(view({ server_now: at(20) }), view({ server_now: at(19) }))).toBeNull();
  });
  it("keeps what only a position can tell inside the same round, but not «somebody is near»", () => {
    const prev = view({
      claim: { post_id: "p", hits: 1, need: 2 },
      zone: { inside: true, dist_m: 0, pen: 0, hits: 1 },
      tag: { ...tag, hunter_near: true, hunter_close: true },
    });
    const m = mergeStatusView(prev, view({ server_now: at(12), tag: { ...tag } }))!;
    expect(m.zone).toEqual(prev.zone);
    expect(m.tag?.hunter_near).toBeUndefined();
    expect(m.tag?.hunter_close).toBeUndefined();
    expect(m.claim).toBeNull();
  });
  it("drops the zone in a new round and an event that has closed", () => {
    const prev = view({ zone: { inside: true, dist_m: 0, pen: 0, hits: 1 }, event: { no: 1, closes_at: at(15) } as TickView["event"] });
    expect(mergeStatusView(prev, view({ server_now: at(12), round_idx: 1 }))!.zone).toBeUndefined();
    expect(mergeStatusView(prev, view({ server_now: at(12) }))!.event).toBeTruthy();
    expect(mergeStatusView(prev, view({ server_now: at(16) }))!.event).toBeUndefined();
  });
  it("takes safety from the server, never from the merge", () => {
    const safety = { geofence: 3, forbidden: false, outside_m: 40, uncertain: true } as const;
    expect(mergeStatusView(view({ safety: { ...safety, geofence: 0 } }), view({ server_now: at(12), safety }))!.safety).toEqual(safety);
  });
});

describe("deniedCovers", () => {
  it("lets a pupil without GPS permission see the stopped class, nothing else", () => {
    expect((["lobby", "countdown", "live", "paused", "breather", "gathering", "ceremony"] as const).filter((s) => !deniedCovers(s, true))).toEqual(["paused", "breather", "gathering", "ceremony"]);
    expect(deniedCovers("gathering", false)).toBe(true);
  });
});

describe("statusWaitMs", () => {
  const at = (o: { now: number; poll: boolean; fast?: boolean }) => statusWaitMs({ lastAt: 10_000, fast: true, ...o });
  it("lets the regular request in a fast phase wait 6 s", () => {
    expect(at({ now: 14_000, poll: true })).toBeGreaterThan(0);
    expect(at({ now: 15_900, poll: true })).toBe(0); // the 2 s timer fired a little early
  });
  it("answers a hint after the short gap", () => {
    expect(at({ now: 12_000, poll: false })).toBe(1000);
    expect(at({ now: 13_000, poll: false })).toBe(0);
  });
  it("keeps the slow phases as they were and asks at once the first time", () => {
    expect(at({ now: 20_000, poll: true, fast: false })).toBe(0);
    expect(statusWaitMs({ now: 0, lastAt: null, poll: true, fast: true })).toBe(0);
  });
});
