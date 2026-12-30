import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeniedScreen } from "@/app/play/[id]/Sos";
import { no } from "@/lib/locale/no";

const html = (sos: "sent" | "acked" | null, phone: string | null = "+4790000000") =>
  renderToStaticMarkup(createElement(DeniedScreen, { onRetry() {}, onSos() {}, onSosOk() {}, sos, phone }));

describe("location switched off during a session (rule 4)", () => {
  it("keeps SOS and the teacher's number next to the help", () => {
    const h = html(null);
    expect(h).toContain('data-testid="location-required"');
    expect(h).toContain('data-testid="sos"');
    expect(h).not.toContain('disabled=""');
    expect(h).toContain('href="tel:+4790000000"');
  });
  it("has SOS without a teacher number", () => {
    expect(html(null, null)).toContain('data-testid="sos"');
  });
  it("shows that the alarm is sent, then the teacher's receipt", () => {
    expect(html("sent")).toContain(no.play.sosSent);
    expect(html("acked")).toContain(no.play.sosAcked);
  });
});
