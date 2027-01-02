import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Semi_Condensed } from "next/font/google";
import { ErrorReporter } from "@/lib/client/ErrorReporter";
import "./globals.css";

const body = Barlow({ variable: "--font-body", subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"] });
const head = Barlow_Semi_Condensed({ variable: "--font-head", subsets: ["latin", "latin-ext"], weight: ["600", "700", "800"] });

export const metadata: Metadata = {
  title: "Chase — GPS-jakt for hele klassen",
  description:
    "Lærerstyrt GPS-jaktspill for skolegården, skogen og sentrum. Elevene blir med via QR — og glemmer at de trener.",
  applicationName: "Chase",
  appleWebApp: { capable: true, title: "Chase", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#10362b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="nb" className={`${body.variable} ${head.variable}`}>
      <body>
        <ErrorReporter />
        {children}
      </body>
    </html>
  );
}
