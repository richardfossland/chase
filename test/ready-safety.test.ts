import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReadySafety } from "@/app/play/[id]/Sos";
import { no } from "@/lib/locale/no";

const html = (sos: "sending" | "sent" | "failed" | "acked" | null, phone: string | null = "+4790000000") =>
  renderToStaticMarkup(createElement(ReadySafety, { onSos() {}, sos, onSosRetry() {}, onSosOk() {}, onStartGps() {}, phone, messages: [], onMessagesOk() {} }));

describe("«Jeg er klar» after a reload mid-session (rule 4)", () => {
  it("has SOS and the teacher's number", () => {
    const h = html(null);
    expect(h).toContain('data-testid="sos"');
    expect(h).toContain('href="tel:+4790000000"');
    expect(h).not.toContain('disabled=""');
  });
  it("has SOS without a teacher number", () => {
    expect(html(null, null)).toContain('data-testid="sos"');
  });
  it("shows the SOS screen", () => {
    expect(html("sending")).toContain(no.play.sosSending);
    expect(html("sent")).toContain(no.play.sosSent);
    expect(html("failed")).toContain('data-testid="sos-retry"');
  });
  it("can start the GPS from the SOS screen, which covers «Jeg er klar»", () => {
    for (const s of ["sending", "sent", "failed"] as const) expect(html(s)).toContain('data-testid="sos-start-gps"');
    expect(html("acked")).not.toContain('data-testid="sos-start-gps"');
  });
});
