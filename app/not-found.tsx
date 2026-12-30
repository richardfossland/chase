import Link from "next/link";

import { LostMap } from "@/lib/client/ui/brand";
import { buttonClass } from "@/lib/client/ui/classes";
import { no } from "@/lib/locale/no";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col">
      <LostMap />
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <h1 className="text-5xl leading-none font-extrabold">{no.common.notFoundTitle}</h1>
        <p className="mt-3 text-xl leading-snug text-txt-dim">{no.common.notFoundBody}</p>
        <div className="mt-auto grid gap-2.5 pt-10">
          <Link href="/" className={buttonClass("primary", "xl")}>
            {no.common.home}
          </Link>
          <Link href="/j" className={buttonClass("secondary", "lg")}>
            {no.common.joinPin}
          </Link>
        </div>
      </div>
    </main>
  );
}
