import type { Metadata, Viewport } from "next";
import { Suspense } from "react";

import PlayView from "./PlayView";

export const viewport: Viewport = { themeColor: "#10362b" };
export const metadata: Metadata = { title: "Chase" };

export default async function PlayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <PlayView sessionId={id} />
    </Suspense>
  );
}
