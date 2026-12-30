import { channels, events } from "@/lib/realtime";
import { broadcast } from "@/lib/server/broadcast";
import { defer } from "@/lib/server/defer";
import { fail, isUuid } from "@/lib/server/http";
import { stripView } from "@/lib/live/protocol";
import { liveNotify } from "@/lib/server/live";
import { guarded, respond, rpc } from "@/lib/server/rpc";
import { limited, parseBody } from "@/lib/server/route";
import { playerAuth } from "@/lib/server/schemas";
import { sha256Hex } from "@/lib/server/tokens";

// 0026: the pupil's screen for a phone without a fresh GPS fix (ADR-043). Not a sign of
// life: it carries no position and never clears or delays an alarm (rule 4).
export const POST = guarded(async (req, ctx) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) return fail(404, "not_found");
  const body = await parseBody(req, playerAuth);
  if (body instanceof Response) return body;
  const rl = limited(`view:${body.playerId}`, 40);
  if (rl) return rl;
  const r = await rpc("player_view", { p_player: body.playerId, p_token_hash: await sha256Hex(body.token), p_session: id });
  // This call may be the one that moved the phase on: tell the others, as the tick route does.
  if (r.ok && r.hint_all) {
    defer(() => broadcast(channels.all(id), events.state), "view-advance");
    defer(() => liveNotify(id, "state"), "view-advance-live");
  }
  return respond(r, stripView);
});
