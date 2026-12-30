// Plain class helpers: no "use client", so server components can use them too.

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/* ── Button ─────────────────────────────────────────────────────────── */
export type Variant = "primary" | "secondary" | "soft" | "dark" | "ghost" | "danger" | "hunter" | "ok";
export type Size = "sm" | "md" | "lg" | "xl";

const VARIANT: Record<Variant, string> = {
  primary: "bg-gold text-on-accent shadow-[var(--shadow-card)] hover:bg-gold-light",
  secondary: "border-2 border-txt bg-ink-2 text-txt hover:bg-ink-3",
  soft: "bg-ink-3 text-txt hover:brightness-95",
  dark: "bg-skog text-white hover:bg-skog-2",
  ghost: "text-txt hover:bg-ink-3",
  danger: "bg-danger text-white hover:brightness-110",
  hunter: "bg-hunter text-white hover:brightness-110",
  ok: "bg-ok text-white hover:brightness-110",
};
const SIZE: Record<Size, string> = {
  sm: "min-h-9 px-3 text-base font-bold font-display rounded-[var(--radius-ctl)]",
  md: "min-h-12 px-5 text-lg font-bold font-display rounded-[var(--radius-ctl)]",
  lg: "min-h-14 px-5 text-xl font-bold font-display rounded-[var(--radius-ctl)]",
  xl: "min-h-[4.25rem] px-6 text-[1.4rem] font-extrabold rounded-[var(--radius-ctl)]",
};

/** Class string for button-looking links (<Link>, <a>). */
export function buttonClass(variant: Variant = "primary", size: Size = "md", extra?: string): string {
  return cx(
    "ui-press inline-flex items-center justify-center gap-2 text-center select-none disabled:opacity-40 disabled:pointer-events-none",
    VARIANT[variant],
    SIZE[size],
    extra,
  );
}
