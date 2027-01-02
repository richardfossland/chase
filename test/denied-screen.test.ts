import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeniedScreen } from "@/app/play/[id]/Sos";
import { no } from "@/lib/locale/no";

const html = (sos: "sending" | "sent" | "failed" | "acked" | null, phone: string | null = "+4790000000", messages: { id: number; text: string }[] = []) =>
  renderToStaticMarkup(createElement(DeniedScreen, { onRetry() {}, onSos() {}, onSosOk() {}, onSosRetry() {}, sos, phone, messages, onMessagesOk() {} }));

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
  it("shows a message from the teacher without hiding SOS", () => {
    const h = html(null, null, [{ id: 1, text: "Kom til meg" }]);
    expect(h).toContain("Kom til meg");
    expect(h).toContain(no.play.message);
    expect(h).toContain('data-testid="teacher-ok"');
    expect(h).toContain('data-testid="sos"');
  });
  it("shows that the alarm is sent, then the teacher's receipt", () => {
    expect(html("sent")).toContain(no.play.sosSent);
    expect(html("acked")).toContain(no.play.sosAcked);
  });
  it("does not claim the teacher is told before the server has answered", () => {
    const h = html("sending");
    expect(h).toContain(no.play.sosSending);
    expect(h).not.toContain(no.play.sosSent);
    expect(h).toContain('href="tel:+4790000000"');
  });
  it("says it did not get through, with a call button and «Prøv igjen»", () => {
    const h = html("failed");
    expect(h).toContain(no.play.sosFailed);
    expect(h).not.toContain(no.play.sosSent);
    expect(h).toContain('href="tel:+4790000000"');
    expect(h).toContain('data-testid="sos-retry"');
    expect(html("failed", null)).toContain(no.play.sosFailedNoPhone);
  });
});
