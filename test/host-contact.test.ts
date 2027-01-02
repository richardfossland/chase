import { describe, expect, it } from "vitest";

import { HOST_SILENT_MS, hostSilentS, hostWarning } from "@/lib/client/live";

describe("the teacher's contact warning", () => {
  it("counts the seconds once the last answer is too old", () => {
    expect(hostSilentS(null, 100_000)).toBeNull();
    expect(hostSilentS(100_000, 100_000 + HOST_SILENT_MS - 1)).toBeNull();
    expect(hostSilentS(100_000, 100_000 + HOST_SILENT_MS)).toBe(7);
    expect(hostSilentS(100_000, 142_500)).toBe(42);
  });
  it("shows every error except auth", () => {
    for (const e of ["network", "timeout", "server_error", "rate_limited", "bad_state"]) {
      expect(hostWarning(e, null)).toEqual({ error: e, silentS: null });
    }
    expect(hostWarning("auth", null)).toBeNull();
    expect(hostWarning(null, null)).toBeNull();
    expect(hostWarning(null, 12)).toEqual({ error: null, silentS: 12 });
  });
});
