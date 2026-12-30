"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/lib/client/ui";
import { no } from "@/lib/locale/no";

const l = no.landing;

/** Pupils' way in from the front page: PIN, then /j/123456 for the nickname. */
export function PinForm() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const ok = pin.length === 6;
  return (
    <form
      className="mt-5 rounded-2xl bg-skog-2 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(ok ? `/j/${pin}` : "/j");
      }}
    >
      <label className="font-display block text-lg font-bold" htmlFor="pin">
        {l.joinHint}
      </label>
      <div className="mt-2 flex gap-2.5">
        <input
          id="pin"
          className="font-display min-h-14 w-0 flex-1 rounded-[var(--radius-ctl)] bg-white px-4 text-2xl font-bold tracking-widest text-on-accent outline-none placeholder:text-dim focus:ring-4 focus:ring-gold"
          inputMode="numeric"
          autoComplete="off"
          placeholder={l.pin}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
        />
        <Button type="submit" variant="secondary" size="lg" className="border-0 bg-white text-on-accent hover:bg-lys" data-testid="landing-join">
          {l.join}
        </Button>
      </div>
      <Link href="/j" className="sr-only">
        {no.join.haveCode}
      </Link>
    </form>
  );
}
