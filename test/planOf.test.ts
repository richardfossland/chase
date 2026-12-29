import { describe, expect, it } from "vitest";

import { ROUND_KINDS, kindOf, planOf } from "@/lib/client/visibleModes";
import { normPlan } from "@/lib/rules/game";

describe("planOf: «Flere spill» in the wizard", () => {
  it.each(ROUND_KINDS)("%s gives a plan the server accepts", (k) => {
    const p = planOf(k);
    expect(p.rounds.every((r) => kindOf(r) === k)).toBe(true);
    expect(normPlan(p)).not.toBeNull();
  });
});
