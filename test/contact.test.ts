import { describe, expect, it } from "vitest";

import { contactLimitMs, contactLost, effectiveSafety } from "@/lib/client/contact";
import type { SafetyGeo } from "@/lib/live/urgent";

// A square of about 220 × 220 m, with a forbidden square in its north-east corner.
const geo: SafetyGeo = {
  boundary: { coordinates: [[[10, 60], [10.004, 60], [10.004, 60.002], [10, 60.002], [10, 60]]] },
  forbidden: { coordinates: [[[[10.003, 60.0015], [10.004, 60.0015], [10.004, 60.002], [10.003, 60.002], [10.003, 60.0015]]]] },
};
const inside = { lat: 60.001, lng: 10.002, acc: 5, at: 1000 };
const outside = { lat: 60.003, lng: 10.002, acc: 5, at: 1000 };
const server = { geofence: 0, forbidden: false };

describe("out of contact", () => {
  it("is decided by the age of the last answer, longer than the gap between questions", () => {
    expect(contactLimitMs({ fast: true, freshFix: true })).toBe(6000);
    expect(contactLimitMs({ fast: true, freshFix: false })).toBeGreaterThan(6000 + 3000);
    expect(contactLimitMs({ fast: false, freshFix: true })).toBeGreaterThan(10_000);
    expect(contactLost(null, 99_000, 6000)).toBe(false);
    expect(contactLost(1000, 7000, 6000)).toBe(false);
    expect(contactLost(1000, 7001, 6000)).toBe(true);
  });

  it("warns from the phone's own position only when the server is silent", () => {
    const o = { server, geo, now: 2000 };
    expect(effectiveSafety({ ...o, lost: false, fix: outside })).toBe(server);
    expect(effectiveSafety({ ...o, lost: true, fix: outside }).geofence).toBeGreaterThanOrEqual(2);
    expect(effectiveSafety({ ...o, lost: true, fix: inside })).toEqual({ geofence: 0, forbidden: false });
    expect(effectiveSafety({ ...o, lost: true, fix: { ...inside, lat: 60.0018, lng: 10.0035 } }).forbidden).toBe(true);
  });

  it("keeps the server's last word without a fresh position", () => {
    const last = { geofence: 3, forbidden: false };
    const o = { server: last, geo, lost: true };
    expect(effectiveSafety({ ...o, fix: null, now: 2000 })).toBe(last);
    expect(effectiveSafety({ ...o, fix: inside, now: 100_000 })).toBe(last);
    expect(effectiveSafety({ ...o, server: undefined, fix: null, now: 2000 })).toEqual({ geofence: 0, forbidden: false });
  });
});
