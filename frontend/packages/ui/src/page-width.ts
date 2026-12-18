/**
 * One safe content width and gutter rule per Page.
 *
 * The Visual Builder canvas and the public renderer must resolve the same
 * width, the same horizontal gutter and the same bleed decision, so this
 * module is the single source of truth for both surfaces.
 *
 * - `standard` (the default) caps content at 1120 px (same column as posts and
 *   the title banner). Compact / wide / extra-wide use 960 / 1280 / 1440 px.
 *   `full` uses all available width.
 * - Bleed is an explicit, separate setting (`settings.bleed === true`) and is
 *   the only thing that removes the minimum safe gutter.
 * - Missing, unknown or invalid width values fall back to the safe default.
 * - Legacy tokens `reading` (880) and pre-rename `wide` (1120) are normalised
 *   to `compact` / `standard` before validation so older drafts still open.
 */
/** Minimum horizontal inset every Page keeps unless it explicitly bleeds. */
export const PAGE_SAFE_GUTTER_PX = 24;

/** Shared public column for pages, posts, and ContentBanner title/body. */
export const PUBLIC_CONTENT_MAX_WIDTH = 1120;

/** Header / footer / mega-menu chrome column — aligned with Wide content (1280). */
export const PUBLIC_CHROME_MAX_WIDTH = 1280;

export const PAGE_CONTENT_WIDTHS = {
  compact: 960,
  standard: PUBLIC_CONTENT_MAX_WIDTH,
  wide: 1280,
  extra_wide: 1440,
  full: "100%",
} as const;

export type PageWidthToken = keyof typeof PAGE_CONTENT_WIDTHS;

export const DEFAULT_PAGE_WIDTH: PageWidthToken = "standard";

/** Builder menu order and labels for Page settings and section presentation. */
export const PAGE_CONTENT_WIDTH_OPTIONS: { value: PageWidthToken; label: string }[] = [
  { value: "compact", label: "Compact · 960px" },
  { value: "standard", label: "Standard · 1120px" },
  { value: "wide", label: "Wide · 1280px" },
  { value: "extra_wide", label: "Extra Wide · 1440px" },
  { value: "full", label: "Full Width · 100%" },
];

/** Builder path that owns the width field. */
export const PAGE_WIDTH_ERROR_PATH = "metadata.visual_layout.settings.content_width";
/** Builder path that owns the explicit bleed setting. */
export const PAGE_BLEED_ERROR_PATH = "metadata.visual_layout.settings.bleed";

export interface PageWidthResolution {
  /** Width token after the safe fallback. */
  width: PageWidthToken;
  /** CSS max-width for the Page content column. */
  maxWidth: (typeof PAGE_CONTENT_WIDTHS)[PageWidthToken];
  /** Horizontal inset in pixels; 0 only for an explicit bleed. */
  gutter: number;
  /** True only when `settings.bleed` is literally `true`. */
  bleed: boolean;
  /** Human label shared by the builder control and documentation. */
  label: string;
  /** Warning shown while bleed is enabled; empty otherwise. */
  warning: string;
}

const BLEED_WARNING =
  "Bleed removes the 24 px safe gutter, so text and media can touch the viewport edge. Use it only for decorative full-width bands and check narrow screens.";

const LEGACY_WIDTHS: Record<string, PageWidthToken> = {
  // Former Reading (880) → nearest approved compact column.
  reading: "compact",
};

function isWidthToken(value: unknown): value is PageWidthToken {
  return (
    value === "compact"
    || value === "standard"
    || value === "wide"
    || value === "extra_wide"
    || value === "full"
  );
}

/** Map a stored token (including legacy aliases) to an approved width. */
export function normalizePageWidthToken(value: unknown): PageWidthToken {
  if (isWidthToken(value)) return value;
  if (typeof value === "string" && value in LEGACY_WIDTHS) return LEGACY_WIDTHS[value]!;
  return DEFAULT_PAGE_WIDTH;
}

/**
 * Section / widget Presentation `content_width` styles.
 * The visual layout root is not capped by the article column, so wide / full
 * tokens can grow past the Page default when authored on a widget or row.
 */
export function contentWidthStyle(token: unknown): Record<string, string | number> {
  const width = normalizePageWidthToken(token);
  return {
    width: "100%",
    maxWidth: PAGE_CONTENT_WIDTHS[width],
    marginLeft: "auto",
    marginRight: "auto",
  };
}

function labelFor(width: PageWidthToken): string {
  return PAGE_CONTENT_WIDTH_OPTIONS.find((option) => option.value === width)?.label
    ?? "Standard · 1120px";
}

/** Resolve stored settings, tolerating absent or invalid values. */
export function resolvePageWidth(
  settings?: { content_width?: unknown; bleed?: unknown } | null,
): PageWidthResolution {
  const width = normalizePageWidthToken(settings?.content_width);
  const bleed = settings?.bleed === true;
  return {
    width,
    maxWidth: bleed ? "100%" : PAGE_CONTENT_WIDTHS[width],
    gutter: bleed ? 0 : PAGE_SAFE_GUTTER_PX,
    bleed,
    label: labelFor(width),
    warning: bleed ? BLEED_WARNING : "",
  };
}

/**
 * Normalise only the page-width settings before a public document is
 * validated, so an unknown width token or a non-boolean bleed value falls back
 * to the safe default instead of making the whole Page unavailable.
 * Nothing else in the layout is rewritten.
 */
export function withSafePageWidth(layout: unknown): unknown {
  if (!layout || typeof layout !== "object" || Array.isArray(layout)) return layout;
  const doc = layout as { settings?: unknown; rows?: unknown };
  let changed = false;
  let settings = doc.settings && typeof doc.settings === "object" && !Array.isArray(doc.settings)
    ? { ...(doc.settings as Record<string, unknown>) }
    : null;
  if (settings) {
    if ("content_width" in settings) {
      const next = normalizePageWidthToken(settings.content_width);
      if (settings.content_width !== next) {
        settings.content_width = next;
        changed = true;
      }
    }
    if ("bleed" in settings && typeof settings.bleed !== "boolean") {
      delete settings.bleed;
      changed = true;
    }
  }
  // Section / widget presentation may still carry the retired reading token.
  const rows = rewriteRowWidths(doc.rows);
  if (rows !== doc.rows) changed = true;
  if (!changed) return layout;
  return {
    ...doc,
    ...(settings ? { settings } : {}),
    ...(rows !== undefined ? { rows } : {}),
  };
}

function rewriteRowWidths(rows: unknown): unknown {
  if (!Array.isArray(rows)) return rows;
  let changed = false;
  const next = rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return row;
    const record = row as Record<string, unknown>;
    let style = record.style;
    if (style && typeof style === "object" && !Array.isArray(style)) {
      const styleRecord = { ...(style as Record<string, unknown>) };
      if ("content_width" in styleRecord) {
        const width = normalizePageWidthToken(styleRecord.content_width);
        if (styleRecord.content_width !== width) {
          styleRecord.content_width = width;
          style = styleRecord;
          changed = true;
        }
      }
    }
    return style === record.style ? row : { ...record, style };
  });
  return changed ? next : rows;
}
