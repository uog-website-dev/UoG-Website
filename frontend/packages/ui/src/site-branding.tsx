"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { EMPTY_SITE, publicLogoSource as getPublicLogoSource } from "./public-site";
import type { PublicSiteContext } from "./public-site";
export { publicLogoSource } from "./public-site";

const PublicSiteBrandingContext = createContext<PublicSiteContext>(EMPTY_SITE);

export function PublicSiteBrandingProvider({ site, children }: { site: PublicSiteContext; children: ReactNode }) {
  return <PublicSiteBrandingContext.Provider value={site}>{children}</PublicSiteBrandingContext.Provider>;
}

export function usePublicSiteBranding(): PublicSiteContext {
  return useContext(PublicSiteBrandingContext);
}

/** Responsive, Site-bound logo with a approved institutional artwork fallback and no broken-image state. */
export function SiteBrandingMark({ site, size = 56, width = size }: { site: PublicSiteContext; size?: number; width?: number }) {
  const source = getPublicLogoSource(site);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [site]);
  const dimensions = size;


  return (
    <Box
      component="img"
      data-site-branding-mark=""
      src={source && !failed ? source : "/brand/uog-primary.png"}
      alt={`${site.displayName || "University of Gondar"} logo${!source || failed ? " fallback" : ""}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      sx={{
        width: Math.max(80, width),
        minWidth: 80,
        height: dimensions,
        m: `${Math.min(dimensions, Math.max(80, width) * 469 / 713) / 2}px`,
        flex: "0 0 auto",
        objectFit: "contain",
        bgcolor: "transparent",
        border: 0,
        borderRadius: 0,
        boxSizing: "border-box",
      }}
    />
  );
}

/** Same gold accent and hover motion used by Events, UoGPay and UoGGebeya titles. */
export const siteBrandQuoteSx = {
  display: "inline-flex",
  alignItems: "flex-start",
  gap: 0.75,
  mt: 0.25,
  maxWidth: "100%",
  lineHeight: 1.2,
  opacity: 0.92,
  transition: "opacity .3s ease",
  "&::before": {
    content: '""',
    width: 18,
    height: 2,
    mt: "0.45em",
    borderRadius: 2,
    bgcolor: "#ffce54",
    flex: "0 0 auto",
    transition: "width .3s ease",
  },
  "a:hover &, a:focus-visible &, &:hover": { opacity: 1 },
  "a:hover &::before, a:focus-visible &::before, &:hover::before": { width: 28 },
  "@media (prefers-reduced-motion: reduce)": {
    transition: "none",
    "&::before": { transition: "none" },
    "a:hover &::before, a:focus-visible &::before, &:hover::before": { width: 18 },
  },
} as const;

export function SiteBrandingLockup({
  site,
  compact = false,
  inverse = false,
  quote = "",
}: {
  site: PublicSiteContext;
  compact?: boolean;
  inverse?: boolean;
  quote?: string;
}) {
  return (
    <Box
      component="div"
      role="group"
      aria-label={`${site.displayName} Site branding`}
      data-site-branding={site.code ?? "university"}
      sx={{ display: "inline-flex", alignItems: "center", gap: 0, flex: "1 1 auto", minWidth: 0, maxWidth: "100%" }}
    >
      <SiteBrandingMark site={site} size={compact ? 54 : 75} width={compact ? 80 : 100} />
      <Box component="span" sx={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <Typography
          component="span"
          data-site-branding-name=""
          variant={compact ? "subtitle2" : "subtitle1"}
          sx={{
            whiteSpace: "normal",
            overflowWrap: "anywhere",
            fontWeight: 700,
            color: inverse ? "primary.contrastText" : "text.primary",
          }}
        >
          {site.displayName}
        </Typography>
        {quote.trim() ? (
          <Typography
            component="span"
            data-site-branding-quote=""
            variant="caption"
            sx={{ ...siteBrandQuoteSx, fontStyle: "italic", color: inverse ? "primary.contrastText" : "text.secondary" }}
          >
            {quote}
          </Typography>
        ) : null}
      </Box>
    </Box>
  );
}
