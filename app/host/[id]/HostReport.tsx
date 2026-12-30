"use client";

// Øktrapport til læreren (fase 10.5): utskriftsvennlig A4-side i en dialog.
// Hentes når dialogen åpnes, holdes bare i komponentens minne (aldri
// localStorage), og forsvinner når dialogen lukkes. Ingen posisjoner, kart eller
// ruter, og tabellen er alfabetisk, ikke rangert (PLAN § 0).

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { HostAlarm } from "@/lib/client/api";
import { no } from "@/lib/locale/no";
import { sortAlphabetical, summarize, type ReportData } from "@/lib/rules/report";
import { buttonClass } from "@/lib/client/ui";

const r = no.report;
const nf = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });
const fmt = (n: number) => nf.format(n);

export function HostReport({
  load,
  alarms,
  onClose,
  onEnd,
}: {
  load: () => Promise<ReportData | null>;
  alarms: HostAlarm[];
  onClose: () => void;
  /** «Avslutt økt» next to the report (results view after the last round). */
  onEnd?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  // Regel 4: rapporten dekker skjermen, så aktive varsler vises øverst, og en ny SOS lukker den.
  const open = alarms.filter((a) => !a.resolved && !a.acked);
  const seenSos = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(alarms.filter((a) => a.kind === "sos" && !a.resolved && !a.acked).map((a) => a.id));
    if (seenSos.current && [...ids].some((id) => !seenSos.current!.has(id))) onClose();
    seenSos.current = ids;
  }, [alarms, onClose]);

  // Fokus inn i rapporten ved åpning, tilbake til utløseren ved lukking.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    rootRef.current?.focus();
    return () => prev?.focus?.();
  }, []);

  const [data, setData] = useState<ReportData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void load().then((d) => {
      if (!live) return;
      setData(d);
      setFailed(!d);
    });
    return () => {
      live = false;
    };
  }, [load, tick]);

  useEffect(() => {
    document.body.classList.add("printing-report");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("printing-report");
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const retry = useCallback(() => {
    setFailed(false);
    setTick((t) => t + 1);
  }, []);

  const players = data ? sortAlphabetical(data.players) : [];
  const sum = summarize(players);
  const rows: { label: string; s: { avg: number; median: number; total: number } }[] = [
    { label: r.activeMin, s: sum.activeMin },
    { label: r.distance, s: sum.distance },
    { label: r.posts, s: sum.posts },
    { label: r.catches, s: sum.catches },
    { label: r.quiz, s: sum.quiz },
  ];

  return createPortal(
    <div ref={rootRef} tabIndex={-1} className="report-portal fixed outline-none inset-0 z-[60] overflow-y-auto bg-ink-3 text-black print:bg-white sm:p-6" role="dialog" aria-modal="true" aria-label={r.title} data-testid="host-report">
      <div className="mx-auto min-h-dvh max-w-4xl bg-white p-5 sm:min-h-0 sm:rounded-2xl sm:p-10 print:p-0">
        {open.length > 0 && (
          <div className="no-print mb-4 flex items-center justify-between gap-3 rounded-xl bg-danger p-3 font-bold text-white" role="alert" data-testid="report-alarm">
            <span>{r.alarmBanner(open.length)}</span>
            <button className="min-h-11 rounded-lg bg-white px-4 text-danger" onClick={onClose}>
              {r.closeAndSee}
            </button>
          </div>
        )}
        <div className="no-print mb-6 flex flex-wrap gap-2">
          <button className={buttonClass("dark", "md")} disabled={!data} onClick={() => window.print()} data-testid="report-print">
            {r.print}
          </button>
          <button className={buttonClass("soft", "md")} onClick={onClose}>
            {r.close}
          </button>
          {onEnd && (
            <button className={buttonClass("danger", "md", "ml-auto")} onClick={onEnd} data-testid="report-end">
              {no.host.endSession}
            </button>
          )}
        </div>

        {failed ? (
          <div className="no-print">
            <p className="font-bold">{r.failed}</p>
            <button className={buttonClass("secondary", "md", "mt-3")} onClick={retry}>
              {r.retry}
            </button>
          </div>
        ) : !data ? (
          <p>{r.loading}</p>
        ) : (
          <article className="text-base leading-snug print:text-[13px]">
            <h1 className="text-5xl font-black leading-none print:text-3xl">{r.title}</h1>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="font-bold">{r.date}</dt>
              <dd>{new Date(data.started_at).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}</dd>
              <dt className="font-bold">{r.duration}</dt>
              <dd>{data.duration_s == null ? "–" : r.minutes(Math.round(data.duration_s / 60))}</dd>
              <dt className="font-bold">{r.students}</dt>
              <dd>{sum.count}</dd>
              <dt className="font-bold">{r.rounds}</dt>
              <dd>
                {data.rounds.length
                  ? data.rounds.map((x) => (
                      <div key={x.idx}>{r.roundLine(x.idx + 1, ((x.variant && no.host.round.variants[x.variant]) || r.modes[x.mode] || no.host.round.modes[x.mode] || r.modeFallback) + (x.practice ? r.practiceSuffix : ""), x.duration_s ? Math.round(x.duration_s / 60) : null)}</div>
                    ))
                  : r.noRounds}
              </dd>
            </dl>

            <h2 className="mt-5 mb-1 text-2xl font-extrabold print:text-lg">{r.summary}</h2>
            <div className="overflow-x-auto"><table className="w-full min-w-[34rem] border-collapse tabular-nums print:min-w-0">
              <thead>
                <tr className="border-b-2 border-txt text-left font-display">
                  <th className="py-1 pr-2" />
                  <th className="px-2 text-right">{r.average}</th>
                  <th className="px-2 text-right">{r.medianLabel}</th>
                  <th className="pl-2 text-right">{r.total}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.label} className="border-b border-line">
                    <td className="py-1 pr-2 font-bold">{x.label}</td>
                    <td className="px-2 text-right">{fmt(x.s.avg)}</td>
                    <td className="px-2 text-right">{fmt(x.s.median)}</td>
                    <td className="pl-2 text-right">{fmt(x.s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>

            <h2 className="mt-5 mb-1 text-2xl font-extrabold print:text-lg">{r.perNickname}</h2>
            {players.length ? (
              <div className="overflow-x-auto"><table className="w-full min-w-[34rem] border-collapse tabular-nums print:min-w-0" data-testid="report-table">
                <thead>
                  <tr className="border-b-2 border-txt text-left font-display">
                    <th className="py-1 pr-2">{r.nickname}</th>
                    <th className="px-1 text-right">{r.activeMin}</th>
                    <th className="px-1 text-right">{r.distance}</th>
                    <th className="px-1 text-right">{r.posts}</th>
                    <th className="px-1 text-right">{r.catches}</th>
                    <th className="px-1 text-right">{r.quiz}</th>
                    <th className="pl-1 text-right">{r.badges}</th>
                  </tr>
                </thead>
                <tbody>
                  {players.map((p, i) => (
                    <tr key={`${p.nickname}-${i}`} className="break-inside-avoid border-b border-line">
                      <td className="py-1 pr-2 font-bold">{p.nickname}{p.sat_out && <span className="ml-1 font-normal">({r.satOut})</span>}</td>
                      <td className="px-1 text-right">{fmt(p.active_s / 60)}</td>
                      <td className="px-1 text-right">{fmt(p.distance_m)}</td>
                      <td className="px-1 text-right">{p.posts}</td>
                      <td className="px-1 text-right">{p.catches}</td>
                      <td className="px-1 text-right">{p.quiz_right}</td>
                      <td className="pl-1 text-right">{p.badges}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : (
              <p>{r.noPlayers}</p>
            )}

            <p className="mt-6 border-t border-line pt-3 text-sm text-txt-dim print:text-xs">{r.privacy}</p>
            {players.some((p) => p.sat_out) && <p className="mt-1 text-xs">{r.satOutNote}</p>}
          </article>
        )}
      </div>
    </div>,
    document.body,
  );
}
