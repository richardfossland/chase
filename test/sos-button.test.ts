import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SosButton } from "@/app/play/[id]/Sos";

describe("the hold button", () => {
  it("cannot be turned into a scroll, a selection or a callout", () => {
    const h = renderToStaticMarkup(createElement(SosButton, { onFire() {}, disabled: false }));
    expect(h).toContain("touch-action:none");
    expect(h).toContain("user-select:none");
    expect(h).toContain("-webkit-touch-callout:none");
  });
});
