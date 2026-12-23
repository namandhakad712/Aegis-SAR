import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const TITLE = "AEGIS-SAR // Dual-Band FOPEN Tip-and-Cue Platform";
const DESCRIPTION =
  "Production platform for dual-band (NISAR L + ISRO S) foliage-penetration SAR tip-and-cue detection: deterministic physics kernel, 5-gate confounder control, persisted runs, and AI Agent Handoff Pack exports.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: TITLE,
    template: "%s · AEGIS-SAR",
  },
  description: DESCRIPTION,
  applicationName: "AEGIS-SAR",
  keywords: [
    "SAR",
    "FOPEN",
    "NISAR",
    "L-band",
    "S-band",
    "tip-and-cue",
    "change detection",
    "ISRO Bhoonidhi",
    "NASA ASF",
  ],
  openGraph: {
    type: "website",
    siteName: "AEGIS-SAR",
    title: TITLE,
    description: DESCRIPTION,
    url: SITE_URL,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: TITLE }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/og.png"],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#020617",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-slate-950">{children}</body>
    </html>
  );
}
