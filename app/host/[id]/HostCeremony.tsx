"use client";

// Teacher's prize-giving («Premieutdeling», 0006): big podium for showing the
// class, a drumroll on «Neste pall», then «ditt beste» on every phone and the
// anonymous «vil spille igjen» count. Sits under the alarm strip (rule 4).

import { useState } from "react";

import type { CeremonyView } from "@/lib/client/api";
import { PodiumCard } from "@/lib/client/Ceremony";
import { cue } from "@/lib/client/feedback";
import { no } from "@/lib/locale/no";

import { buttonClass, cx } from "@/lib/client/ui";
import { IconArrowRight, IconChevronLeft, IconStop } from "@/lib/client/ui/icons";

import type { HostSession } from "./useHostSession";

const c = no.host.prize;
const DRUM_MS = 1700;

export function HostCeremony({ view, act, onEnd, onReport }: { view: CeremonyView; act: HostSession["act"]; onEnd: () => void; onReport: () => void }) {
  const [drumming, setDrumming] = useState(false);
  const last = view.revealed[view.revealed.length - 1];
  const cards = view.step > view.total;
  const lastPodium = view.step === view.total;

  function next() {
    if (drumming) return;
    if (view.step >= view.total) {
      void act("ceremony_next"); // «ditt beste» on every phone
      return;
    }
    setDrumming(true);
    cue("drum");
    setTimeout(() => {
      void act("ceremony_next").finally(() => setDrumming(false));
    }, DRUM_MS);
  }

  return (
    <div className="absolute inset-0 z-[5] flex flex-col bg-ink text-txt lg:mx-auto" data-testid="host-ceremony">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 overflow-y-auto px-5 py-6 text-center">
        {drumming ? (
          <p className="animate-pulse text-6xl font-black">{c.intro}</p>
        ) : cards ? (
          <div className="m-rise-in w-full max-w-xl space-y-4">
            <p className="text-4xl font-black leading-tight">{c.cardsShown}</p>
            {view.again && <p className="text-2xl font-black text-gold-text" data-testid="again-count">{c.againCount(view.again.yes, view.again.no)}</p>}
            <div className="rounded-[var(--radius-card)] bg-ink-2 p-5">
              <p className="font-display text-2xl font-bold">{c.teacherAgain}</p>
              <div className="mt-4 flex gap-2">
                {[true, false].map((yes) => (
                  <button
                    key={String(yes)}
                    className={cx(
                      "ui-press font-display min-h-14 flex-1 rounded-xl text-xl font-bold",
                      view.again?.teacher === yes ? "bg-gold text-on-accent shadow-[var(--shadow-card)]" : "bg-ink-3 hover:brightness-95",
                    )}
                    onClick={() => void act("vote_again", { yes })}
                  >
                    {yes ? c.yes : c.no}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : view.step === 0 || !last ? (
          <div className="m-rise-in">
            <p className="text-6xl font-black leading-none">{c.intro}</p>
            <p className="mt-3 text-xl font-bold text-txt-dim">{view.total ? c.introBody : c.none}</p>
          </div>
        ) : (
          <div key={view.step} className="m-scale-in w-full max-w-xl">
            <p className="mb-3 text-lg font-semibold text-txt-dim">{c.of(view.step, view.total)}</p>
            <PodiumCard podium={last} big />
          </div>
        )}
      </div>

      <button className="ui-press mx-auto mb-1 min-h-12 rounded-xl px-4 text-lg font-semibold text-txt-dim underline underline-offset-4" onClick={onReport} data-testid="ceremony-report">
        {no.report.button}
      </button>

      <nav className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] grid grid-cols-[auto_1fr] gap-2 lg:mx-auto lg:w-full lg:max-w-2xl">
        <button
          className="ui-press font-display flex min-h-[4.25rem] items-center justify-center gap-1.5 rounded-xl bg-ink-2 px-4 text-xl font-bold disabled:opacity-30"
          disabled={view.step === 0 || drumming}
          onClick={() => void act("ceremony_back")}
        >
          <IconChevronLeft size={20} />
          {c.back}
        </button>
        {cards ? (
          <button className={buttonClass("primary", "xl")} onClick={onEnd} data-testid="ceremony-end">
            <IconStop size={18} />
            {c.end}
          </button>
        ) : (
          <button
            className={buttonClass("primary", "xl")}
            disabled={drumming}
            onClick={next}
            data-testid="ceremony-next"
          >
            {lastPodium || view.total === 0 ? c.toCards : c.drum}
            <IconArrowRight size={20} />
          </button>
        )}
      </nav>
    </div>
  );
}
