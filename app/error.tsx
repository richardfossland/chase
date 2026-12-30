"use client";

import Link from "next/link";

import { useReportBoundaryError } from "@/lib/client/ErrorReporter";
import { Button, buttonClass } from "@/lib/client/ui";
import { LostMap } from "@/lib/client/ui/brand";
import { IconRepeat } from "@/lib/client/ui/icons";
import { no } from "@/lib/locale/no";

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useReportBoundaryError(error);
  return (
    <main className="flex min-h-dvh flex-col">
      <LostMap />
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <h1 className="text-5xl leading-none font-extrabold">{no.common.errorTitle}</h1>
        <p className="mt-3 text-xl leading-snug text-txt-dim">{no.common.errorBody}</p>
        <div className="mt-auto grid gap-2.5 pt-10">
          <Button size="xl" onClick={() => reset()}>
            <IconRepeat size={22} />
            {no.common.retry}
          </Button>
          <Link href="/" className={buttonClass("secondary", "lg")}>
            {no.common.home}
          </Link>
        </div>
      </div>
    </main>
  );
}
