// enkel start (B): which round kinds the wizard shows by default. The rest sit behind
// «Flere moduser». Nothing is removed: saved and shared plans play as before.

import { TEMPLATES, type Plan, type PlanRound } from "@/lib/rules/game";

export const ROUND_KINDS = ["posts", "convert", "hide", "flag", "swap", "fox", "free", "king", "relay", "scoreo"] as const;
export type Kind = (typeof ROUND_KINDS)[number];

/** Shown by default: Postjakt, Smittejakt, Gjemsel, Flaggjakt. */
export const VISIBLE_KINDS: readonly Kind[] = ["posts", "convert", "hide", "flag"];

export function kindOf(r: Pick<PlanRound, "mode" | "variant">): Kind {
  return r.mode === "tag" ? (r.variant ?? "convert") : (r.mode as Kind);
}

/** True when any round uses a mode or variant that is hidden behind «Flere moduser». */
export function usesHiddenModes(plan: Pick<Plan, "rounds">): boolean {
  return plan.rounds.some((r) => !VISIBLE_KINDS.includes(kindOf(r)));
}

/** «Flere spill» in the wizard: a ready plan for one kind, built like the three session cards. */
export function planOf(kind: Kind): Plan {
  if (kind === "posts") return structuredClone(TEMPLATES.postjakt) as Plan;
  if (kind === "convert") return structuredClone(TEMPLATES.smittejakt) as Plan;
  if (kind === "hide") return structuredClone(TEMPLATES.gjemsel) as Plan;
  const base = { countdown_s: TEMPLATES.postjakt.countdown_s, breather_s: TEMPLATES.postjakt.breather_s, qr_posts: 0 };
  if (kind === "swap" || kind === "fox") {
    const r: PlanRound = { mode: "tag", duration_s: 300, variant: kind };
    return { ...base, rounds: [{ ...r }, { ...r }, { ...r }] };
  }
  if (kind === "free") return { ...base, rounds: [{ mode: "free", duration_s: 300 }, { mode: "free", duration_s: 300 }] };
  if (kind === "scoreo") return { ...base, rounds: [{ mode: "scoreo", duration_s: 900 }] };
  return { ...base, rounds: [{ mode: kind, duration_s: 480 }, { mode: kind, duration_s: 480 }], teams: 2 };
}
