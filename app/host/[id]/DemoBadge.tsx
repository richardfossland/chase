"use client";

import { useEffect, useState } from "react";

import { DEMO_END_MS, DEMO_MAX_MS, demoRunning, demoStartedAt, stopDemoBots } from "@/lib/client/demoBots";
import { no } from "@/lib/locale/no";

const d = no.demo;

/** «Demo»-merke i lærerpanelet (fase 10.6). Viser seg bare for økter startet som demo fra denne enheten. */
export default function DemoBadge({ sessionId }: { sessionId: string }) {
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [botsOn, setBotsOn] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage and the swarm are client-only
    setStarted(demoStartedAt(sessionId));
    setBotsOn(demoRunning(sessionId));
    const t = setInterval(() => {
      setNow(Date.now());
      setBotsOn(demoRunning(sessionId));
    }, 5000);
    return () => {
      clearInterval(t);
    };
  }, [sessionId]);

  if (started === null) return null;
  const botLeft = Math.max(0, Math.ceil((started + DEMO_MAX_MS - now) / 60000));
  const endLeft = Math.max(0, Math.ceil((started + DEMO_END_MS - now) / 60000));
  return (
    <div className="flex min-h-12 items-center gap-3 border-b border-line bg-ink-3 px-4 py-1" data-testid="demo-badge" title={botsOn ? d.running(botLeft, endLeft) : undefined}>
      <span className="font-display rounded-md bg-gold px-2 text-lg font-bold text-on-accent">{d.badge}</span>
      <span className="min-w-0 flex-1 truncate font-semibold">{botsOn ? d.left(botLeft) : d.stopped}</span>
      {botsOn && (
        <button
          className="ui-press font-display min-h-12 px-2 text-lg font-bold underline underline-offset-4"
          onClick={() => {
            stopDemoBots();
            setBotsOn(false);
          }}
        >
          {d.stop}
        </button>
      )}
    </div>
  );
}
