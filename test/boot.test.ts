import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/client/api";
import { bootFailure, bootRetryMs } from "@/lib/client/boot";

const err = (status: number, code: string) => new ApiError(status, code, null);

describe("a failed bootstrap", () => {
  it("is tried again on network trouble and server errors", () => {
    for (const e of [err(0, "network"), err(0, "timeout"), err(500, "server_error"), err(503, "error"), err(429, "rate_limited")]) {
      expect(bootFailure(e)).toBe("retry");
    }
    expect(bootFailure(new TypeError("x"))).toBe("retry");
  });
  it("is «Fant ikke økta» only when the server says so", () => {
    expect(bootFailure(err(401, "auth"))).toBe("lost");
    expect(bootFailure(err(404, "not_found"))).toBe("lost");
    expect(bootFailure(err(403, "kicked"))).toBe("kicked");
    expect(bootFailure(err(410, "ended"))).toBe("ended");
  });
  it("waits longer each time, up to 10 s", () => {
    expect([0, 1, 2, 3, 4, 50].map(bootRetryMs)).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000]);
  });
});
