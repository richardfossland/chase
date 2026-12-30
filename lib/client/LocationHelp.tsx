"use client";

import type { CSSProperties } from "react";

import { no } from "@/lib/locale/no";
import { Button, cx } from "@/lib/client/ui";
import { IconLocate } from "@/lib/client/ui/icons";

const t = no.play.denied;

/** ADR-044: no location, no game. Shown when joining (with `onBack`) and in the game if it is switched off later. */
export function LocationHelp({ onRetry, onBack, busy, again, unsupported, embedded }: {
  onRetry: () => void;
  onBack?: () => void;
  busy?: boolean;
  /** The pupil has tried again and it is still off. */
  again?: boolean;
  /** The browser has no location at all: the steps would not help. */
  unsupported?: boolean;
  /** Inside a scroller that is not the whole screen. */
  embedded?: boolean;
}) {
  const steps = (title: string, list: readonly string[], i: number) => (
    <div className="rounded-[var(--radius-card)] bg-ink-2 p-5 shadow-[var(--shadow-card)]" style={{ "--i": i } as CSSProperties}>
      <h2 className="text-2xl font-black">{title}</h2>
      <ol className="mt-3 space-y-2.5">
        {list.map((st, n) => (
          <li key={st} className="flex items-center gap-3 text-lg font-medium leading-snug">
            <span className="font-display grid size-9 flex-none place-items-center border-2 border-on-accent bg-white text-lg font-bold text-on-accent">{n + 1}</span>
            <span>{st}</span>
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <main
      data-testid="location-required"
      className={cx(embedded ? "min-h-full" : "min-h-dvh", "theme-dark mx-auto flex max-w-md flex-col px-6 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]")}
    >
      <div className="m-stagger flex flex-1 flex-col justify-center gap-4">
        <div style={{ "--i": 0 } as CSSProperties}>
          <div className="flex items-center gap-3">
            <IconLocate size={40} className="flex-none text-gold-text" />
            <h1 className="text-4xl font-black tracking-tight">{t.title}</h1>
          </div>
          <p className="mt-3 text-lg leading-snug text-txt-dim">{unsupported ? t.unsupported : t.body}</p>
        </div>
        {!unsupported && steps("iPhone", t.ios, 1)}
        {!unsupported && steps("Android", t.android, 2)}
      </div>
      {again && !busy && (
        <p className="m-rise-in mt-5 rounded-[var(--radius-ctl)] bg-danger/15 px-4 py-3 font-bold text-danger-text" role="alert">
          {t.still}
        </p>
      )}
      <Button size="xl" className="m-rise-in mt-5 w-full py-5" onClick={onRetry} disabled={busy}>
        {busy ? t.asking : t.retry}
      </Button>
      {onBack && (
        <Button variant="ghost" className="mt-2 w-full underline underline-offset-4" onClick={onBack}>
          {t.back}
        </Button>
      )}
    </main>
  );
}
