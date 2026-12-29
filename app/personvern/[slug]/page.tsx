import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { buttonClass } from "@/lib/client/ui/classes";
import { IconChevronLeft } from "@/lib/client/ui/icons";
import { LEGAL, legalDoc } from "@/lib/legal";
import { no } from "@/lib/locale/no";

import PrintButton from "../PrintButton";

const l = no.legal;

export function generateStaticParams() {
  return LEGAL.map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const d = legalDoc((await params).slug);
  return { title: d ? `${d.title} — Chase` : "Chase" };
}

/** A template (PLAN §8), printable as A4 / «lagre som PDF». */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const d = legalDoc((await params).slug);
  if (!d) notFound();
  return (
    <main className="min-h-dvh bg-ink-3 text-[#10251d] sm:px-4 sm:py-6 print:bg-white print:p-0">
      <article className="mx-auto max-w-3xl bg-white p-5 text-lg sm:rounded-2xl sm:p-10 print:p-0 print:text-base">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link href="/personvern" className={buttonClass("soft", "md")}>
            <IconChevronLeft size={20} />
            {l.back}
          </Link>
          <PrintButton label={l.print} />
        </div>
        <p className="mt-6 rounded-xl bg-warn px-4 py-3 font-semibold">{l.draft}</p>
        <h1 className="mt-5 text-4xl font-black">{d.title}</h1>
        <p className="mt-3 text-xl leading-snug">{d.lead}</p>
        {d.sections.map((s) => (
          <section key={s.h} className="mt-8 break-inside-avoid">
            <h2 className="text-2xl font-black">{s.h}</h2>
            {s.p?.map((x) => (
              <p key={x} className="mt-2 leading-relaxed">
                {x}
              </p>
            ))}
            {s.list && (
              <ul className="mt-2 list-disc space-y-1 pl-6 leading-relaxed">
                {s.list.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </article>
    </main>
  );
}
