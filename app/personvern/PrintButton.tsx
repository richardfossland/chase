"use client";

import { buttonClass } from "@/lib/client/ui/classes";
import { IconPrinter } from "@/lib/client/ui/icons";

export default function PrintButton({ label }: { label: string }) {
  return (
    <button
      className={buttonClass("dark", "md", "print:hidden")}
      onClick={() => window.print()}
    >
      <IconPrinter size={20} />
      {label}
    </button>
  );
}
