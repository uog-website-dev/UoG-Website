"use client";
/**
 * The single public/preview header. The builder preview and the published Site
 * render the same component so width, search visibility, menus, the call to
 * action and sticky behaviour cannot drift.
 *
 * Navigation is never stored here: it comes from the Site's published `header`
 * and `secondary` menu locations.
 */
import { chromeContrast } from "./chrome-contrast";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Link from "@mui/material/Link";
import { headerSettingsFrom } from "@uog/types";
import type { SiteHeaderSettings } from "@uog/types";
import type { PublicSiteContext } from "./public-site";
import { SiteBrandingLockup, siteBrandQuoteSx } from "./site-branding";
import { PublicSiteSearch } from "./public-site-search";
import { SiteNavigation, safeMenuHref } from "./site-navigation";
import type { PublicMenuNode } from "./site-navigation";
import { PUBLIC_CHROME_MAX_WIDTH } from "./page-width";

const focus = { "&:focus-visible": { outline: "3px solid", outlineColor: "secondary.main", outlineOffset: 3 } };

/** Primary nav chrome — 1280 so menu items align with Wide page content. */
const headerColumnSx = {
  maxWidth: PUBLIC_CHROME_MAX_WIDTH,
  width: "100%",
  px: { xs: 2, sm: 3, md: 4 },
} as const;

/** Preview links must resolve on the public origin; published links stay relative. */
function destination(value: string, origin?: string, preview = false): string | null {
  const href = safeMenuHref(value);
  if (!href) return null;
  if (!preview) return href;
  if (href.startsWith("/") && !origin) return null;
  if (href.startsWith("/") && origin) {
    try {
      return new URL(href, origin).toString();
    } catch {
      return null;
    }
  }
  return href;
}

export interface PublicSiteHeaderProps {
  site: PublicSiteContext;
  headerItems?: PublicMenuNode[];
  utilityItems?: PublicMenuNode[];
  settings?: SiteHeaderSettings;
  siteOrigin?: string;
  /** Stable path from the router so SSR and client agree on aria-current. */
  currentPath?: string;
  preview?: boolean;
  /** Private-media logo used only by the builder preview. */
  previewLogo?: { assetId: string; mediaBase: string } | null;
}

