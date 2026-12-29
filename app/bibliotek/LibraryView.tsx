"use client";

// The teacher's library (0010, PLAN §13 fase 6): lærernøkkel export/import,
// areas, plans («opplegg»), mission packs and share links. Everything is tied
// to the lærernøkkel in localStorage; the server only sees its hash.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";

import { AreaThumb } from "@/lib/client/AreaThumb";
import { ApiError, api, type LibArea, type LibKind, type LibPlan, type Library } from "@/lib/client/api";
import { ConfirmDialog } from "@/lib/client/ConfirmDialog";
import { identity } from "@/lib/client/identity";
import { planSummary } from "@/lib/client/planSummary";
import { QRCode } from "@/lib/client/QRCode";
import { QrScanner } from "@/lib/client/QrScanner";
import { QuizEditor } from "@/lib/client/QuizEditor";
import { buttonClass, cx } from "@/lib/client/ui";
import { MapThumb, PageBar } from "@/lib/client/ui/brand";
import {
  IconCamera,
  IconChevronRight,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconKey,
  IconLink,
  IconMore,
  IconPencil,
  IconPlay,
  IconPlus,
  IconPrinter,
  IconShare,
  IconTrash,
  type IconProps,
} from "@/lib/client/ui/icons";
import type { QuizItem } from "@/lib/rules/quiz";
import { no } from "@/lib/locale/no";
import { LIBRARY, normMissions, parseTeacherKey, teacherKeyQr } from "@/lib/rules/library";

const t = no.library;
const btn = buttonClass("soft", "md", "px-4");
const gold = buttonClass("primary", "md");
const quiet = buttonClass("soft", "md");
const input =
  "w-full min-h-12 rounded-[var(--radius-ctl)] border-2 border-txt bg-ink px-3.5 py-2.5 text-lg outline-none focus:ring-4 focus:ring-gold/40";
/** A plain list row; areas are the framed cards. */
const row = "flex flex-wrap items-center gap-x-3 gap-y-3 border-b border-line py-3";
const iconBtn = "ui-press inline-flex size-12 flex-none items-center justify-center rounded-full text-txt hover:bg-ink-3";

type Confirm = { message: string; danger?: boolean; run: () => void } | null;

function errText(e: unknown) {
  const c = e instanceof ApiError ? e.code : "default";
  return t.errors[c] ?? t.errors.default;
}

