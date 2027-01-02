import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WAKE_RETRY_MS, keepWakeLock } from "@/lib/client/gps";

function fakes() {
  const locks: { released: boolean; drop: () => void }[] = [];
  const request = vi.fn(async () => {
    const onRelease: (() => void)[] = [];
    const l = { released: false, drop: () => onRelease.forEach((f) => f()) };
    locks.push(l);
    return {
      release: async () => {
        l.released = true;
        l.drop();
      },
      addEventListener: (_t: string, f: () => void) => void onRelease.push(f),
    };
  });
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_t: string, f: () => void) => void listeners.add(f),
    removeEventListener: (_t: string, f: () => void) => void listeners.delete(f),
  };
  const show = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    listeners.forEach((f) => f());
  };
  return { locks, request, doc: doc as unknown as Document, show };
}

describe("keepWakeLock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks again when the system releases the lock while the page is shown", async () => {
    const f = fakes();
    const stop = keepWakeLock({ request: f.request as never }, f.doc);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.request).toHaveBeenCalledTimes(1);
    f.locks[0].drop();
    await vi.advanceTimersByTimeAsync(WAKE_RETRY_MS);
    expect(f.request).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.locks[1].released).toBe(true);
    expect(f.request).toHaveBeenCalledTimes(2);
  });

  it("waits until the page is visible again", async () => {
    const f = fakes();
    const stop = keepWakeLock({ request: f.request as never }, f.doc);
    await vi.advanceTimersByTimeAsync(0);
    f.show("hidden");
    f.locks[0].drop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.request).toHaveBeenCalledTimes(1);
    f.show("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(f.request).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe("watchAudio", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("notices that the sound stopped, and a tap brings it back", async () => {
    const ctx = { state: "running", resume: vi.fn(async () => void (ctx.state = "running")) };
    vi.stubGlobal("window", {
      AudioContext: class {
        constructor() {
          return ctx;
        }
      },
    });
    const f = fakes();
    vi.stubGlobal("document", f.doc);
    vi.resetModules();
    const { watchAudio, unlockAudio, AUDIO_CHECK_MS } = await import("@/lib/client/sound");
    const seen: boolean[] = [];
    const stop = watchAudio((r) => seen.push(r));
    expect(seen.at(-1)).toBe(true);
    ctx.state = "interrupted";
    await vi.advanceTimersByTimeAsync(AUDIO_CHECK_MS);
    expect(seen.at(-1)).toBe(false);
    unlockAudio();
    expect(ctx.resume).toHaveBeenCalled();
    f.show("visible");
    expect(seen.at(-1)).toBe(true);
    stop();
  });
});
