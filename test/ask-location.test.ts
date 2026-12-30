import { describe, expect, it } from "vitest";

import { askLocation } from "@/lib/client/gps";

const geo = (code: number | null) =>
  ({
    getCurrentPosition: (ok: () => void, bad: (e: object) => void) =>
      code === null ? ok() : bad({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }),
  }) as unknown as Geolocation;

describe("askLocation (ADR-044)", () => {
  it("lets a pupil in when the phone may share its location", async () => {
    expect(await askLocation(geo(null))).toBe("ok");
  });
  it("stops a refusal", async () => {
    expect(await askLocation(geo(1))).toBe("denied");
  });
  it("does not mistake a missing fix for a refusal", async () => {
    expect(await askLocation(geo(2))).toBe("ok");
    expect(await askLocation(geo(3))).toBe("ok");
  });
  it("says so when the browser has no location", async () => {
    expect(await askLocation(undefined)).toBe("unsupported");
  });
});
