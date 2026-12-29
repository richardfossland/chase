"use client";

// Small presentation pieces shared by the wizard steps.

import { useId, useRef } from "react";

import { cx } from "@/lib/client/ui";
import { IconAlert, IconChevronDown } from "@/lib/client/ui/icons";

export const field =
  "w-full min-h-12 rounded-[var(--radius-ctl)] border-2 border-txt bg-ink px-3.5 py-2.5 text-lg outline-none focus:ring-4 focus:ring-gold/40";

/** Selectable chip-button (minutes, counts, pickers). */
export function choice(on: boolean, extra?: string) {
  return cx(
    "ui-press font-display min-h-12 rounded-[var(--radius-ctl)] px-3 text-lg font-bold disabled:opacity-40",
    on ? "bg-skog text-white" : "bg-ink-3 text-txt hover:brightness-95",
    extra,
  );
}

/** Icon tile in the area step (Sirkel, Tegn selv, Sperr, Poster). */
export function tile(on: boolean) {
  return cx(
    "ui-press font-display relative flex min-h-[4.25rem] min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--radius-ctl)] px-1 text-base font-bold leading-tight",
    on ? "bg-skog text-white" : "bg-ink-3 text-txt hover:brightness-95",
  );
}

/** Large selectable card (Kahoot-style). */
export function card(on: boolean, extra?: string) {
  return cx(
    "ui-press flex min-h-20 w-full min-w-0 flex-col items-start rounded-2xl border-2 p-3.5 text-left",
    on ? "border-skog bg-skog text-white" : "border-txt bg-ink-2 hover:bg-ink-3",
    extra,
  );
}

export const iconBtn =
  "ui-press grid size-12 flex-none place-items-center rounded-[var(--radius-ctl)] text-txt hover:bg-ink-2 disabled:opacity-30";

export function Note({ tone, alert, children }: { tone: "warn" | "danger"; alert?: boolean; children: React.ReactNode }) {
  return (
    <p
      className={cx(
        "m-rise-in mt-4 flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-base leading-snug font-semibold",
        tone === "warn" ? "bg-warn text-on-accent" : "bg-danger text-white",
      )}
      role={alert ? "alert" : undefined}
    >
      <IconAlert size={18} className="mt-0.5 flex-none" />
      <span className="min-w-0 flex-1">{children}</span>
    </p>
  );
}

/** Back/next row that sticks to the bottom of a scrolling sheet. */
export function SheetFooter({ children, plain }: { children: React.ReactNode; plain?: boolean }) {
  return (
    <div
      className={cx(
        "flex items-center justify-between gap-3",
        plain ? "mt-3" : "sticky bottom-0 -mx-5 -mb-5 mt-5 bg-ink-2 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]",
      )}
    >
      {children}
    </div>
  );
}

/** Label + on/off switch row. */
export function Switch(props: { label: string; on: boolean; onChange: (on: boolean) => void; testId?: string; icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      className="ui-press flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-ctl)] px-1 text-left text-lg font-bold"
      onClick={() => props.onChange(!props.on)}
      data-testid={props.testId}
    >
      {props.icon && <span className="flex-none text-txt-dim">{props.icon}</span>}
      <span className="min-w-0 flex-1">{props.label}</span>
      <span
        className={cx(
          "relative h-7 w-12 flex-none rounded-full transition-colors duration-[var(--dur-2)]",
          props.on ? "bg-skog" : "bg-txt-dim/50",
        )}
        aria-hidden
      >
        <span
          className={cx(
            "absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform duration-[var(--dur-2)] ease-[var(--ease-out)]",
            props.on && "translate-x-5",
          )}
        />
      </span>
    </button>
  );
}

export function Disclosure(props: {
  title: string;
  badge?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  testId?: string;
  flat?: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const toggle = () => {
    // Opening near the bottom of the sheet would otherwise show nothing new.
    if (!props.open) setTimeout(() => box.current?.scrollIntoView({ block: "start" }), 420);
    props.onToggle();
  };
  return (
    <div
      ref={box}
      className={cx(
        "mt-4 scroll-mt-3 rounded-2xl transition-colors duration-[var(--dur-2)]",
        props.flat ? "" : "border-2 border-txt bg-ink-2",
      )}
    >
      <button
        type="button"
        className="ui-press flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 text-left hover:bg-ink-3"
        aria-expanded={props.open}
        aria-controls={id}
        onClick={toggle}
        data-testid={props.testId}
      >
        <span className="min-w-0 flex-1 text-xl font-extrabold">{props.title}</span>
        {props.badge}
        <IconChevronDown className="t-chevron flex-none text-txt-dim" />
      </button>
      <div id={id} className="t-collapse" data-open={props.open} inert={!props.open}>
        <div>
          <div className="px-4 pt-1 pb-4">{props.children}</div>
        </div>
      </div>
    </div>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <p className="font-display mt-6 text-lg font-bold">{children}</p>;
}
export function Help({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-base leading-snug text-txt-dim">{children}</p>;
}
