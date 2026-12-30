"use client";

import { useRef, useState } from "react";

import { LocationHelp } from "@/lib/client/LocationHelp";
import { Toast, cx } from "@/lib/client/ui";
import { IconAlert, IconCheck, IconPhone } from "@/lib/client/ui/icons";
import { no } from "@/lib/locale/no";

const t = no.play;
const SOS_HOLD_MS = 1500;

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

/** Full screen: «Læreren er varslet», then the teacher's receipt. */
export function SosOverlay({ acked, phone, onOk }: { acked: boolean; phone?: string | null; onOk: () => void }) {
  return (
    <div
      className={cx("absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 p-6 text-center text-white", acked ? "bg-ok" : "bg-danger")}
      role="alertdialog"
      data-testid="sos-overlay"
    >
      {acked ? <IconCheck size={88} strokeWidth={3} /> : <IconAlert size={88} strokeWidth={2.5} />}
      <p className="text-6xl font-black leading-none">{acked ? t.sosAcked : t.sosSent}</p>
      {!acked && <p className="text-xl font-bold">{t.sosWaiting}</p>}
      {phone && (
        <a href={`tel:${phone}`} className="font-display mt-6 flex min-h-[4.75rem] w-full max-w-sm items-center justify-center gap-3 rounded-xl bg-white px-8 text-3xl font-black text-on-accent">
          <IconPhone size={28} />
          {t.callTeacher}
        </a>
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
export function DeniedScreen({ onRetry, onSos, sos, phone, message, onSosOk }: {
  onRetry: () => void;
  onSos: () => void;
  sos: "sent" | "acked" | null;
  phone?: string | null;
  /** A message from the teacher (never game news: the pupil is not playing). */
  message: { id: number; label: string; text: string } | null;
  onSosOk: () => void;
}) {
  return (
    <div className="theme-dark relative flex h-dvh flex-col overflow-hidden bg-ink text-txt">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <LocationHelp embedded onRetry={onRetry} />
      </div>
      <footer className="flex flex-none items-center justify-between gap-3 border-t border-line bg-ink px-3.5 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
        <SosButton onFire={onSos} disabled={sos === "sent"} />
        {phone && (
          <a href={`tel:${phone}`} aria-label={t.callTeacherLabel} className="ui-press font-display flex h-16 flex-1 items-center justify-center gap-2.5 rounded-xl bg-ink-2 text-xl font-bold">
            <IconPhone size={26} />
            {t.callTeacher}
          </a>
        )}
      </footer>
      <Toast toast={message} />
      {sos && <SosOverlay acked={sos === "acked"} phone={phone} onOk={onSosOk} />}
    </div>
  );
}
