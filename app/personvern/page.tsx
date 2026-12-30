import type { Metadata } from "next";
import Link from "next/link";

import { buttonClass } from "@/lib/client/ui/classes";
import { IconChevronLeft, IconMapPin, IconTrash, IconUsers } from "@/lib/client/ui/icons";
import { LEGAL } from "@/lib/legal";
import { no } from "@/lib/locale/no";

export const metadata: Metadata = { title: "Personvern — Chase" };
const l = no.legal;
const ICONS = [IconUsers, IconMapPin, IconTrash];

export default function Page() {
  return (
    <main>
      <header className="bg-skog px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-12 text-white sm:px-8">
        <div className="mx-auto max-w-4xl">
          <Link href="/" className="font-display -ml-2 inline-flex min-h-12 items-center gap-1 text-lg font-bold underline underline-offset-4">
            <IconChevronLeft size={22} />
            {l.back}
          </Link>
          <h1 className="mt-6 text-5xl font-extrabold sm:text-6xl">{l.title}</h1>
          <p className="mt-3 max-w-xl text-lg leading-snug text-lys">{l.lead}</p>
        </div>
      </header>
      <div className="mx-auto max-w-4xl px-5 pt-10 pb-20 sm:px-8">
        <ul className="grid gap-7 sm:grid-cols-3">
          {l.facts.map((f, i) => {
            const Icon = ICONS[i];
            return (
              <li key={f.title} className="border-t-[3px] border-txt pt-4">
                <Icon size={30} className="text-gold-text" />
                <h2 className="mt-2 text-2xl leading-tight font-extrabold">{f.title}</h2>
                <p className="mt-1 text-lg leading-snug text-txt-dim">{f.body}</p>
              </li>
            );
          })}
        </ul>
        <h2 className="mt-12 text-3xl font-extrabold">{l.templates}</h2>
        <ul className="mt-4 grid gap-3.5">
          {LEGAL.map((d) => (
            <li key={d.slug} className="flex flex-wrap items-center gap-4 rounded-2xl bg-ink-3 p-5">
              <span className="min-w-56 flex-1">
                <span className="font-display block text-2xl leading-tight font-extrabold">{d.slug === "dpia" ? l.dpia : l.dpa}</span>
                <span className="mt-1 block leading-snug text-txt-dim">{d.lead}</span>
              </span>
              <Link href={`/personvern/${d.slug}`} className={buttonClass("dark", "lg", "max-sm:w-full")}>
                {l.open}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