export default function LibraryView() {
  const [key, setKey] = useState<string | null>(null);
  const [libr, setLibr] = useState<Library | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [sharing, setSharing] = useState<LibPlan | null>(null);

  const load = useCallback(async (k: string) => {
    try {
      setLibr(await api.library.get(k));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);

  useEffect(() => {
    const { key: k } = identity.ensureTeacherKey();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage after mount
    setKey(k);
    void load(k);
  }, [load]);

  const act = useCallback(
    async (f: () => Promise<unknown>) => {
      if (!key) return false;
      try {
        await f();
        await load(key);
        return true;
      } catch (e) {
        setErr(errText(e));
        return false;
      }
    },
    [key, load],
  );

  const rename = (kind: LibKind, id: string, name: string, data: unknown = null) =>
    act(() => api.library.save(key!, kind, name, data, id));
  const remove = (kind: LibKind, id: string, name: string) =>
    setConfirm({ message: t.removeConfirm(name), danger: true, run: () => void act(() => api.library.remove(key!, kind, id)) });

  const total = libr ? libr.areas.length + libr.plans.length + libr.packs.length : 0;

  return (
    <main>
      <PageBar href="/" back={t.back} title={t.title}>
        <Link href="/ny" className={cx(gold, "mr-2 flex-none px-4")}>
          <IconPlus size={20} />
          {t.newSession}
        </Link>
      </PageBar>
      <div className="mx-auto max-w-2xl px-5 pt-2 pb-24">
      {err && (
        <p className="mt-5 rounded-xl bg-danger px-4 py-3 text-lg font-semibold text-white" role="alert">
          {err}
        </p>
      )}

      {!libr && !err && (
        <div className="mt-12 space-y-3" aria-busy="true">
          <p className="sr-only">{t.loading}</p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-[var(--radius-card)] bg-ink-3/70" />
          ))}
        </div>
      )}
      {libr && total === 0 && libr.shares.length === 0 && (
        <div className="mt-8 flex flex-col items-center rounded-2xl bg-ink-3 px-6 py-10 text-center">
          <EmptyMap />
          <p className="mt-4 max-w-sm text-xl font-black">{t.empty}</p>
          <Link href="/ny" className={cx(gold, "mt-6 gap-2")}>
            <IconPlus size={18} />
            {t.newSession}
          </Link>
        </div>
      )}

      {libr && libr.areas.length > 0 && (
        <Section title={t.areas}>
          {libr.areas.map((a) => (
            <AreaRow key={a.id} a={a} onRename={(n) => rename("area", a.id, n)} onRemove={() => remove("area", a.id, a.name)} />
          ))}
        </Section>
      )}

      {libr && libr.plans.length > 0 && (
        <Section title={t.plans}>
          {libr.plans.map((p) => (
            <PlanRow
              key={p.id}
              p={p}
              onRename={(n) => rename("plan", p.id, n)}
              onRemove={() => remove("plan", p.id, p.name)}
              onShare={() => setSharing(p)}
            />
          ))}
        </Section>
      )}

      {libr && (
        <Section title={t.packs}>
          {libr.packs.map((p) => (
            <PackEditor
              key={p.id}
              name={p.name}
              items={p.items}
              onSave={(name, items) => rename("pack", p.id, name, { items })}
              onRemove={() => remove("pack", p.id, p.name)}
            />
          ))}
          <PackEditor isNew onSave={(name, items) => act(() => api.library.save(key!, "pack", name, { items }))} />
        </Section>
      )}

      {libr && (
        <Section title={no.quiz.packs}>
          {(libr.quizzes ?? []).map((p) => (
            <QuizPackRow
              key={p.id}
              name={p.name}
              items={p.items}
              onSave={(name, items) => rename("quiz", p.id, name, { items })}
              onRemove={() => remove("quiz", p.id, p.name)}
            />
          ))}
          <QuizPackRow isNew onSave={(name, items) => act(() => api.library.save(key!, "quiz", name, { items }))} />
        </Section>
      )}

      {libr && libr.shares.length > 0 && (
        <Section title={t.shares}>
          {libr.shares.map((h) => (
            <li key={h.code} className={row}>
              <IconLink size={24} className="flex-none" />
              <div className="min-w-0 flex-1">
                <p className="font-display truncate text-xl leading-tight font-bold">{h.name}</p>
                <p className="truncate text-txt-dim">
                  {t.copies(h.copies)}
                  {h.has_area ? `, ${t.withArea}` : ""}
                </p>
              </div>
              <CopyLink code={h.code} />
              <MoreMenu
                items={[
                  {
                    label: t.revoke,
                    icon: IconTrash,
                    danger: true,
                    onClick: () => setConfirm({ message: t.revokeConfirm, danger: true, run: () => void act(() => api.library.revoke(key!, h.code)) }),
                  },
                ]}
              />
            </li>
          ))}
        </Section>
      )}

      {key && <KeyPanel teacherKey={key} libraryCount={total} onSwitch={(k) => { setKey(k); void load(k); }} />}

      {sharing && libr && key && (
        <ShareSheet
          plan={sharing}
          areas={libr.areas}
          onClose={() => setSharing(null)}
          onShare={async (areaId) => {
            const ok = await act(() => api.library.share(key, sharing.id, areaId));
            if (ok) setSharing(null);
          }}
        />
      )}

      {confirm && (
        <ConfirmDialog
          message={confirm.message}
          danger={confirm.danger}
          onConfirm={() => {
            confirm.run();
            setConfirm(null);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-2xl font-black">{title}</h2>
      <ul className="mt-1">{children}</ul>
    </section>
  );
}

type MenuItem = { label: string; icon: ComponentType<IconProps>; onClick: () => void; danger?: boolean };

/** One «Mer» button with a small popover menu (closes on outside click and Escape). */
function MoreMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative flex-none">
      <button type="button" className={iconBtn} aria-label={t.more} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        <IconMore size={22} />
      </button>
      {open && (
        <div role="menu" className="m-scale-in absolute right-0 top-full z-20 mt-1 min-w-48 rounded-2xl border-2 border-txt bg-ink-2 p-1.5">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={cx(
                "ui-press flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-lg font-semibold hover:bg-ink-3",
                it.danger ? "text-danger-text" : "text-txt",
              )}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              <it.icon size={18} />
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NameEdit({ name, className, onSave, onCancel }: { name: string; className?: string; onSave: (n: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(name);
  return (
    <form
      className={cx("m-fade-in flex w-full basis-full flex-wrap gap-2", className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim()) onSave(v);
      }}
    >
      <input className={cx(input, "min-w-40 flex-1")} value={v} maxLength={LIBRARY.name_max} onChange={(e) => setV(e.target.value)} aria-label={t.namePrompt} autoFocus />
      <button className={gold}>{t.save}</button>
      <button type="button" className={btn} onClick={onCancel}>
        {no.common.cancel}
      </button>
    </form>
  );
}

const UseLink = ({ href }: { href: string }) => (
  <Link href={href} className={cx(btn, "ml-auto flex-none")}>
    {t.use}
  </Link>
);

function AreaRow({ a, onRename, onRemove }: { a: LibArea; onRename: (n: string) => Promise<boolean>; onRemove: () => void }) {
  const [editing, setEditing] = useState(false);
  const nPosts = a.posts?.length ?? 0;
  const nQr = a.posts?.filter((p) => p.qr).length ?? 0;
  return (
    <li className="relative mt-3 flex flex-wrap items-stretch rounded-2xl border-2 border-txt" data-testid="lib-area">
      <AreaThumb area={a} size={128} className="self-stretch rounded-l-[0.9rem] border-r-2 border-txt max-sm:w-28" />
      <div className="flex min-w-0 flex-1 flex-col justify-center p-3.5">
        <p className="font-display line-clamp-2 text-xl leading-tight font-bold">{a.name}</p>
        <p className="leading-snug text-txt-dim">
          {no.map.area(a.area_m2)}
          {nPosts > 0 && <span data-testid="lib-area-posts">, {t.postsN(nPosts)}</span>}
          {a.kind === "recent" && `, ${t.recent.toLowerCase()}`}
        </p>
        <div className="mt-2.5 flex items-center gap-2">
          <Link href={`/ny?area=${a.id}`} className={buttonClass("primary", "md")}>
            {t.use}
          </Link>
          {nQr > 0 && (
            <Link href={`/bibliotek/omrade/${a.id}/utskrift`} className={cx(btn, "px-3.5")} aria-label={t.printCards} title={t.printCards}>
              <IconPrinter size={20} />
            </Link>
          )}
          <MoreMenu
            items={[
              { label: a.kind === "recent" ? t.keep : t.rename, icon: IconPencil, onClick: () => setEditing(true) },
              { label: t.remove, icon: IconTrash, danger: true, onClick: onRemove },
            ]}
          />
        </div>
      </div>
      {editing && (
        <NameEdit
          className="border-t-2 border-txt p-3.5"
          name={a.kind === "recent" ? "" : a.name}
          onSave={async (n) => {
            if (await onRename(n)) setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
    </li>
  );
}

function PlanRow({ p, onRename, onRemove, onShare }: { p: LibPlan; onRename: (n: string) => Promise<boolean>; onRemove: () => void; onShare: () => void }) {
  const [editing, setEditing] = useState(false);
  const s = planSummary(p.plan);
  const meta = [t.rounds(p.plan.rounds.length), t.minutes(s.minutes), p.plan.missions?.length ? t.missionsN(p.plan.missions.length) : null].filter(Boolean).join(", ");
  return (
    <li className={row} data-testid="lib-plan">
      <IconPlay size={22} className="flex-none" />
      <div className="min-w-40 flex-1">
        <p className="font-display truncate text-xl leading-tight font-bold">{p.name}</p>
        <p className="leading-snug text-txt-dim">
          {meta}
          {p.kind === "recent" && `, ${t.recent.toLowerCase()}`}
        </p>
      </div>
      <div className="ml-auto flex flex-none items-center gap-1">
      <UseLink href={`/ny?plan=${p.id}`} />
      <MoreMenu
        items={[
          { label: t.share, icon: IconShare, onClick: onShare },
          { label: p.kind === "recent" ? t.keep : t.rename, icon: IconPencil, onClick: () => setEditing(true) },
          { label: t.remove, icon: IconTrash, danger: true, onClick: onRemove },
        ]}
      />
      </div>
      {editing && (
        <NameEdit
          name={p.kind === "recent" ? "" : p.name}
          onSave={async (n) => {
            if (await onRename(n)) setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
    </li>
  );
}

function PackEditor(props: { isNew?: boolean; name?: string; items?: string[]; onSave: (name: string, items: string[]) => Promise<boolean>; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(props.name ?? "");
  const [text, setText] = useState((props.items ?? []).join("\n"));
  const items = normMissions(text.split("\n").filter((l) => l.trim()));
  if (!open) {
    return props.isNew ? (
      <li>
        <button className={buttonClass("secondary", "md", "mt-4 w-full")} onClick={() => setOpen(true)}>
          <IconPlus size={18} />
          {t.newPack}
        </button>
      </li>
    ) : (
      <li className={row}>
        <div className="min-w-0 flex-1">
          <p className="font-display truncate text-xl leading-tight font-bold">{props.name}</p>
          <p className="truncate text-txt-dim">{props.items?.join(", ")}</p>
        </div>
        <MoreMenu
          items={[
            { label: t.edit, icon: IconPencil, onClick: () => setOpen(true) },
            { label: t.remove, icon: IconTrash, danger: true, onClick: () => props.onRemove?.() },
          ]}
        />
      </li>
    );
  }
  return (
    <li className="m-fade-in mt-3 space-y-3 rounded-2xl bg-ink-3 p-4">
      <input className={input} placeholder={t.packName} value={name} maxLength={LIBRARY.name_max} onChange={(e) => setName(e.target.value)} />
      <textarea className={`${input} min-h-40`} placeholder={t.packItems} value={text} onChange={(e) => setText(e.target.value)} />
      {!items && text.trim() && <p className="font-semibold text-warn-text">{t.errors.bad_pack}</p>}
      <div className="flex gap-2">
        <button
          className={gold}
          disabled={!items || !name.trim()}
          onClick={async () => {
            if (items && (await props.onSave(name, items))) {
              setOpen(false);
              if (props.isNew) {
                setName("");
                setText("");
              }
            }
          }}
        >
          {t.save}
        </button>
        <button className={quiet} onClick={() => setOpen(false)}>
          {no.common.cancel}
        </button>
      </div>
    </li>
  );
}

function CopyLink({ code }: { code: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={cx(btn, "flex-none gap-2")}
      onClick={() => {
        void navigator.clipboard?.writeText(`${window.location.origin}/d/${code}`).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        });
      }}
    >
      <IconCopy size={16} />
      {done ? t.copied : t.copyLink}
    </button>
  );
}

function ShareSheet({ plan, areas, onClose, onShare }: { plan: LibPlan; areas: LibArea[]; onClose: () => void; onShare: (areaId: string | null) => void }) {
  const [area, setArea] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chip = (on: boolean) =>
    cx(
      "ui-press font-display min-h-14 w-full rounded-[var(--radius-ctl)] border-2 px-4 py-2 text-left text-lg font-bold",
      on ? "border-skog bg-skog text-white" : "border-line bg-ink-2 hover:bg-ink-3",
    );
  return (
    <div className="m-fade-in fixed inset-0 z-50 flex items-end justify-center bg-skog/60 sm:items-center sm:p-3" onClick={onClose}>
      <div
        className="m-sheet-in max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-ink-2 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <h2 className="text-3xl leading-tight font-black">{t.shareTitle(plan.name)}</h2>
        <p className="mt-1 text-lg leading-snug text-txt-dim">{t.shareLead}</p>
        <p className="font-display mt-5 text-xl font-bold">{t.shareArea}</p>
        <div className="mt-2 space-y-2">
          <button className={chip(area === null)} onClick={() => setArea(null)}>
            {t.shareAreaNone}
          </button>
          {areas.map((a) => (
            <button key={a.id} className={`${chip(area === a.id)} flex items-center gap-3`} onClick={() => setArea(a.id)}>
              <AreaThumb area={a} size={36} />
              {a.name}
            </button>
          ))}
        </div>
        {area && <p className="mt-2 text-txt-dim">{t.shareAreaHint}</p>}
        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <button className={quiet} onClick={onClose}>
            {no.common.cancel}
          </button>
          <button
            className={gold}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onShare(area);
              setBusy(false);
            }}
            data-testid="share-create"
          >
            {t.shareCreate}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Export (show key + QR) and import (type or scan) of the lærernøkkel. */
function KeyPanel({ teacherKey, libraryCount, onSwitch }: { teacherKey: string; libraryCount: number; onSwitch: (k: string) => void }) {
  const k = t.key;
  const [show, setShow] = useState(false);
  const [importing, setImporting] = useState(false);
  const [typed, setTyped] = useState("");
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  async function tryKey(raw: string) {
    const key = parseTeacherKey(raw);
    if (!key) return setMsg(k.bad);
    if (key === teacherKey) return setMsg(null);
    try {
      const l = await api.library.get(key);
      if (!l.known) return setMsg(k.unknown);
      if (libraryCount > 0) return setConfirm(key);
      apply(key, l.areas.length, l.plans.length);
    } catch (e) {
      setMsg(errText(e));
    }
  }
  function apply(key: string, a: number, p: number) {
    identity.setTeacherKey(key);
    onSwitch(key);
    setImporting(false);
    setTyped("");
    setMsg(k.done(a, p));
  }

  return (
    <section className="mt-12 rounded-2xl bg-ink-3 p-5">
      <h2 className="flex items-center gap-2.5 text-2xl font-black">
        <IconKey size={24} />
        {k.title}
      </h2>
      <p className="mt-1 leading-snug text-txt-dim">{k.lead}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={buttonClass("secondary", "md", "px-4")} onClick={() => setShow((s) => !s)} data-testid="key-show">
          {show ? <IconEyeOff size={18} /> : <IconEye size={18} />}
          {show ? k.hide : k.show}
        </button>
        <button className={buttonClass("secondary", "md", "px-4")} onClick={() => setImporting((s) => !s)}>
          <IconChevronRight size={18} className={importing ? "rotate-90" : undefined} />
          {k.import}
        </button>
      </div>
      {show && (
        <div className="m-scale-in mt-4 flex flex-col items-center gap-4 rounded-2xl bg-ink-2 p-6 text-center">
          <p className="font-display text-2xl font-black tracking-wider" data-testid="key-value">
            {teacherKey}
          </p>
          <QRCode value={teacherKeyQr(teacherKey)} size={180} />
          <p className="text-txt-dim">{k.warn}</p>
        </div>
      )}
      {importing && (
        <form
          className="m-fade-in mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void tryKey(typed);
          }}
        >
          <p className="text-txt-dim">{k.importLead}</p>
          <div className="flex gap-2">
            <input className={`${input} uppercase`} placeholder={k.importField} value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" autoComplete="off" />
            <button type="button" className={buttonClass("secondary", "md", "flex-none px-4")} onClick={() => setScan(true)}>
              <IconCamera size={18} />
              {k.scan}
            </button>
          </div>
          <button className={gold} disabled={!typed.trim()}>
            {k.importBtn}
          </button>
        </form>
      )}
      {msg && <p className="m-fade-in mt-3 text-lg font-semibold" role="status">{msg}</p>}
      {scan && (
        <QrScanner
          title={k.scanTitle}
          codeLabel={k.importField}
          busy={false}
          onClose={() => setScan(false)}
          onCode={(text) => {
            setScan(false);
            setTyped(text.replace(/^CHASE-KEY:/i, ""));
            void tryKey(text);
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          message={k.replaceConfirm(libraryCount)}
          danger
          onConfirm={async () => {
            const key = confirm;
            setConfirm(null);
            const l = await api.library.get(key).catch(() => null);
            apply(key, l?.areas.length ?? 0, l?.plans.length ?? 0);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  );
}

function QuizPackRow(props: { isNew?: boolean; name?: string; items?: QuizItem[]; onSave: (name: string, items: QuizItem[]) => Promise<boolean>; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(props.name ?? "");
  const [items, setItems] = useState<QuizItem[] | undefined>(props.items);
  const [valid, setValid] = useState(true);
  if (!open) {
    return props.isNew ? (
      <li>
        <button className={buttonClass("secondary", "md", "mt-4 w-full")} onClick={() => setOpen(true)}>
          <IconPlus size={18} />
          {no.quiz.newPack}
        </button>
      </li>
    ) : (
      <li className={row}>
        <div className="min-w-0 flex-1">
          <p className="font-display truncate text-xl leading-tight font-bold">{props.name}</p>
          <p className="truncate text-txt-dim">{no.quiz.count(props.items?.length ?? 0)}, {props.items?.[0]?.q}</p>
        </div>
        <MoreMenu
          items={[
            { label: t.edit, icon: IconPencil, onClick: () => setOpen(true) },
            { label: t.remove, icon: IconTrash, danger: true, onClick: () => props.onRemove?.() },
          ]}
        />
      </li>
    );
  }
  return (
    <li className="m-fade-in mt-3 space-y-3 rounded-2xl bg-ink-3 p-4">
      <input className={input} placeholder={t.packName} value={name} maxLength={LIBRARY.name_max} onChange={(e) => setName(e.target.value)} />
      <QuizEditor compact items={items} onChange={(it, ok) => { setItems(it); setValid(ok); }} />
      <div className="flex gap-2">
        <button
          className={gold}
          disabled={!items?.length || !valid || !name.trim()}
          onClick={async () => {
            if (items && (await props.onSave(name, items))) {
              setOpen(false);
              if (props.isNew) {
                setName("");
                setItems(undefined);
              }
            }
          }}
        >
          {t.save}
        </button>
        <button className={quiet} onClick={() => setOpen(false)}>
          {no.common.cancel}
        </button>
      </div>
    </li>
  );
}

/** Quiet illustration for the empty library. */
function EmptyMap() {
  return <MapThumb scene="posts" className="size-36 rounded-2xl border-2 border-txt" />;
}
