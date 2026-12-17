import type { Metadata } from "next";
import { Geist, Geist_Mono, Source_Serif_4 } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Theme-driven font selection (curated set, ARCHITECTURE.md §9.1) replaces this in Phase 7.
const sans = Geist({ variable: "--font-sans", subsets: ["latin"] });
// Curated pair offered by themes: a sans and a serif (ARCHITECTURE.md §9.1). Serif loads on demand.
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], preload: false });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// Site name/description come from websiteSettings once the settings module exists (Phase 7/11).
export const metadata: Metadata = {
  title: { default: "Blog", template: "%s · Blog" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
