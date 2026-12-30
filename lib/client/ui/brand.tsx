// Orienteering marks: the control flag (logo and post symbol), course symbols and
// punch-card stamps. No "use client": usable from server components too.

import Link from "next/link";

import { cx } from "./classes";
import { IconChevronLeft } from "./icons";

type P = { size?: number; className?: string };

/** The control flag: white over orange. Chase's logo, and every post on the map. */
export function Skjerm({ size = 28, className }: P) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={cx("flex-none", className)} aria-hidden>
      <path d="M1 1h30v30H1z" fill="#fff" />
      <path d="M31 1v30H1z" fill="#ff7a1a" />
      <path d="M1 1h30v30H1z" fill="none" stroke="#10251d" strokeWidth={2} />
    </svg>
  );
}

/** Logo + name. */
export function Brand({ name, size = 28, className }: P & { name: string }) {
  return (
    <span className={cx("font-display inline-flex items-center gap-2.5 text-2xl font-extrabold", className)}>
      <Skjerm size={size} />
      {name}
    </span>
  );
}

/** Role marker: a triangle hunts, a circle runs (never colour alone). */
export function RoleMark({ role, size = 20, className }: P & { role: "hunter" | "prey" }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={cx("flex-none", className)} aria-hidden>
      {role === "hunter" ? <path d="M12 3l10 18H2z" fill="currentColor" /> : <circle cx="12" cy="12" r="9" fill="currentColor" />}
    </svg>
  );
}

const PINS = [
  "0010001010100010101000100",
  "1000101010001000101010001",
  "1111110001100011000111111",
  "0010000100111110010000100",
  "1000111001101011001110001",
  "0111010001100010000001110",
  "1010100000101010000010101",
  "1100011100001000011100011",
];

/** One square on the punch card: a pin pattern when taken, the number when empty. */
export function Stempel({ n, taken = true, size = 34, className }: P & { n: number; taken?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={cx("flex-none", taken && "p-stamp", className)} aria-hidden>
      <path d="M1 1h38v38H1z" fill="#fff" stroke={taken ? "#10251d" : "#a9b8af"} strokeWidth={2} />
      {taken ? (
        [...PINS[n % PINS.length]].map((v, i) => v === "1" && <circle key={i} cx={8 + (i % 5) * 6} cy={8 + Math.floor(i / 5) * 6} r={2.1} fill="#a84300" />)
      ) : (
        <text x="20" y="27" textAnchor="middle" fontSize="18" fontWeight="700" fill="#4a6056" className="font-display">
          {n + 1}
        </text>
      )}
    </svg>
  );
}

/** The forest bar on top of teacher pages: back, title and (optionally) one action. */
export function PageBar({ href, back, title, children }: { href: string; back: string; title?: string; children?: React.ReactNode }) {
  return (
    <header className="bg-skog pt-[env(safe-area-inset-top)] text-white print:hidden">
      <div className="mx-auto flex h-[4.25rem] max-w-5xl items-center gap-1 px-2 sm:px-4">
        <Link href={href} aria-label={back} className="ui-press grid size-12 flex-none place-items-center rounded-[var(--radius-ctl)] hover:bg-skog-2">
          <IconChevronLeft size={24} />
        </Link>
        {title && <h1 className="min-w-0 flex-1 truncate text-2xl font-extrabold">{title}</h1>}
        {children}
      </div>
    </header>
  );
}

export type MapScene = "posts" | "tag" | "hide" | "flag";
const SCENE_AT: Record<MapScene, [number, number]> = { posts: [-300, -330], tag: [-520, -640], hide: [-180, -900], flag: [-700, -200] };

/** A small cut-out of the illustrated map with the game's own symbols on it (decorative). */
export function MapThumb({ scene, className }: { scene: MapScene; className?: string }) {
  const [x, y] = SCENE_AT[scene];
  const post = (cx: number, cy: number) => (
    <g key={cx}>
      <circle cx={cx} cy={cy} r="24" fill="#fff" stroke="#ff7a1a" strokeWidth="5" />
      <path d={`M${cx - 11} ${cy - 11}h22v22h-22z`} fill="#fff" />
      <path d={`M${cx + 11} ${cy - 11}v22h-22z`} fill="#ff7a1a" />
      <path d={`M${cx - 11} ${cy - 11}h22v22h-22z`} fill="none" stroke="#10251d" strokeWidth="2" />
    </g>
  );
  const dot = (cx: number, cy: number, fill: string) => <circle key={`${cx}`} cx={cx} cy={cy} r="11" fill={fill} stroke="#fff" strokeWidth="4" />;
  const hunter = (cx: number, cy: number) => (
    <path key={`h${cx}`} d={`M${cx} ${cy - 15}l15 26h-30z`} fill="#b80f78" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
  );
  return (
    <svg viewBox="0 0 240 240" preserveAspectRatio="xMidYMid slice" className={cx("block bg-white", className)} aria-hidden>
      <image href="/img/turkart.svg" x={x} y={y} width="1200" height="1600" />
      {scene === "posts" && [post(78, 95), post(170, 150)]}
      {scene === "tag" && [hunter(70, 80), hunter(110, 160), dot(180, 90, "#1259c3"), dot(172, 165, "#1259c3")]}
      {scene === "hide" && [
        <circle key="p" cx="95" cy="135" r="58" fill="#b80f78" fillOpacity="0.22" stroke="#b80f78" strokeWidth="4" />,
        hunter(180, 90),
      ]}
      {scene === "flag" && [post(120, 115), dot(62, 90, "#c8323a"), dot(70, 155, "#c8323a"), dot(188, 140, "#1259c3")]}
    </svg>
  );
}

/** Error pages: a blank spot on the map. */
export function LostMap() {
  return (
    <div className="grid h-[38dvh] flex-none place-items-center bg-[url(/img/turkart.svg)] bg-[length:1200px_1600px] bg-center" aria-hidden>
      <svg viewBox="0 0 110 110" width="110" height="110">
        <circle cx="55" cy="55" r="51" fill="#fff" stroke="#10251d" strokeWidth="5" strokeDasharray="13 9" />
        <text x="55" y="79" textAnchor="middle" fontSize="70" fontWeight="800" fill="#10251d" className="font-display">
          ?
        </text>
      </svg>
    </div>
  );
}
