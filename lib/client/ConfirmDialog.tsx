"use client";

import { useEffect } from "react";
import { no } from "@/lib/locale/no";

/** Themed yes/no dialog — a touch-friendly, on-brand replacement for the
 * browser's window.confirm (which renders as a tiny OS popup, easy to miss on a
 * phone in the sun). Enter = confirm, Esc / backdrop = cancel. The confirm
 * button is autofocused. */
export function ConfirmDialog({
  message,
  confirmLabel = no.common.confirm,
  cancelLabel = no.common.cancel,
  danger = false,
  extraLabel,
  onExtra,
  onConfirm,
  onCancel,
}: {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Valgfri tredje knapp (f.eks. «Rapport» før en avslutning). */
  extraLabel?: string;
  onExtra?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onConfirm, onCancel]);

  return (
    <div
      className="m-fade-in fixed inset-0 z-50 grid place-items-center bg-[#10251d]/60 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div className="m-scale-in w-full max-w-sm rounded-[var(--radius-card)] bg-ink-2 p-6" onClick={(e) => e.stopPropagation()}>
        <p className="font-display text-3xl font-extrabold leading-tight">{message}</p>
        <div className="mt-6 grid gap-2.5">
          <button
            className={`ui-press font-display min-h-16 rounded-[var(--radius-ctl)] px-5 text-2xl font-bold ${danger ? "bg-danger text-white" : "bg-gold text-on-accent"}`}
            autoFocus
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button className="ui-press font-display min-h-14 rounded-[var(--radius-ctl)] border-2 border-line px-5 text-xl font-bold text-txt hover:bg-ink-3" onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
        {extraLabel && onExtra && (
          <button className="ui-press mt-3 min-h-12 w-full rounded-[var(--radius-ctl)] px-5 text-lg font-semibold text-txt-dim underline underline-offset-4 hover:bg-ink-3" onClick={onExtra} data-testid="confirm-extra">
            {extraLabel}
          </button>
        )}
      </div>
    </div>
  );
}
