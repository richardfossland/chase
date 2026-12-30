import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const liveNotify = vi.fn();
const broadcast = vi.fn();
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({}) }));
vi.mock("@/lib/server/defer", () => ({ defer: (fn: () => unknown) => void fn() }));
vi.mock("@/lib/server/broadcast", () => ({ broadcast: (...a: unknown[]) => broadcast(...a) }));
vi.mock("@/lib/server/live", () => ({ liveNotify: (...a: unknown[]) => liveNotify(...a) }));
vi.mock("@/lib/server/rpc", async (orig) => ({ ...(await orig<typeof import("@/lib/server/rpc")>()), rpc: (...a: unknown[]) => rpc(...a) }));

import { POST } from "@/app/api/s/[id]/view/route";
import { sha256Hex } from "@/lib/server/tokens";

const ID = "11111111-2222-4333-8444-555555555555";
const PLAYER = "11111111-2222-4333-8444-666666666666";
const TOKEN = "A".repeat(43);
const call = (id: string, body: unknown) =>
  POST(new Request(`https://x/api/s/${id}/view`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

describe("POST /api/s/[id]/view", () => {
  beforeEach(() => vi.clearAllMocks());

  it("hashes the token, calls player_view and strips the internal flags", async () => {
    rpc.mockResolvedValue({ ok: true, session_id: ID, hint_all: false, status: "breather" });
    const res = await call(ID, { playerId: PLAYER, token: TOKEN });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "breather" });
    expect(rpc).toHaveBeenCalledWith("player_view", { p_player: PLAYER, p_token_hash: await sha256Hex(TOKEN), p_session: ID });
    expect(liveNotify).not.toHaveBeenCalled();
  });
  it("tells everybody when this call moved the phase on", async () => {
    rpc.mockResolvedValue({ ok: true, hint_all: true, status: "breather" });
    await call(ID, { playerId: PLAYER, token: TOKEN });
    expect(liveNotify).toHaveBeenCalledWith(ID, "state");
    expect(broadcast).toHaveBeenCalledTimes(1);
  });
  it("maps ended/kicked/auth like the tick, and rejects bad input", async () => {
    for (const [error, status] of [["ended", 410], ["kicked", 403], ["auth", 401]] as const) {
      rpc.mockResolvedValue({ ok: false, error });
      expect((await call(ID, { playerId: PLAYER, token: TOKEN })).status).toBe(status);
    }
    rpc.mockClear();
    expect((await call("nope", { playerId: PLAYER, token: TOKEN })).status).toBe(404);
    expect((await call(ID, { playerId: PLAYER, token: "short" })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
