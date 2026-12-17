import localFont from "next/font/local";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { publicLogoSource } from "@uog/ui/public-site";

import { PublicSiteChrome } from "@/public-site";
import { publicMenusForHost, publicSiteForHost } from "@/public-metadata";

import "./globals.css";

const brandFont = localFont({
  src: [
    { path: "../../../../packages/ui/src/fonts/RobotoCondensed-Variable.woff2", weight: "100 900", style: "normal" },
    { path: "../../../../packages/ui/src/fonts/RobotoCondensed-Italic-Variable.woff2", weight: "100 900", style: "italic" },
  ],
  variable: "--font-uog-latin",
  display: "swap",
  fallback: ["Arial"],
});

export async function generateMetadata(): Promise<Metadata> {
  const host = (await headers()).get("host");
  const logo = publicLogoSource(await publicSiteForHost(host));
  return {
    title: "University of Gondar — Public Portal",
    icons: {
      icon: logo
        ? [{ url: logo, type: "image/webp", sizes: "any" }]
        : [{ url: "/brand/uog-primary.png", type: "image/png" }],
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const host = (await headers()).get("host");
  const site = await publicSiteForHost(host);
  // Menus join the first HTML response so primary navigation does not pop in
  // after hydration. The backend's delivery cache is versioned on publish.
  const menus = site.modules.menus ? await publicMenusForHost(host, site.id) : null;
  return (
    <html className={brandFont.variable} lang="en" suppressHydrationWarning>
      <body>
        <PublicSiteChrome initialSite={site} initialMenus={menus}>{children}</PublicSiteChrome>
      </body>
    </html>
  );
}