export function PublicSiteHeader({
  site,
  headerItems = [],
  utilityItems = [],
  settings = site.header,
  siteOrigin,
  currentPath,
  preview = false,
  previewLogo = null,
}: PublicSiteHeaderProps) {
  const config = headerSettingsFrom(settings);
  const brand = destination(config.brand_href, siteOrigin, preview) ?? (preview ? undefined : "/");
  const variant = config.variant ?? "standard";
  const compact = variant === "compact";
  const centered = variant === "centered";
  const languages = Array.isArray(site.languages) ? site.languages : [];
  const showLanguageSwitcher = Boolean(config.language_switcher && languages.length > 1);
  const searchVisible = config.search_enabled && (site.modules.pages || site.modules.posts);
  // `config.language_switcher` is persisted and validated, but this platform
  // has no locale-prefixed public routes yet, so there is nothing to switch to
  // and no placeholder control is rendered.
  void config.language_switcher;
  const cta = config.cta_url && config.cta_label.trim()
    ? destination(config.cta_url, siteOrigin, preview)
    : null;
  const privateLogo = preview && previewLogo
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(previewLogo.assetId)
    && new RegExp(`^/(?:[A-Za-z0-9_-]+/)*sites/${site.id}/media$`).test(previewLogo.mediaBase)
    ? `${previewLogo.mediaBase}/${previewLogo.assetId}/image?variant=thumbnail`
    : null;

  const underline = config.accent_underline ?? "medium";
  const contrast = chromeContrast(config.background_color);
  const underlineStyle = config.accent_underline_style ?? "solid";
  const underlineColor = config.accent_color || undefined;
  const underlineThickness = ({ none: 0, thin: 1, medium: 2, thick: 4, bar: 6 } as const)[underline];
  const underlineSx =
    underline === "none"
      ? { borderBottom: "none" }
      : underlineStyle === "double"
        ? {
            borderBottom: `${Math.max(underlineThickness, 3)}px double`,
            borderColor: underlineColor || "secondary.main",
          }
        : underlineStyle === "gradient"
          ? {
              borderBottom: "none",
              position: "relative" as const,
              "&::after": {
                content: '""',
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                height: underlineThickness,
                background: underlineColor
                  ? `linear-gradient(90deg, transparent 0%, ${underlineColor} 18%, ${underlineColor} 82%, transparent 100%)`
                  : "linear-gradient(90deg, transparent 0%, var(--mui-palette-secondary-main, #E57373) 18%, var(--mui-palette-secondary-main, #E57373) 82%, transparent 100%)",
                pointerEvents: "none",
              },
            }
          : {
              borderBottom: `${underlineThickness}px solid`,
              borderColor: underlineColor || "secondary.main",
            };

  return (
    <Box
      component="header"
      data-site-header={site.id ?? "unresolved"}
      data-site-header-variant={variant}
      data-site-header-sticky={config.sticky ? "true" : undefined}
      data-header-underline={underline}
      data-header-underline-style={underlineStyle}
      sx={{
        bgcolor: config.background_color || "primary.dark",
        color: contrast?.color ?? "#ffffff",
        ...(contrast ? { "&&& :focus-visible": { outlineColor: "currentColor" } } : {}),
        ...(config.sticky ? { position: "sticky", top: 0, zIndex: 1200 } : {}),
        "& [data-nav-trigger]:hover, & [data-nav-trigger][aria-expanded=true]": { bgcolor: contrast?.hover ?? "rgba(255,255,255,.12)" },
        ...underlineSx,
        overflowWrap: "anywhere",
        pt: "env(safe-area-inset-top)",
      }}
    >
      {utilityItems.length ? (
        <Container
          maxWidth={false}
          sx={{
            ...headerColumnSx,
            display: { xs: "none", lg: "flex" },
            justifyContent: "flex-end",
            borderBottom: "1px solid",
            borderColor: "rgba(255,255,255,.18)",
            minHeight: 36,
            "& nav": { px: 0, py: 0 },
            "& ul": { columnGap: 1.5 },
            "& a": { fontSize: ".8125rem", minHeight: 36, py: 0.5 },
          }}
        >
          <SiteNavigation items={utilityItems} label="Site utility" currentPath={currentPath} />
        </Container>
      ) : null}
      <Container maxWidth={false} data-mobile-header-row sx={{
        ...headerColumnSx,
        display: "flex",
        alignItems: "center",
        justifyContent: centered ? "center" : "space-between",
        flexDirection: centered ? "column" : "row",
        gap: { xs: 0.75, md: 1.5 },
        flexWrap: "nowrap",
        // Brand stays one line and keeps its natural width — no ellipsis, no wrap
        // (P4-F-CHROME-03: “University of G…” / stacked “University of Gondar”).
        "& [data-site-branding-name]": {
          fontSize: { xs: ".8125rem", md: "1.05rem" },
          letterSpacing: "-.015em",
          lineHeight: 1.2,
          whiteSpace: { xs: "normal", md: "nowrap" },
          color: "inherit",
          overflow: "visible",
          textOverflow: "clip",
          maxWidth: "none",
        },
        "& [data-site-branding-quote]": {
          color: "inherit",
          fontSize: { xs: ".5625rem", md: ".6875rem" },
          lineHeight: 1.2,
          overflowWrap: "anywhere",
          whiteSpace: "normal",
        },
        "& [data-site-branding-mark]": {
          width: { xs: 64, md: 76 },
          height: { xs: 44, md: 56 },
          fontSize: { xs: ".65rem", md: ".85rem" },
          flexShrink: 0,
        },
        minHeight: { xs: compact ? 52 : 56, md: compact ? 60 : 72 },
        py: { xs: 0.25, md: compact ? 0.5 : 0.75 },
        boxSizing: "border-box",
      }}>
        <Link
          href={brand ?? "/"}
          color="inherit"
          underline="none"
          target={preview ? "_blank" : undefined}
          rel={preview ? "noopener noreferrer" : undefined}
          sx={{
            minHeight: { xs: 40, md: 44 },
            // Natural one-line width; do not flex-shrink beside menus.
            flex: { xs: "1 1 240px", md: "0 1 auto", lg: "0 0 auto" },
            minWidth: 0,
            maxWidth: "100%",
            display: "inline-flex",
            alignItems: "center",
            gap: 1,
            ...focus,
          }}
        >
          {privateLogo ? (
            <Box
              component="img"
              data-site-branding-mark=""
              src={privateLogo}
              alt={`${site.displayName} logo`}
              sx={{ width: { xs: 64, md: 76 }, height: { xs: 44, md: 56 }, m: 0, objectFit: "contain", flex: "0 0 auto" }}
            />
          ) : (
            <SiteBrandingLockup site={site} inverse quote={config.brand_quote} compact />
          )}
          {privateLogo ? (
            <Box component="span" sx={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
              <Box component="span" data-site-branding-name="" sx={{ fontWeight: 700 }}>{site.displayName}</Box>
              {config.brand_quote.trim() ? <Box component="span" data-site-branding-quote="" sx={siteBrandQuoteSx}>{config.brand_quote}</Box> : null}
            </Box>
          ) : null}
        </Link>
        <Box sx={{ display: "flex", alignItems: "center", flexShrink: { xs: 0, lg: 1 }, minWidth: 0, ml: "auto", gap: { xs: 0.5, md: 1 } }}>
          <SiteNavigation items={headerItems} label="Site header" mobile currentPath={currentPath} drawerSections={[
            ...(utilityItems.length ? [{ label: "Site utility", items: utilityItems }] : []),
            ...(cta ? [{ label: "Quick links", items: [], action: { label: config.cta_label, href: cta } }] : []),
          ]} />
          {cta ? (
            <Button
              component="a"
              href={cta}
              target={preview ? "_blank" : undefined}
              rel={preview ? "noopener noreferrer" : undefined}
              sx={{ display: { xs: "none", md: "inline-flex" }, bgcolor: "secondary.main", color: "secondary.contrastText", fontWeight: 700, whiteSpace: "nowrap", "&:hover": { bgcolor: "secondary.dark" }, ...focus }}
            >
              {config.cta_label}
            </Button>
          ) : null}
          {showLanguageSwitcher ? (
            <Box component="select" aria-label="Language" defaultValue={languages[0]} onChange={(event) => { document.documentElement.lang = event.target.value; }} sx={{ minHeight: 44, border: 1, borderColor: "rgba(255,255,255,.35)", borderRadius: 1, bgcolor: "transparent", color: "inherit", px: 1 }}>
              {languages.map((language) => <option key={language} value={language}>{language}</option>)}
            </Box>
          ) : null}
          {searchVisible ? <PublicSiteSearch site={site} /> : null}
        </Box>
      </Container>
    </Box>
  );
}
