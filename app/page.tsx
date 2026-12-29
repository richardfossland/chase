import Link from "next/link";

import { Brand, MapThumb, Skjerm, type MapScene } from "@/lib/client/ui/brand";
import { buttonClass } from "@/lib/client/ui/classes";
import { IconPlay } from "@/lib/client/ui/icons";
import { no } from "@/lib/locale/no";

import { PinForm } from "./PinForm";

const l = no.landing;
const modes = no.wizard.playlist.modes;
const hints = no.wizard.playlist.modeHint;
const GAMES: [string, MapScene][] = [
  ["posts", "posts"],
  ["convert", "tag"],
  ["hide", "hide"],
  ["flag", "flag"],
];
const MORE = ["swap", "fox", "king", "relay", "scoreo", "free"];
const link = "font-display inline-flex min-h-12 items-center px-3 text-lg font-bold";

export default function Home() {
  return (
    <main>
      <section className="relative overflow-hidden bg-white">
        <HeroMap />
        <div className="relative mx-auto max-w-6xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6 sm:px-8 lg:pb-16">
          <header className="flex items-center justify-between">
            <span className="rounded-xl bg-white/90 px-3 py-1.5">
              <Brand name={no.brand} />
            </span>
            <nav className="rounded-xl bg-white/90 px-1" aria-label={l.links}>
              <Link href="/bibliotek" className={link} data-testid="landing-library">
                {l.library}
              </Link>
              <Link href="/personvern" className={`${link} max-sm:hidden`}>
                {no.legal.title}
              </Link>
            </nav>
          </header>

          <div className="mt-44 max-w-[30rem] rounded-3xl bg-skog p-5 text-white sm:p-10 lg:mt-14">
            <h1 className="text-[2.6rem] leading-[1.02] font-extrabold sm:text-6xl">{l.title}</h1>
            <p className="mt-3 text-lg leading-snug text-lys sm:text-xl">{l.lead}</p>
            <Link href="/ny" className={buttonClass("primary", "xl", "mt-5 w-full")} data-testid="landing-start">
              <IconPlay size={24} />
              {l.startSession}
            </Link>
            <PinForm />
          </div>
        </div>
      </section>

      <section className="bg-skog px-5 py-14 text-white sm:px-8 lg:py-20">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-4xl font-extrabold sm:text-5xl">{l.stepsTitle}</h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-3 sm:gap-10">
            {l.steps.map((st, i) => (
              <li key={st.title} className="flex gap-5 sm:block">
                <Mark i={i} />
                <span>
                  <h3 className="text-2xl leading-tight font-extrabold sm:mt-5">{st.title}</h3>
                  <p className="mt-1.5 text-lg leading-snug text-lys">{st.body}</p>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="px-5 py-14 sm:px-8 lg:py-20">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-4xl font-extrabold sm:text-5xl">{l.gamesTitle}</h2>
          <ul className="mt-7 grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4 lg:gap-x-7">
            {GAMES.map(([k, scene]) => (
              <li key={k}>
                <MapThumb scene={scene} className="aspect-[8/5] w-full rounded-2xl border-2 border-txt" />
                <h3 className="mt-3 text-2xl font-extrabold sm:text-3xl">{modes[k]}</h3>
                <p className="mt-0.5 text-lg leading-snug text-txt-dim">{hints[k]}</p>
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap items-center gap-2.5">
            <span className="font-display mr-1 text-lg font-bold">{l.moreGames}</span>
            {MORE.map((k) => (
              <span key={k} className="font-display rounded-lg bg-ink-3 px-3.5 py-2 text-lg font-bold">
                {modes[k]}
              </span>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-ink-3 px-5 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1">
          <span className="mr-auto flex items-center gap-2.5">
            <Skjerm size={20} />
            {l.footer}
          </span>
          <Link href="/kart" className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4">
            {l.tryMap}
          </Link>
          <Link href="/personvern" className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4">
            {no.legal.title}
          </Link>
        </div>
      </footer>
    </main>
  );
}

/** Course symbols for the three steps: start, control, finish. */
function Mark({ i }: { i: number }) {
  return (
    <svg viewBox="0 0 72 72" className="size-14 flex-none sm:size-[4.5rem]" fill="none" stroke="#ff7a1a" strokeWidth="6" aria-hidden>
      {i === 0 && <path d="M36 7l31 55H5z" strokeLinejoin="round" />}
      {i > 0 && <circle cx="36" cy="36" r="31" />}
      {i === 1 && (
        <>
          <path d="M25 25h22v22H25z" fill="#fff" stroke="none" />
          <path d="M47 25v22H25z" fill="#ff7a1a" stroke="none" />
        </>
      )}
      {i === 2 && <circle cx="36" cy="36" r="19" strokeWidth="5" />}
    </svg>
  );
}

/** Decorative: the illustrated map with an area, three posts, a blocked zone and the møteplass. */
function HeroMap() {
  const post = (x: number, y: number, v: string) => (
    <g key={x}>
      <circle cx={x} cy={y} r="25" fill="#fff" stroke="#ff7a1a" strokeWidth="5" />
      <path d={`M${x - 11} ${y - 11}h22v22h-22z`} fill="#fff" />
      <path d={`M${x + 11} ${y - 11}v22h-22z`} fill="#ff7a1a" />
      <path d={`M${x - 11} ${y - 11}h22v22h-22z`} fill="none" stroke="#10251d" strokeWidth="2" />
      <rect x={x - 25} y={y + 27} width="50" height="24" rx="6" fill="#fff" />
      <text x={x} y={y + 45} textAnchor="middle" fontSize="17" fontWeight="700" fill="#10251d" className="font-display">
        {v}
      </text>
    </g>
  );
  const area = "M-20 190L390 45L820 145L960 560L900 800L300 860L-40 700Z";
  return (
    <svg viewBox="0 0 1200 760" preserveAspectRatio="xMaxYMin slice" className="absolute inset-0 h-full w-full max-lg:h-[26rem]" aria-hidden>
      <image href="/img/turkart.svg" x="0" y="-420" width="1200" height="1600" />
      <path d={area} fill="none" stroke="#fff" strokeWidth="10" strokeLinejoin="round" />
      <path d={area} fill="none" stroke="#ff7a1a" strokeWidth="5.5" strokeLinejoin="round" />
      {post(815, 205, "20 p")}
      {post(665, 380, "10 p")}
      {post(840, 560, "20 p")}
      <g fill="none" stroke="#10251d">
        <circle cx="640" cy="620" r="21" fill="#fff" strokeWidth="4" />
        <circle cx="640" cy="620" r="13" strokeWidth="3.5" />
      </g>
      <circle cx="735" cy="265" r="11" fill="#1259c3" stroke="#fff" strokeWidth="4" />
      <circle cx="775" cy="450" r="11" fill="#1259c3" stroke="#fff" strokeWidth="4" />
      <path d="M700 300l15 26h-30z" fill="#b80f78" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
    </svg>
  );
}
