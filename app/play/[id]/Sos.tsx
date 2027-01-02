"use client";

import { useRef, useState, type CSSProperties } from "react";

import { LocationHelp } from "@/lib/client/LocationHelp";
import { cx } from "@/lib/client/ui";
import { IconAlert, IconCheck, IconPhone } from "@/lib/client/ui/icons";
import { no } from "@/lib/locale/no";
import type { SosScreen } from "@/lib/client/sosSend";
import type { TeacherMessage } from "@/lib/client/teacherMessages";

import { TeacherCard } from "./TeacherCard";

const t = no.play;
const SOS_HOLD_MS = 1500;
/** Holding must not scroll, zoom, select text or open the iOS callout: any of them cancels the hold. */
const HOLD_STYLE: CSSProperties = { touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" };

export function SosButton({ onFire, disabled }: { onFire: () => void; disabled: boolean }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={t.sosHold}
      className="relative h-16 w-24 flex-none overflow-hidden rounded-xl bg-danger text-white select-none disabled:opacity-60"
      style={HOLD_STYLE}
      onPointerDown={(e) => {
        e.preventDefault();
        setHolding(true);
        timer.current = setTimeout(() => {
          setHolding(false);
          onFire();
        }, SOS_HOLD_MS);
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="sos"
    >
      <span
        className="absolute inset-y-0 left-0 bg-white/35"
        style={{ width: holding ? "100%" : "0%", transition: holding ? `width ${SOS_HOLD_MS}ms linear` : "none" }}
        aria-hidden
      />
      <span className="relative flex flex-col items-center justify-center">
        <span className="font-display text-[1.75rem] font-black leading-none">SOS</span>
        <span className="mt-0.5 text-sm font-semibold leading-none">{holding ? t.sosHolding : t.sosShort}</span>
      </span>
    </button>
  );
}

/**
 * Full screen after SOS: «Sender …» until the server has the alarm, then «Læreren er
 * varslet», or «Fikk ikke sendt» with the teacher's number; last the teacher's receipt.
 */
export function SosOverlay({ screen, fatal = false, phone, onOk, onRetry, onStartGps }: {
  screen: Exclude<SosScreen, null>;
  /** The server refuses this phone: no automatic attempts any more. */
  fatal?: boolean;
  phone?: string | null;
  onOk: () => void;
  onRetry: () => void;
  /** Before «Jeg er klar»: the red screen must not keep the GPS from being started. */
  onStartGps?: () => void;
}) {
  const acked = screen === "acked";
  const failed = screen === "failed";
  const title = screen === "acked" ? t.sosAcked
    : screen === "sent" ? t.sosSent
    : screen === "sending" ? t.sosSending
    : phone ? t.sosFailed : t.sosFailedNoPhone;
  return (
    <div
      className={cx("absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 p-6 text-center text-white", acked ? "bg-ok" : "bg-danger")}
      role="alertdialog"
      data-testid="sos-overlay"
      data-sos={screen}
    >
      {acked ? <IconCheck size={88} strokeWidth={3} /> : <IconAlert size={88} strokeWidth={2.5} />}
      <p className={cx("font-black leading-none", failed ? "text-4xl" : "text-6xl")}>{title}</p>
      {!acked && <p className="text-xl font-bold">{failed && !phone ? t.sosShout : t.sosWaiting}</p>}
      {failed && !fatal && <p className="text-lg font-semibold">{t.sosStillTrying}</p>}
      {phone && (
        <a href={`tel:${phone}`} className="font-display mt-6 flex min-h-[4.75rem] w-full max-w-sm items-center justify-center gap-3 rounded-xl bg-white px-8 text-3xl font-black text-on-accent">
          <IconPhone size={28} />
          {t.callTeacher}
        </a>
      )}
      {failed && (
        <button type="button" className="min-h-16 w-full max-w-sm rounded-xl border-2 border-white px-8 text-2xl font-black" onClick={onRetry} data-testid="sos-retry">
          {t.sosRetry}
        </button>
      )}
      {onStartGps && !acked && (
        <button type="button" className="min-h-14 w-full max-w-sm rounded-xl border-2 border-white px-8 text-xl font-black" onClick={onStartGps} data-testid="sos-start-gps">
          {t.sosStartGps}
        </button>
      )}
      {acked && (
        <button className="mt-2 min-h-14 rounded-xl border-2 border-white px-10 py-3 text-xl font-black" onClick={onOk}>
          {t.sosOk}
        </button>
      )}
    </div>
  );
}

/** Location switched off after joining (ADR-044): help to turn it on, with SOS and the teacher's number always in view, and the teacher's messages on top. */
export function DeniedScreen({ onRetry, onSos, sos, sosFatal, onSosRetry, phone, messages, onMessagesOk, onSosOk }: {
  onRetry: () => void;
  onSos: () => void;
  sos: SosScreen;
  sosFatal?: boolean;
  onSosRetry: () => void;
  phone?: string | null;
  /** A message from the teacher (never game news: the pupil is not playing). */
  messages: TeacherMessage[];
  onMessagesOk: () => void;
  onSosOk: () => void;
}) {
  return (
    <div className="theme-dark relative flex h-dvh flex-col overflow-hidden bg-ink text-txt">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <LocationHelp embedded onRetry={onRetry} />
      </div>
      <div className="flex-none px-3.5 empty:hidden">
        <TeacherCard messages={messages} onOk={onMessagesOk} />
      </div>
      <footer className="flex flex-none items-center justify-between gap-3 border-t border-line bg-ink px-3.5 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
        <SosButton onFire={onSos} disabled={sos !== null && sos !== "acked"} />
        {phone && (
          <a href={`tel:${phone}`} aria-label={t.callTeacherLabel} className="ui-press font-display flex h-16 flex-1 items-center justify-center gap-2.5 rounded-xl bg-ink-2 text-xl font-bold">
            <IconPhone size={26} />
            {t.callTeacher}
          </a>
        )}
      </footer>
      {sos && <SosOverlay screen={sos} fatal={sosFatal} phone={phone} onOk={onSosOk} onRetry={onSosRetry} />}
    </div>
  );
}

/**
 * SOS and «Ring lærer» at the bottom of «Jeg er klar» when the session is already
 * running (the page was reloaded mid-round): rule 4, before anything else is tapped.
 */
export function ReadySafety({ onSos, sos, sosFatal, onSosRetry, onSosOk, onStartGps, phone, messages, onMessagesOk }: {
  onSos: () => void;
  sos: SosScreen;
  sosFatal?: boolean;
  onSosRetry: () => void;
  onSosOk: () => void;
  /** The same as «Jeg er klar»: the SOS goes on, and the teacher gets the position. */
  onStartGps: () => void;
  phone?: string | null;
  messages: TeacherMessage[];
  onMessagesOk: () => void;
}) {
  return (
    <>
      <div className="sticky bottom-0 mt-4 flex flex-col gap-2.5 bg-ink py-2" data-testid="ready-safety">
        <TeacherCard messages={messages} onOk={onMessagesOk} />
        <div className="flex items-center justify-between gap-3">
          <SosButton onFire={onSos} disabled={sos !== null && sos !== "acked"} />
          {phone && (
            <a href={`tel:${phone}`} aria-label={t.callTeacherLabel} className="ui-press font-display flex h-16 flex-1 items-center justify-center gap-2.5 rounded-xl bg-ink-2 text-xl font-bold">
              <IconPhone size={26} />
              {t.callTeacher}
            </a>
          )}
        </div>
      </div>
      {sos && (
        <div className="fixed inset-0 z-30">
          <SosOverlay screen={sos} fatal={sosFatal} phone={phone} onOk={onSosOk} onRetry={onSosRetry} onStartGps={onStartGps} />
        </div>
      )}
    </>
  );
}
