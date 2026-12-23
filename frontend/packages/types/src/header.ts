/**
 * Header presentation is Site-owned; header and utility navigation stay in the
 * existing published menu locations. No HTML, CSS or JavaScript is accepted.
 */
export type SiteHeaderVariant = "standard" | "centered" | "compact";
export type SiteHeaderUnderline = "none" | "thin" | "medium" | "thick" | "bar";
export type SiteHeaderUnderlineStyle = "solid" | "double" | "gradient";

export interface SiteHeaderSettings {
  /** Approved header layout variant. Defaults to standard. */
  variant?: SiteHeaderVariant;
  /** Destination for the logo and Site display name. Same-site path or http(s). */
  brand_href: string;
  /** Search is additionally hidden when neither PAGES nor POSTS is enabled. */
  search_enabled: boolean;
  /** Keep the header visible while the page scrolls. */
  sticky: boolean;
  /** Optional plain-text quote displayed beneath the Site name. */
  brand_quote: string;
  cta_label: string;
  cta_url: string;
  language_switcher: boolean;
  /** Optional header background; blank inherits theme primary.dark. */
  background_color: string;
  /** Optional accent / underline colour; blank inherits theme secondary. */
  accent_color: string;
  /** Professional underline decorator weight under the header. */
  accent_underline: SiteHeaderUnderline;
  /** Underline treatment: solid line, double rule, or soft gradient fade. */
  accent_underline_style: SiteHeaderUnderlineStyle;
}

const HEX_COLOUR = /^#[0-9A-Fa-f]{6}$/;

export function defaultSiteHeader(): SiteHeaderSettings {
  return {
    variant: "standard",
    brand_href: "/",
    search_enabled: true,
    sticky: false,
    brand_quote: "",
    cta_label: "",
    cta_url: "",
    language_switcher: false,
    background_color: "",
    accent_color: "",
    accent_underline: "medium",
    accent_underline_style: "solid",
  };
}

const SITE_PATH = /^\/(?:[a-z0-9][a-z0-9-]{0,63}(?:\/[a-z0-9][a-z0-9-]{0,63})*)?$/;

/** Same allowlist as the backend: a same-site path or an absolute http(s) URL. */
export function safeHeaderHref(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 2048) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return null;
  if (value.startsWith("/")) return SITE_PATH.test(value) ? value : null;
  if (/%[0-9a-f]{2}/i.test(value) && /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c|25)/i.test(value)) return null;
  if (/%(?![0-9a-f]{2})/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    return url.protocol === "http:" || url.protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

/** Parse a stored or public payload, falling back to the safe defaults. */
export function headerSettingsFrom(value: unknown): SiteHeaderSettings {
  const result = defaultSiteHeader();
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const row = value as Record<string, unknown>;
  const brand = safeHeaderHref(row.brand_href);
  if (brand) result.brand_href = brand;
  if (typeof row.variant === "string" && ["standard", "centered", "compact"].includes(row.variant)) {
    result.variant = row.variant as SiteHeaderVariant;
  }
  for (const key of ["search_enabled", "sticky", "language_switcher"] as const) {
    if (typeof row[key] === "boolean") result[key] = row[key];
  }
  if (typeof row.brand_quote === "string" && row.brand_quote.length <= 280) {
    result.brand_quote = row.brand_quote;
  }
  if (typeof row.cta_label === "string" && row.cta_label.length <= 120) {
    result.cta_label = row.cta_label;
  }
  result.cta_url = safeHeaderHref(row.cta_url) ?? "";
  if (!result.cta_url) result.cta_label = "";
  for (const key of ["background_color", "accent_color"] as const) {
    const colour = row[key];
    if (typeof colour === "string" && (colour === "" || HEX_COLOUR.test(colour))) {
      result[key] = colour ? colour.toUpperCase() : "";
    }
  }
  if (
    typeof row.accent_underline === "string"
    && ["none", "thin", "medium", "thick", "bar"].includes(row.accent_underline)
  ) {
    result.accent_underline = row.accent_underline as SiteHeaderUnderline;
  }
  if (
    typeof row.accent_underline_style === "string"
    && ["solid", "double", "gradient"].includes(row.accent_underline_style)
  ) {
    result.accent_underline_style = row.accent_underline_style as SiteHeaderUnderlineStyle;
  }
  return result;
}
