import type { Metadata } from "next";
import Link from "next/link";

import { LostMap, Skjerm } from "@/lib/client/ui/brand";
import { buttonClass } from "@/lib/client/ui/classes";
import { AreaThumb } from "@/lib/client/AreaThumb";
import type { SharePreview } from "@/lib/client/api";
import { planSummary } from "@/lib/client/planSummary";
import { no } from "@/lib/locale/no";
import { parseShareCode } from "@/lib/rules/library";
import { rpc } from "@/lib/server/rpc";

import ShareActions from "./ShareActions";

// Public share link (0010, PLAN §9.6): a safe preview (plan + optional area,
// nothing about the teacher) and «Lag kopi». Read server-side with the
// service role through chase.share_get — no public RLS policy.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Delt opplegg — Chase", robots: { index: false, follow: false } };

const s = no.share;
const h2 = "text-2xl font-extrabold";

export default async function SharePage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = parseShareCode(raw);
  const r = code ? await rpc("share_get", { p_code: code }).catch(() => null) : null;
  const share = r?.ok ? (r as unknown as SharePreview) : null;

  if (!share) {
    return (
      <main className="flex min-h-dvh flex-col">
        <LostMap />
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <h1 className="text-5xl leading-none font-extrabold">{s.title}</h1>
          <p className="mt-3 text-xl leading-snug text-txt-dim">{s.notFound}</p>
          <Link href="/" className={buttonClass("primary", "xl", "mt-auto")}>
            {no.common.home}
          </Link>
        </div>
      </main>
    );
  }

  const sum = planSummary(share.plan);
  const modes = no.wizard.playlist.modes;
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="bg-skog px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-5 text-white">
        <div className="mx-auto max-w-xl">
          <p className="font-display flex items-center gap-2.5 text-lg font-bold text-lys">
            <Skjerm size={24} />
            {s.lead}
          </p>
          <h1 className="mt-2 text-5xl leading-none font-extrabold break-words">{share.name}</h1>
          <p className="mt-2 text-lg leading-snug text-lys">
            {s.total(sum.minutes)}
            {share.plan.teams ? `, ${s.teams(share.plan.teams)}` : ""}
            {share.plan.event_every_s ? `, ${s.events(share.plan.event_every_s).toLowerCase()}` : ""}
          </p>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-7 px-5 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <section>
          <h2 className={h2}>{s.rounds}</h2>
          <ol className="mt-1 divide-y divide-line border-b border-line">
            {share.plan.rounds.map((r, i) => (
              <li key={i} className="font-display flex min-h-14 items-center gap-3.5 py-2 text-xl font-bold">
                <span className="grid size-9 flex-none place-items-center border-2 border-txt text-lg">{i + 1}</span>
                <span className="min-w-0 flex-1 leading-tight">
                  {r.mode === "tag" ? modes[r.variant ?? "convert"] : modes[r.mode]}
                  {r.practice ? `, ${no.wizard.playlist.practiceTag}` : ""}
                  {r.team ? `, ${no.wizard.playlist.team}` : ""}
                  {r.zone ? `, ${no.wizard.playlist.zone}` : ""}
                </span>
                <span className="text-txt-dim">{no.wizard.playlist.minutes(Math.round(r.duration_s / 60))}</span>
              </li>
            ))}
          </ol>
        </section>

        {share.plan.missions?.length ? (
          <section>
            <h2 className={h2}>{s.missions}</h2>
            <p className="mt-1 text-lg leading-snug">{share.plan.missions.join(", ")}</p>
          </section>
        ) : null}

        {share.plan.quiz?.length ? (
          <section>
            <h2 className={h2}>{no.quiz.editor}</h2>
            <p className="mt-1 text-lg leading-snug">
              {no.quiz.count(share.plan.quiz.length)}, {share.plan.quiz[0].q}
            </p>
          </section>
        ) : null}

        <section>
          <h2 className={h2}>{s.area}</h2>
          {share.area ? (
            <div className="mt-2 flex items-center gap-4">
              <AreaThumb area={share.area} size={96} />
              <p className="font-display text-xl font-bold">{no.map.area(share.area.area_m2)}</p>
            </div>
          ) : (
            <p className="mt-1 text-lg leading-snug">{s.noArea}</p>
          )}
        </section>

        <ShareActions code={share.code} />
      </div>
    </main>
  );
}
