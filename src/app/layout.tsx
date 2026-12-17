import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Inter, Fraunces, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { VisitCounter } from "@/components/VisitCounter";
import { SITE_URL } from "@/lib/env";
import { getLocale } from "@/i18n/server";
import { I18nProvider } from "@/i18n/client";
import { makeT } from "@/i18n/translate";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  weight: ["400", "500", "600"],
  style: ["normal"],
});

// Devanagari glyphs for the Nepali interface (the other two fonts have Latin only).
const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-devanagari",
  display: "swap",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Khoj — find people missing in the Nepal floods",
    template: "%s — Khoj",
  },
  description:
    "A volunteer board to help families reconnect with relatives missing after the Nepal floods. Report a missing person, post a sighting, or search existing records.",
  openGraph: {
    title: "Khoj — find people missing in the Nepal floods",
    description:
      "Report a missing person, post a sighting, or search existing records.",
    type: "website",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#080d18" },
  ],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Reading request headers makes every page render per request. That is required for
  // the Content-Security-Policy nonce (a prerendered page would have scripts without it),
  // and these pages show live data anyway.
  await headers();
  const locale = await getLocale();
  const t = makeT(locale);
  return (
    <html lang={locale} className={`${inter.variable} ${fraunces.variable} ${devanagari.variable}`}>
      <body className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-fg"
        >
          {t("nav.skip")}
        </a>
        <I18nProvider locale={locale}>
          <Nav />
          <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
            {children}
          </main>
          <Footer />
        </I18nProvider>
        {/* Counts visits on the live site only, never in previews, tests or local runs. */}
        {process.env.VERCEL_ENV === "production" ? <VisitCounter /> : null}
      </body>
    </html>
  );
}
