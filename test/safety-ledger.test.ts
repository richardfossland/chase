import { describe, expect, it } from "vitest";

import { SafetyLedger } from "@/lib/client/safetyLedger";
import { SAFE, type FixSafety } from "@/lib/live/urgent";

const out: FixSafety = { geofence: 2, forbidden: false };
const far: FixSafety = { geofence: 3, forbidden: false };

describe("SafetyLedger", () => {
  it("keeps a fix urgent until a view has come back after it", () => {
    const l = new SafetyLedger(1900);
    expect(l.urgent(out, 0)).toBe(true);
    l.sent(out, 0);
    l.lost(); // the socket died with it
    expect(l.urgent(out, 100)).toBe(true);
    l.sent(out, 100);
    l.answered();
    expect(l.urgent(out, 10_000)).toBe(false);
  });
  it("repeats an unanswered one at the room's pace, not on every GPS fix", () => {
    const l = new SafetyLedger(1900);
    l.sent(out, 1000);
    expect(l.urgent(out, 2000)).toBe(false);
    expect(l.urgent(far, 2000)).toBe(true); // worse than what is in the air
    expect(l.urgent(out, 2900)).toBe(true);
  });
  it("is urgent again after coming back inside and leaving once more", () => {
    const l = new SafetyLedger(1900);
    l.sent(out, 0);
    l.answered();
    l.sent(SAFE, 2000);
    l.answered();
    expect(l.urgent(out, 4000)).toBe(true);
  });
  it("ignores a view with nothing in the air", () => {
    const l = new SafetyLedger(1900);
    l.answered();
    expect(l.urgent(out, 0)).toBe(true);
  });
});
