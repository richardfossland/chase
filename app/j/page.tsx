import type { Metadata, Viewport } from "next";

import JoinForm from "./JoinForm";

export const viewport: Viewport = { themeColor: "#10362b" };
export const metadata: Metadata = { title: "Bli med — Chase" };

export default function JoinPage() {
  return <JoinForm />;
}
