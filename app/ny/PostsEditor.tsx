"use client";

import { useState } from "react";

import { Button, cx } from "@/lib/client/ui";
import { IconPencil, IconPrinter, IconTrash } from "@/lib/client/ui/icons";
import { no } from "@/lib/locale/no";
import { POSTS_MAX, POST_NAME_MAX, type FixedPost } from "@/lib/rules/library";

import { Note, field, iconBtn } from "./parts";

const t = no.wizard.fixedPosts;

/** «Faste poster» in the wizard's area step: list + options. The map itself (tap to place, drag to move) lives in Wizard. */
export function PostsEditor(props: {
  posts: FixedPost[];
  outside: number;
  canSave: boolean;
  saveError: string | null;
  name: string;
  onName: (name: string) => void;
  onChange: (posts: FixedPost[]) => void;
  onSavePrint: () => void;
}) {
  const { posts } = props;
  const [editing, setEditing] = useState<number | null>(null);
  const set = (i: number, patch: Partial<FixedPost>) => props.onChange(posts.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const hasQr = posts.some((p) => p.qr);
  const check = "flex min-h-12 items-center gap-2.5 text-lg";

  return (
    <section data-testid="fixed-posts">
      <p className="mt-1 leading-snug text-txt-dim">
        {posts.length >= POSTS_MAX ? t.max : t.placing} {posts.length === 0 && t.lead}
      </p>

      {posts.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {posts.map((p, i) => (
            <li key={i} className="py-2" data-testid="fixed-post">
              <div className="flex items-center gap-3">
                <span
                  className={cx("font-display grid size-10 flex-none place-items-center rounded-full border-[3px] border-gold text-lg font-bold text-on-accent", p.kind === "golden" ? "bg-warn" : "bg-white")}
                >
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-display block truncate text-lg leading-tight font-bold">{p.name || t.marker(i + 1)}</span>
                  <span className="block text-base text-txt-dim">{[p.kind === "golden" ? t.golden : null, p.qr ? t.qr : t.gps].filter(Boolean).join(", ")}</span>
                </span>
                <button type="button" className={iconBtn} aria-label={t.edit(i + 1)} aria-expanded={editing === i} onClick={() => setEditing(editing === i ? null : i)}>
                  <IconPencil size={20} />
                </button>
                <button
                  type="button"
                  className={iconBtn}
                  aria-label={t.remove(i + 1)}
                  onClick={() => {
                    setEditing(null);
                    props.onChange(posts.filter((_, j) => j !== i));
                  }}
                >
                  <IconTrash size={20} />
                </button>
              </div>
              {editing === i && (
                <div className="m-fade-in pt-2 pb-2">
                  <input
                    className={field}
                    value={p.name ?? ""}
                    maxLength={POST_NAME_MAX}
                    placeholder={t.namePlaceholder}
                    aria-label={`${t.name} ${t.marker(i + 1)}`}
                    onChange={(e) => set(i, { name: e.target.value || undefined })}
                  />
                  <div className="mt-1 flex flex-wrap gap-x-6">
                    <label className={check}>
                      <input type="checkbox" className="size-6 accent-skog" checked={p.kind === "golden"} onChange={(e) => set(i, { kind: e.target.checked ? "golden" : "normal" })} />
                      {t.golden}
                    </label>
                    <label className={check}>
                      <input type="checkbox" className="size-6 accent-skog" checked={p.qr} onChange={(e) => set(i, { qr: e.target.checked })} />
                      {t.qr}
                    </label>
                  </div>
                  <p className="text-base text-txt-dim">{t.qrHint}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {props.outside > 0 && <Note tone="danger">{t.outsideNote}</Note>}

      {hasQr && props.canSave && (
        <div className="mt-4 rounded-2xl bg-ink-3 p-4">
          <label className="font-display block text-lg font-bold">
            {t.areaName}
            <input className={cx(field, "mt-1.5 font-sans font-normal")} value={props.name} maxLength={80} onChange={(e) => props.onName(e.target.value)} />
          </label>
          <Button variant="secondary" className="mt-3 w-full" onClick={props.onSavePrint} data-testid="save-print">
            <IconPrinter size={20} />
            {t.savePrint}
          </Button>
        </div>
      )}
      {props.saveError && <Note tone="danger">{props.saveError}</Note>}
    </section>
  );
}
