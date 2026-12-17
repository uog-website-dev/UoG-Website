"use client";

/**
 * SSR-safe Material UI theme registry.
 *
 * Wraps children with the shared UoG theme and the Next.js App Router
 * emotion cache so MUI styles render correctly on the server.
 */
import { CssBaseline, ThemeProvider } from "@mui/material";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter";
import type { ReactNode } from "react";

import { adminTheme, publicThemeFor } from "./theme";
import type { SiteTheme } from "@uog/types";

export function UogThemeProvider({
  children,
  colors, theme = "institutional",
}: {
  children: ReactNode;
  colors?: import("@uog/types").SiteColors;
  theme?: SiteTheme | "admin";
}) {
  const resolved = theme === "admin" ? adminTheme : publicThemeFor(theme, colors);
  return (
    <AppRouterCacheProvider>
      <ThemeProvider theme={resolved}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
