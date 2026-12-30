"use client";

import { useEffect, useState } from "react";

import { api } from "@/lib/client/api";
import { identity } from "@/lib/client/identity";
import { QRCode } from "@/lib/client/QRCode";
import { no } from "@/lib/locale/no";
import { qrUrl } from "@/lib/qr";
import { PageBar, Skjerm } from "@/lib/client/ui/brand";
import { buttonClass } from "@/lib/client/ui/classes";
import { IconPrinter } from "@/lib/client/ui/icons";

import { InfoNote } from "../InfoNote";

const p = no.host.poster;

type Card = { n: number; code: string; value: number };

/** Printable QR cards (PLAN §1, «QR-kort» in the UI): 6 per A4 page. */
export default function PosterSheet({ sessionId }: { sessionId: string }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window is client-only
    setOrigin(window.location.origin);
    const token = identity.hostToken(sessionId);
    if (!token) {
      setError(true);
      return;
    }
    api
      .snapshot(sessionId, token, true)
      .then((s) => setCards(s.qr_cards ?? []))
      .catch(() => setError(true));
  }, [sessionId]);

  return (
    <main className="min-h-dvh bg-ink-3 text-txt print:bg-white print:text-[#10251d]">
      <PageBar href={`/host/${sessionId}`} back={p.back} title={p.title}>
        <button className={buttonClass("primary", "md", "mr-2 flex-none")} onClick={() => window.print()} disabled={!cards?.length}>
          <IconPrinter size={20} />
          {p.print}
        </button>
      </PageBar>
      <div className="mx-auto max-w-4xl px-5 pt-6 text-lg leading-snug print:hidden">
        <p>{p.lead}</p>
        <InfoNote className="mt-2">{p.info}</InfoNote>
        {error && <p className="mt-4 font-bold text-danger-text">{no.host.noToken}</p>}
        {cards && !cards.length && <p className="mt-4 font-bold">{p.none}</p>}
      </div>

      {cards && origin && (
        <section className="m-fade-in mx-auto mt-6 grid max-w-4xl grid-cols-2 gap-4 px-4 pb-12 print:p-0 print:mt-0 print:gap-0 print:[animation:none]">
          {cards.map((c) => (
            <article
              key={c.code}
              className="flex break-inside-avoid flex-col items-center justify-center rounded-2xl border-[3px] border-[#10251d] bg-white p-4 text-center text-[#10251d] print:h-[33vh] print:rounded-none print:border-2"
            >
              <p className="mb-2 flex items-center gap-3 text-3xl font-black whitespace-nowrap sm:text-4xl print:text-4xl">
                <Skjerm size={34} />
                {p.card(c.n)}
              </p>
              <QRCode value={qrUrl(origin, sessionId, c.code)} size={200} />
              <p className="mt-1 text-sm font-bold ">{p.code}</p>
              <p className="font-display text-4xl font-extrabold tracking-[0.18em]">{c.code}</p>
              <p className="mt-1 text-sm font-bold">Chase, {p.points(c.value)}</p>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
