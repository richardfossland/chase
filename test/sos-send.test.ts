import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/client/api";
import { SosSender, sosPosition, sosScreen, type SosSendState } from "@/lib/client/sosSend";

type Deferred = { resolve: () => void; reject: (e: unknown) => void };

function setup() {
  const calls: Deferred[] = [];
  const states: SosSendState[] = [];
  const onSent = vi.fn();
  const s = new SosSender({
    send: () => new Promise<void>((resolve, reject) => calls.push({ resolve, reject })),
    onState: (x) => states.push(x),
    onSent,
  });
  return { s, calls, states, onSent };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const offline = () => new ApiError(0, "network", null);

describe("SosSender", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is not «sent» before the server has answered ok", async () => {
    const { s, calls, onSent } = setup();
    s.fire();
    expect(s.state).toEqual({ phase: "sending", fatal: false });
    await tick(3000);
    expect(s.state.phase).toBe("sending");
    calls[0].resolve();
    await tick();
    expect(s.state.phase).toBe("sent");
    expect(onSent).toHaveBeenCalledTimes(1);
    await tick(60_000);
    expect(calls).toHaveLength(1);
  });

  it("says «failed» after 10 s and keeps trying, never more than 5 s apart", async () => {
    const { s, calls } = setup();
    const times: number[] = [];
    const t0 = Date.now();
    s.fire();
    for (let i = 0; i < 12; i++) {
      times.push(Date.now() - t0);
      calls[i].reject(offline());
      while (calls.length === i + 1) await tick(100);
    }
    expect(times.slice(0, 5)).toEqual([0, 1000, 3000, 7000, 12000]);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(Math.max(...gaps)).toBe(5000);
    expect(s.state).toEqual({ phase: "failed", fatal: false });
    calls[calls.length - 1].resolve();
    await tick();
    expect(s.state.phase).toBe("sent");
  });

  it("shows «failed» at 10 s, not before", async () => {
    const { s } = setup();
    s.fire();
    await tick(9999);
    expect(s.state.phase).toBe("sending");
    await tick(1);
    expect(s.state.phase).toBe("failed");
  });

  it("sends a second request when the first one hangs, but not more", async () => {
    const { s, calls } = setup();
    s.fire();
    await tick(5000);
    expect(calls).toHaveLength(2);
    await tick(60_000);
    expect(calls).toHaveLength(2);
    calls[0].resolve();
    await tick();
    expect(s.state.phase).toBe("sent");
  });

  it("tries at once when the network or the page comes back", async () => {
    const { s, calls } = setup();
    s.fire();
    calls[0].reject(offline());
    await tick(10);
    s.kick();
    expect(calls).toHaveLength(2);
    await tick(4000);
    expect(calls).toHaveLength(2); // the waiting retry was replaced, not added
  });

  it("does not kick when idle or already sent", async () => {
    const { s, calls } = setup();
    s.kick();
    expect(calls).toHaveLength(0);
    s.fire();
    calls[0].resolve();
    await tick();
    s.kick();
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["401", new ApiError(401, "auth", null)],
    ["410", new ApiError(410, "ended", null)],
    ["not_found", new ApiError(404, "not_found", null)],
  ])("stops on %s and shows «ring læreren»; «Prøv igjen» tries again", async (_n, err) => {
    const { s, calls } = setup();
    s.fire();
    calls[0].reject(err);
    await tick(120_000);
    expect(s.state).toEqual({ phase: "failed", fatal: true });
    s.kick();
    expect(calls).toHaveLength(1);
    s.retry();
    expect(s.state).toEqual({ phase: "sending", fatal: false });
    expect(calls).toHaveLength(2);
  });

  it("keeps trying on a server error", async () => {
    const { s, calls } = setup();
    s.fire();
    calls[0].reject(new ApiError(500, "server_error", null));
    await tick(1000);
    expect(calls).toHaveLength(2);
    expect(s.state.fatal).toBe(false);
  });

  it("«Prøv igjen» sends at once and shows «sending» again", async () => {
    const { s, calls } = setup();
    s.fire();
    calls[0].reject(offline());
    await tick(1000);
    calls[1].reject(offline());
    await tick(10_000);
    expect(s.state.phase).toBe("failed");
    const n = calls.length;
    s.retry();
    expect(s.state.phase).toBe("sending");
    expect(calls.length).toBe(n + 1);
    await tick(10_000);
    expect(s.state.phase).toBe("failed");
  });

  it("is «sent» when the server's view shows the alarm, and stops trying", async () => {
    const { s, calls } = setup();
    s.fire();
    calls[0].reject(offline());
    await tick();
    s.confirm();
    await tick(60_000);
    expect(s.state.phase).toBe("sent");
    expect(calls).toHaveLength(1);
  });

  it("ignores a late answer after reset", async () => {
    const { s, calls } = setup();
    s.fire();
    s.reset();
    calls[0].resolve();
    await tick(60_000);
    expect(s.state.phase).toBe("idle");
    expect(calls).toHaveLength(1);
  });

  it("does not start twice while trying", () => {
    const { s, calls } = setup();
    s.fire();
    s.fire();
    expect(calls).toHaveLength(1);
  });
});

describe("sosPosition (F11)", () => {
  const fix = { lat: 60, lng: 10, at: 100_000 };
  it("sends a position only when the fix is at most 30 s old", () => {
    expect(sosPosition(fix, 130_000)).toEqual({ lat: 60, lng: 10 });
    expect(sosPosition(fix, 130_001)).toEqual({});
    expect(sosPosition(null, 0)).toEqual({});
  });
});

describe("sosScreen", () => {
  const base = { view: null, dismissed: null, before: null };
  it("follows the phone until the server has something to say", () => {
    expect(sosScreen({ ...base, local: "idle" })).toBeNull();
    expect(sosScreen({ ...base, local: "sending" })).toBe("sending");
    expect(sosScreen({ ...base, local: "failed" })).toBe("failed");
    expect(sosScreen({ ...base, local: "sent" })).toBe("sent");
  });
  it("is «sent» when the view shows an open SOS, whatever the phone thinks", () => {
    for (const local of ["idle", "sending", "failed"] as const) {
      expect(sosScreen({ ...base, local, view: { id: "a", acked: false } })).toBe("sent");
    }
  });
  it("shows the teacher's receipt until it is dismissed", () => {
    const view = { id: "a", acked: true };
    expect(sosScreen({ ...base, local: "sent", view })).toBe("acked");
    expect(sosScreen({ ...base, local: "idle", view, dismissed: "a" })).toBeNull();
  });
  it("never answers a new press with an old receipt", () => {
    expect(sosScreen({ local: "sending", view: { id: "a", acked: true }, dismissed: null, before: "a" })).toBe("sending");
    expect(sosScreen({ local: "sent", view: { id: "a", acked: true }, dismissed: null, before: "a" })).toBe("sent");
    // A receipt for an alarm that was not there before the press: ours got through.
    expect(sosScreen({ local: "failed", view: { id: "b", acked: true }, dismissed: null, before: "a" })).toBe("acked");
  });
});
