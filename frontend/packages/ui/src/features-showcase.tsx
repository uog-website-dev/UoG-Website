"use client";

/**
 * Feature / Content Showcase — extends the `features` widget for icon/image
 * card sections (Statistics / Numbers remains a separate presentation mode).
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ArrowOutwardRounded from "@mui/icons-material/ArrowOutwardRounded";
import MusicNoteOutlined from "@mui/icons-material/MusicNoteOutlined";
import SportsSoccerOutlined from "@mui/icons-material/SportsSoccerOutlined";
import PaletteOutlined from "@mui/icons-material/PaletteOutlined";
import People from "@mui/icons-material/PeopleOutline";
import Science from "@mui/icons-material/ScienceOutlined";
import Building from "@mui/icons-material/AccountBalanceOutlined";
import Globe from "@mui/icons-material/Public";
import type { WidgetPropsMap } from "@uog/types";
import { BlockView } from "./public-page";
import { HorizontalCards, containedImageHover } from "./horizontal-cards";
import { safeWidgetHref } from "./site-navigation";
import { icons } from "./utility-widgets";

type Config = WidgetPropsMap["features"];
type Item = Config["items"][number];

const symbols = {
  ...icons,
  people: People,
  research: Science,
  building: Building,
  globe: Globe,
  music: MusicNoteOutlined,
  sports: SportsSoccerOutlined,
  arts: PaletteOutlined,
} as const;

const presets = {
  light: { surface: "#f3f6fa", ink: "#102a43", muted: "#465867", accent: "#0A74FB", card: "#ffffff", iconBg: "#0A74FB", iconFg: "#ffffff" },
  mist: { surface: "#edf3f7", ink: "#102a43", muted: "#465867", accent: "#0A74FB", card: "#ffffff", iconBg: "#0A74FB", iconFg: "#ffffff" },
  forest: { surface: "#103b29", ink: "#ffffff", muted: "rgba(255,255,255,.78)", accent: "#f6d781", card: "rgba(255,255,255,.08)", iconBg: "#164b35", iconFg: "#ffffff" },
  navy: { surface: "#102a43", ink: "#ffffff", muted: "rgba(255,255,255,.78)", accent: "#f6d781", card: "rgba(255,255,255,.08)", iconBg: "#164b6b", iconFg: "#ffffff" },
  gold: { surface: "#faedc8", ink: "#102a43", muted: "#465867", accent: "#103b29", card: "#ffffff", iconBg: "#102a43", iconFg: "#f6d781" },
  dark: { surface: "#192532", ink: "#ffffff", muted: "rgba(255,255,255,.78)", accent: "#ffffff", card: "rgba(255,255,255,.06)", iconBg: "#0A74FB", iconFg: "#ffffff" },
} as const;

const patterns = {
  none: "none",
  dots: "radial-gradient(currentColor 1px, transparent 1.5px)",
  diagonal: "repeating-linear-gradient(135deg,currentColor 0 1px,transparent 1px 12px)",
  grid: "linear-gradient(currentColor 1px,transparent 1px),linear-gradient(90deg,currentColor 1px,transparent 1px)",
};

const headingSizes = { sm: "1.25rem", md: "1.75rem", lg: "2.25rem", xl: "2.75rem" } as const;
const subtitleSizes = { sm: "0.95rem", md: "1.05rem", lg: "1.2rem" } as const;
const titleSizes = { sm: "1rem", md: "1.15rem", lg: "1.35rem" } as const;
const bodySizes = { sm: "0.875rem", md: "0.95rem", lg: "1.05rem" } as const;
const iconSizes = { sm: 22, md: 28, lg: 36, xl: 44 } as const;
const iconPads = { sm: 40, md: 56, lg: 72, xl: 88 } as const;
const underlineWidths = { xs: 40, sm: 56, md: 72, lg: 96 } as const;
const underlineThickness = { thin: 2, regular: 4, thick: 6 } as const;
const imageHeights = { sm: 120, md: 160, lg: 200, xl: 240 } as const;
const ratios: Record<NonNullable<Config["image_ratio"]>, string> = {
  "1:1": "1 / 1",
  "4:3": "4 / 3",
  "3:4": "3 / 4",
  "16:9": "16 / 9",
  original: "auto",
};

function underlineColour(token: NonNullable<Config["underline_color"]> | undefined, accent: string): string {
  if (!token) return accent;
  if (token.startsWith("#")) return token;
  return ({ gold: "#FBD632", brand: "#0A74FB", dark: "#102a43", white: "#ffffff" } as const)[token as "gold" | "brand" | "dark" | "white"] ?? accent;
}

function SectionHeader({ config, ink, muted, accent }: { config: Config; ink: string; muted: string; accent: string }) {
  const heading = config.heading?.trim();
  const subtitle = config.subtitle?.trim();
  const intro = config.intro?.trim();
  const sectionHref = config.section_href && safeWidgetHref(config.section_href);
  const sectionLabel = config.section_label?.trim();
  if (!heading && !subtitle && !intro && !(sectionHref && sectionLabel)) return null;
  const align = config.heading_align ?? "center";
  const gap = (config.header_gap ?? 16) / 8;
  return (
    <Box
      data-features-header=""
      sx={{
        display: "grid",
        gap,
        textAlign: align,
        justifyItems: align === "left" ? "start" : align === "right" ? "end" : "center",
        mb: 4,
        maxWidth: align === "center" ? "52rem" : "100%",
        mx: align === "center" ? "auto" : undefined,
      }}
    >
      {heading ? (
        <Typography
          component="h2"
          sx={{
            m: 0,
            color: config.heading_color ?? ink,
            fontSize: headingSizes[config.heading_size ?? "lg"],
            fontWeight: config.heading_weight ?? 700,
            lineHeight: 1.2,
            overflowWrap: "anywhere",
          }}
        >
          {heading}
        </Typography>
      ) : null}
      {config.underline === true && heading ? (
        <Box
          aria-hidden
          data-features-underline=""
          sx={{
            width: underlineWidths[config.underline_width ?? "md"],
            height: underlineThickness[config.underline_thickness ?? "regular"],
            borderRadius: 1,
            bgcolor: underlineColour(config.underline_color, accent === "#f6d781" ? "#FBD632" : accent),
          }}
        />
      ) : null}
      {subtitle ? (
        <Typography
          sx={{
            m: 0,
            color: config.subtitle_color ?? muted,
            fontSize: subtitleSizes[config.subtitle_size ?? "md"],
            fontWeight: config.subtitle_weight ?? 400,
            lineHeight: 1.65,
            overflowWrap: "anywhere",
          }}
        >
          {subtitle}
        </Typography>
      ) : null}
      {intro ? (
        <Typography sx={{ m: 0, color: muted, fontSize: bodySizes.md, lineHeight: 1.7, overflowWrap: "anywhere" }}>
          {intro}
        </Typography>
      ) : null}
      {sectionHref && sectionLabel ? (
        <Button
          component="a"
          href={sectionHref}
          endIcon={<ArrowOutwardRounded sx={{ fontSize: 16 }} />}
          sx={{ mt: 0.5, textTransform: "none", fontWeight: 700, minHeight: 40, color: ink }}
        >
          {sectionLabel}
        </Button>
      ) : null}
    </Box>
  );
}

function FeatureIcon({ item, config, palette }: { item: Item; config: Config; palette: (typeof presets)[keyof typeof presets] }) {
  const Icon = item.icon ? symbols[item.icon as keyof typeof symbols] : null;
  if (!Icon) return null;
  const shape = config.icon_shape ?? "circle";
  const size = iconSizes[config.icon_size ?? "lg"];
  const pad = iconPads[config.icon_background_size ?? config.icon_size ?? "lg"];
  const bg = config.icon_background ?? palette.iconBg;
  const color = config.icon_color ?? palette.iconFg;
  if (shape === "none") {
    return <Icon aria-hidden data-features-icon="" sx={{ fontSize: size, color: config.icon_color ?? palette.accent }} />;
  }
  return (
    <Box
      aria-hidden
      data-features-icon=""
      sx={{
        width: pad,
        height: pad,
        display: "grid",
        placeItems: "center",
        borderRadius: shape === "circle" ? "50%" : 2,
        bgcolor: bg,
        color,
        flexShrink: 0,
        border: config.icon_border ? "2px solid currentColor" : undefined,
        borderColor: config.icon_border ? color : undefined,
      }}
    >
      <Icon sx={{ fontSize: size }} />
    </Box>
  );
}

function FeatureImage({
  item,
  siteId,
  config,
}: {
  item: Item;
  siteId: number | null;
  config: Config;
}) {
  if (!item.asset_id) return null;
  const shape = config.image_shape ?? "rounded";
  const ratio = config.image_ratio ?? "4:3";
  const fit = config.image_fit ?? "cover";
  const height = imageHeights[config.image_size ?? "md"];
  const radius = shape === "circle" ? "50%" : shape === "rounded" ? 2 : 0;
  const hover = config.image_hover === "zoom";
  return (
    <Box
      data-features-image=""
      sx={{
        width: shape === "circle" ? height : "100%",
        maxWidth: "100%",
        mx: shape === "circle" ? "auto" : undefined,
        aspectRatio: ratios[ratio],
        height: ratio === "original" ? height : undefined,
        minHeight: ratio === "original" ? height : undefined,
        borderRadius: radius,
        overflow: "hidden",
        flexShrink: 0,
        ...(hover ? containedImageHover : {}),
        "& figure,& picture": { m: 0, display: "block", height: "100%", width: "100%" },
        "& img": {
          display: "block",
          width: "100%",
          height: "100%",
          objectFit: fit,
        },
      }}
    >
      {siteId === null ? (
        <Box role="img" aria-label={item.alt || item.title} sx={{ height: "100%", minHeight: height, bgcolor: "action.hover" }} />
      ) : (
        <BlockView block={{ type: "image", ref: `sites/${siteId}/assets/${item.asset_id}`, alt: item.alt || item.title }} siteId={siteId} />
      )}
    </Box>
  );
}

function FeatureCta({ item, config, ink, centered }: { item: Item; config: Config; ink: string; centered?: boolean }) {
  if (config.show_cta === false) return null;
  const href = item.href && safeWidgetHref(item.href);
  const label = item.label?.trim();
  if (!href || !label) return null;
  const style = config.cta_style ?? "outline";
  return (
    <Button
      component="a"
      href={href}
      target={item.new_tab ? "_blank" : undefined}
      rel={item.new_tab ? "noopener noreferrer" : undefined}
      variant={style === "solid" ? "contained" : style === "outline" ? "outlined" : "text"}
      endIcon={<ArrowOutwardRounded sx={{ fontSize: 16 }} />}
      sx={{
        mt: 0.5,
        alignSelf: centered ? "center" : "flex-start",
        textTransform: "none",
        fontWeight: 600,
        minHeight: 40,
        color: style === "solid" ? undefined : ink,
        borderColor: style === "outline" ? "currentColor" : undefined,
        "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 3 },
      }}
    >
      {label}
    </Button>
  );
}

function FeatureCard({
  item,
  config,
  siteId,
  palette,
}: {
  item: Item;
  config: Config;
  siteId: number | null;
  palette: (typeof presets)[keyof typeof presets];
}) {
  const design = config.design ?? (config.presentation === "plain" ? "minimal" : "icon");
  const horizontal = design === "horizontal";
  const strip = design === "strip";
  const centered = design === "icon" || design === "image" || design === "vertical" || strip;
  const mode = item.media_mode ?? "auto";
  const showImage = Boolean(item.asset_id) && mode !== "none" && mode !== "icon";
  const showIcon = Boolean(item.icon) && mode !== "none" && (!showImage || mode === "both");
  const cardLink = !item.label && item.href ? safeWidgetHref(item.href) : null;
  const media = showImage || showIcon ? (
    <Box sx={{display:"grid", minWidth:0, width:horizontal ? "32%" : "100%", gap:1,
              justifyItems:centered ? "center" : "start", "& [data-features-image]":{maxWidth:"100%"}}}>
      {showImage && <Box sx={{width:"100%",minWidth:0}}><FeatureImage item={item} siteId={siteId} config={config} /></Box>}
      {showIcon && <FeatureIcon item={item} config={config} palette={palette} />}
    </Box>
  ) : null;
  const textBlock = (
    <Box
      sx={{
        display: "grid",
        gap: 1,
        minWidth: 0,
        textAlign: centered ? "center" : "left",
        justifyItems: centered ? "center" : "start",
        flex: 1,
        ...(design === "image" ? { p: (config.card_padding ?? 16) / 8, pt: 2 } : {}),
      }}
    >
      {item.category ? (
        <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: palette.accent }}>
          {item.category}
        </Typography>
      ) : null}
      <Typography
        component="h3"
        sx={{
          m: 0,
          color: config.label_color ?? palette.ink,
          fontSize: titleSizes[config.title_size ?? "md"],
          fontWeight: config.title_weight ?? 700,
          lineHeight: 1.3,
          overflowWrap: "anywhere",
        }}
      >
        {item.title}
      </Typography>
      {item.text ? (
        <Typography
          sx={{
            m: 0,
            color: palette.muted,
            fontSize: bodySizes[config.body_size ?? "md"],
            lineHeight: 1.65,
            whiteSpace: "pre-line",
            overflowWrap: "anywhere",
          }}
        >
          {item.text}
        </Typography>
      ) : null}
      <FeatureCta item={item} config={config} ink={palette.ink} centered={centered} />
    </Box>
  );

  return (
    <Box
      component={cardLink ? "a" : "article"}
      {...(cardLink
        ? {
            href: cardLink,
            target: item.new_tab ? "_blank" : undefined,
            rel: item.new_tab ? "noopener noreferrer" : undefined,
          }
        : {})}
      data-item-id={item.id}
      data-features-design={design}
      sx={{
        display: horizontal ? "flex" : "grid",
        flexDirection: horizontal ? (config.reverse ? "row-reverse" : "row") : undefined,
        alignItems: horizontal ? "flex-start" : centered ? "center" : undefined,
        justifyItems: centered && !horizontal ? "center" : undefined,
        textAlign: centered ? "center" : "left",
        gap: 2,
        minWidth: 0,
        height: "100%",
        textDecoration: "none",
        color: "inherit",
        bgcolor: config.card_background ?? (design === "minimal" ? "transparent" : palette.card),
        borderRadius: (config.card_radius ?? (design === "minimal" ? 0 : 12)) + "px",
        boxShadow: ({ none: 0, sm: 1, md: 3 } as const)[config.card_shadow ?? (design === "minimal" ? "none" : "sm")],
        p: design === "image" ? 0 : (config.card_padding ?? 16) / 8,
        overflow: design === "image" ? "hidden" : undefined,
        ...(strip ? {
          borderTop:"4px solid #f5c545",
          bgcolor:config.card_background ?? "rgba(6,46,82,.92)",
          borderRadius:(config.card_radius ?? 0)+"px",
          alignContent:"center",gap:1,
          "& a:not(.MuiButton-contained)":{color:"#ffda70"},
          "&:focus-within":{outline:"3px solid #f5c545",outlineOffset:"-4px"},
        } : {}),
        ...(design === "image" ? { "& [data-features-image]": { borderRadius: 0 } } : {}),
        transition: "transform 220ms ease, box-shadow 220ms ease",
        ...(design === "minimal"
          ? {}
          : {
              "@media (hover:hover) and (pointer:fine) and (prefers-reduced-motion: no-preference)": {
                "&:hover": { transform: "translateY(-3px)", boxShadow: 4 },
              },
            }),
        "@media (prefers-reduced-motion: reduce)": { transition: "none" },
        "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 3 },
      }}
    >
      {media}
      {textBlock}
    </Box>
  );
}

function PartnersFocusCarousel({
  config,
  siteId,
  width,
  palette,
}: {
  config: Config;
  siteId: number | null;
  width: number;
  palette: (typeof presets)[keyof typeof presets];
}) {
  const items = useMemo(() => (config.items ?? []).filter((item) => item.enabled !== false), [config.items]);
  // Centre the middle partner on first paint so a five-logo focus ring matches AAU.
  const [index, setIndex] = useState(() => Math.floor(((config.items ?? []).filter((item) => item.enabled !== false).length || 1) / 2));
  const autoplay = config.autoplay_seconds ?? 0;
  const loop = config.loop !== false;
  const ink = config.label_color ?? palette.ink;
  const muted = palette.muted;
  const windowSize = width < 640 ? 3 : 5;
  const active = items.length ? items[Math.min(index, items.length - 1)] : undefined;

  useEffect(() => {
    if (index >= items.length) setIndex(0);
  }, [index, items.length]);

  useEffect(() => {
    if (autoplay <= 0 || items.length < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      setIndex((current) => (loop ? (current + 1) % items.length : Math.min(items.length - 1, current + 1)));
    }, autoplay * 1000);
    return () => window.clearInterval(id);
  }, [autoplay, items.length, loop]);

  const go = (next: number) => {
    if (!items.length) return;
    if (loop) {
      setIndex((next + items.length) % items.length);
      return;
    }
    setIndex(Math.max(0, Math.min(items.length - 1, next)));
  };

  const half = Math.floor(windowSize / 2);
  const slots = Array.from({ length: Math.min(windowSize, items.length) }, (_, offset) => {
    if (items.length <= windowSize) return offset;
    const raw = index - half + offset;
    return ((raw % items.length) + items.length) % items.length;
  });

  const sectionHref = config.section_href && safeWidgetHref(config.section_href);
  const sectionLabel = config.section_label?.trim() || "View all";

  return (
    <Box
      data-features-showcase=""
      data-features-design="partners"
      sx={{
        color: ink,
        bgcolor: config.background_color ?? palette.surface,
        // Narrow columns cannot afford the authored desktop padding around the logo row.
        padding: (width < 640 ? Math.min(config.padding ?? 48, 16) : config.padding ?? 48) + "px",
        borderRadius: (config.radius ?? 0) + "px",
        textAlign: "center",
        minWidth: 0,
      }}
    >
      <SectionHeader config={{ ...config, section_label: undefined, section_href: undefined }} ink={ink} muted={muted} accent={palette.accent} />
      {!items.length ? (
        <Typography role="status">No partners to show yet.</Typography>
      ) : (
        <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 3, justifyItems: "center" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: width < 420 ? 0.5 : { xs: 1, md: 2 }, width: "min(100%, 56rem)", minWidth: 0, justifyContent: "center" }}>
            {(config.show_arrows ?? true) ? (
              <Button
                type="button"
                aria-label="Previous partner"
                onClick={() => go(index - 1)}
                disabled={!loop && index === 0}
                sx={{ minWidth: 44, minHeight: 44, color: ink, fontSize: "1.5rem", lineHeight: 1, "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
              >
                ‹
              </Button>
            ) : null}
            <Box
              role="list"
              aria-label={config.heading?.trim() || "Featured partners"}
              sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: width < 420 ? 1 : { xs: 1.5, md: 3 }, flex: 1, minWidth: 0, overflow: "hidden", py: 1 }}
            >
              {slots.map((itemIndex, slot) => {
                const item = items[itemIndex];
                if (!item) return null;
                const selected = itemIndex === index;
                const distance = Math.abs(slot - Math.floor(slots.length / 2));
                const scale = width < 420 ? [76, 56, 44] : width < 640 ? [96, 72, 56] : [128, 96, 72];
                const size = selected ? scale[0] : distance === 1 ? scale[1] : scale[2];
                const href = item.href && safeWidgetHref(item.href);
                return (
                  <Box
                    key={`${item.id}-${slot}`}
                    role="listitem"
                    component={href && selected ? "a" : "button"}
                    {...(href && selected ? {} : { type: "button" as const })}
                    href={href && selected ? href : undefined}
                    target={href && selected && item.new_tab ? "_blank" : undefined}
                    rel={href && selected && item.new_tab ? "noopener noreferrer" : undefined}
                    aria-current={selected ? "true" : undefined}
                    aria-label={item.title}
                    onClick={(event: React.MouseEvent<HTMLElement>) => {
                      if (!selected) {
                        event.preventDefault();
                        setIndex(itemIndex);
                      }
                    }}
                    sx={{
                      appearance: "none",
                      border: selected ? "3px solid #ffffff" : "1px solid rgba(16,42,67,.08)",
                      p: 0,
                      m: 0,
                      cursor: "pointer",
                      color: "inherit",
                      textDecoration: "none",
                      width: size,
                      height: size,
                      borderRadius: "50%",
                      overflow: "hidden",
                      flexShrink: 0,
                      opacity: selected ? 1 : 0.55,
                      transform: selected ? "scale(1.05)" : "scale(1)",
                      transition: "transform 220ms ease, opacity 220ms ease, box-shadow 220ms ease, width 220ms ease, height 220ms ease",
                      boxShadow: selected ? "0 10px 28px rgba(16,42,67,.18)" : "none",
                      bgcolor: "#ffffff",
                      display: "grid",
                      placeItems: "center",
                      "& img": { width: "78%", height: "78%", objectFit: "contain", display: "block" },
                      "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 3 },
                      "@media (prefers-reduced-motion: reduce)": { transition: "none" },
                    }}
                  >
                    {item.asset_id && siteId !== null ? (
                      <BlockView block={{ type: "image", ref: `sites/${siteId}/assets/${item.asset_id}`, alt: item.alt || item.title }} siteId={siteId} />
                    ) : (
                      <Typography sx={{ fontSize: 12, px: 1 }}>{item.title.slice(0, 18)}</Typography>
                    )}
                  </Box>
                );
              })}
            </Box>
            {(config.show_arrows ?? true) ? (
              <Button
                type="button"
                aria-label="Next partner"
                onClick={() => go(index + 1)}
                disabled={!loop && index >= items.length - 1}
                sx={{ minWidth: 44, minHeight: 44, color: ink, fontSize: "1.5rem", lineHeight: 1, "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
              >
                ›
              </Button>
            ) : null}
          </Box>

          {active ? (
            <Box sx={{ maxWidth: "40rem", display: "grid", gap: 1.25, justifyItems: "center", px: 2 }}>
              <Typography component="h3" sx={{ m: 0, fontWeight: 750, fontSize: "clamp(1.15rem,2.2cqi,1.5rem)", color: ink }}>
                {active.title}
              </Typography>
              {active.text ? (
                <Typography sx={{ m: 0, lineHeight: 1.7, color: muted, fontSize: bodySizes[config.body_size ?? "md"] }}>
                  {active.text}
                </Typography>
              ) : null}
            </Box>
          ) : null}

          {sectionHref ? (
            <Button
              component="a"
              href={sectionHref}
              endIcon={<ArrowOutwardRounded sx={{ fontSize: 18 }} />}
              sx={{
                mt: 1,
                textTransform: "none",
                fontWeight: 700,
                color: ink,
                minHeight: 44,
                "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 },
              }}
            >
              {sectionLabel}
            </Button>
          ) : null}
        </Box>
      )}
    </Box>
  );
}

/** AAU-style campus explorer: caption + portrait coverflow with centre focus. */
function CampusesCoverflowCarousel({
  config,
  siteId,
  width,
  palette,
}: {
  config: Config;
  siteId: number | null;
  width: number;
  palette: (typeof presets)[keyof typeof presets];
}) {
  const items = useMemo(() => (config.items ?? []).filter((item) => item.enabled !== false), [config.items]);
  const [index, setIndex] = useState(0);
  const autoplay = config.autoplay_seconds ?? 0;
  const loop = config.loop !== false;
  const ink = config.label_color ?? palette.ink;
  const muted = palette.muted;
  const windowSize = width < 720 ? 3 : 5;
  const active = items.length ? items[Math.min(index, items.length - 1)] : undefined;
  const sectionHref = config.section_href && safeWidgetHref(config.section_href);
  const sectionLabel = config.section_label?.trim() || "Explore this campus";

  useEffect(() => {
    if (index >= items.length) setIndex(0);
  }, [index, items.length]);

  useEffect(() => {
    if (autoplay <= 0 || items.length < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      setIndex((current) => (loop ? (current + 1) % items.length : Math.min(items.length - 1, current + 1)));
    }, autoplay * 1000);
    return () => window.clearInterval(id);
  }, [autoplay, items.length, loop]);

  const go = (next: number) => {
    if (!items.length) return;
    if (loop) {
      setIndex((next + items.length) % items.length);
      return;
    }
    setIndex(Math.max(0, Math.min(items.length - 1, next)));
  };

  const half = Math.floor(windowSize / 2);
  const slots = Array.from({ length: Math.min(windowSize, items.length) }, (_, offset) => {
    if (items.length <= windowSize) return offset;
    const raw = index - half + offset;
    return ((raw % items.length) + items.length) % items.length;
  });

  return (
    <Box
      data-features-showcase=""
      data-features-design="campuses"
      sx={{
        color: ink,
        bgcolor: config.background_color ?? palette.surface,
        padding: (width < 640 ? Math.min(config.padding ?? 48, 16) : config.padding ?? 48) + "px",
        minWidth: 0,
        borderRadius: (config.radius ?? 0) + "px",
      }}
    >
      {config.heading?.trim() ? (
        <Typography
          component="h2"
          sx={{
            m: 0,
            mb: 3,
            textAlign: config.heading_align ?? "left",
            fontWeight: config.heading_weight ?? 700,
            fontSize: "clamp(1.35rem, 2.4cqi, 1.85rem)",
            color: config.heading_color ?? ink,
          }}
        >
          {config.heading}
        </Typography>
      ) : null}
      {!items.length ? (
        <Typography role="status">No campuses to show yet.</Typography>
      ) : (
        <Box
          sx={{
            display: "grid",
            gap: { xs: 3, md: 4 },
            gridTemplateColumns: { xs: "minmax(0,1fr)", md: "minmax(0,.9fr) minmax(0,1.3fr)" },
            alignItems: "center",
          }}
        >
          <Box sx={{ display: "grid", gap: 1.5, justifyItems: { xs: "center", md: "start" }, textAlign: { xs: "center", md: "left" } }}>
            {active ? (
              <>
                <Typography
                  component="h3"
                  sx={{
                    m: 0,
                    fontWeight: 800,
                    letterSpacing: ".04em",
                    textTransform: "uppercase",
                    color: config.number_color ?? "#E57373",
                    fontSize: "clamp(1.05rem, 2cqi, 1.35rem)",
                  }}
                >
                  {active.title}
                </Typography>
                {active.text ? (
                  <Typography sx={{ m: 0, lineHeight: 1.7, color: muted, maxWidth: "36rem", fontSize: bodySizes[config.body_size ?? "md"] }}>
                    {active.text}
                  </Typography>
                ) : null}
                {(active.href && safeWidgetHref(active.href)) || sectionHref ? (
                  <Button
                    component="a"
                    href={(active.href && safeWidgetHref(active.href)) || sectionHref || undefined}
                    target={active.new_tab ? "_blank" : undefined}
                    rel={active.new_tab ? "noopener noreferrer" : undefined}
                    endIcon={<ArrowOutwardRounded sx={{ fontSize: 18 }} />}
                    sx={{
                      mt: 1,
                      justifySelf: { xs: "center", md: "start" },
                      textTransform: "none",
                      fontWeight: 700,
                      color: ink,
                      border: "1px solid currentColor",
                      minHeight: 44,
                      px: 2,
                      "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 },
                    }}
                  >
                    {active.label?.trim() || sectionLabel}
                  </Button>
                ) : null}
              </>
            ) : null}
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", gap: { xs: 0.5, md: 1 }, minWidth: 0, justifyContent: "center" }}>
            {(config.show_arrows ?? true) ? (
              <Button
                type="button"
                aria-label="Previous campus"
                onClick={() => go(index - 1)}
                disabled={!loop && index === 0}
                sx={{ minWidth: 44, minHeight: 44, color: ink, fontSize: "1.5rem", lineHeight: 1, flexShrink: 0, "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
              >
                ‹
              </Button>
            ) : null}
            <Box
              role="list"
              aria-label={config.heading?.trim() || "Campuses"}
              sx={{
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "center",
                gap: width < 420 ? 0.5 : { xs: 1, md: 1.5 },
                flex: 1,
                minWidth: 0,
                minHeight: { xs: 220, md: 320 },
                // Side cards may peek past the edge on phones; never widen the page.
                overflow: "hidden",
                pt: 2.5,
                pb: 1,
                perspective: "900px",
              }}
            >
              {slots.map((itemIndex, slot) => {
                const item = items[itemIndex];
                if (!item) return null;
                const selected = itemIndex === index;
                const distance = slot - Math.floor(slots.length / 2);
                const abs = Math.abs(distance);
                const scale = width < 420 ? [104, 72, 56] : width < 720 ? [132, 96, 72] : [168, 120, 88];
                const cardWidth = selected ? scale[0] : abs === 1 ? scale[1] : scale[2];
                const cardHeight = Math.round(cardWidth * 1.35);
                return (
                  <Box
                    key={`${item.id}-${slot}`}
                    role="listitem"
                    component="button"
                    type="button"
                    aria-current={selected ? "true" : undefined}
                    aria-label={item.title}
                    onClick={() => setIndex(itemIndex)}
                    sx={{
                      appearance: "none",
                      border: selected ? "2px solid rgba(255,255,255,.92)" : "1px solid rgba(255,255,255,.2)",
                      p: 0,
                      m: 0,
                      cursor: "pointer",
                      width: cardWidth,
                      height: cardHeight,
                      borderRadius: 1.5,
                      overflow: "hidden",
                      flexShrink: 0,
                      opacity: selected ? 1 : 0.55,
                      transform: selected
                        ? "translateY(-12px) scale(1.06)"
                        : `translateY(${abs * 6}px) rotateY(${distance * -12}deg) scale(${1 - abs * 0.06})`,
                      transformOrigin: "center bottom",
                      transition: "transform 280ms ease, opacity 280ms ease, box-shadow 280ms ease, width 280ms ease, height 280ms ease",
                      boxShadow: selected ? "0 18px 40px rgba(0,0,0,.35)" : "0 8px 18px rgba(0,0,0,.2)",
                      bgcolor: "#0b1f33",
                      zIndex: selected ? 3 : 2 - abs,
                      "& img": { width: "100%", height: "100%", objectFit: "cover", display: "block" },
                      "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 3 },
                      "@media (prefers-reduced-motion: reduce)": { transition: "none", transform: selected ? "scale(1.04)" : "scale(1)" },
                    }}
                  >
                    {item.asset_id && siteId !== null ? (
                      <BlockView block={{ type: "image", ref: `sites/${siteId}/assets/${item.asset_id}`, alt: item.alt || item.title }} siteId={siteId} />
                    ) : (
                      <Typography sx={{ fontSize: 12, p: 1, color: "#fff" }}>{item.title}</Typography>
                    )}
                  </Box>
                );
              })}
            </Box>
            {(config.show_arrows ?? true) ? (
              <Button
                type="button"
                aria-label="Next campus"
                onClick={() => go(index + 1)}
                disabled={!loop && index >= items.length - 1}
                sx={{ minWidth: 44, minHeight: 44, color: ink, fontSize: "1.5rem", lineHeight: 1, flexShrink: 0, "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
              >
                ›
              </Button>
            ) : null}
          </Box>
        </Box>
      )}
    </Box>
  );
}

export function FeaturesShowcase({
  config,
  siteId,
  width,
  background,
}: {
  config: Config;
  siteId: number | null;
  width: number;
  background?: ReactNode;
}) {
  const palette = presets[config.design === "strip" || config.design === "campuses" ? "navy" : config.preset ?? "mist"];
  const design = config.design ?? (config.presentation === "plain" ? "minimal" : "icon");
  if (design === "partners") {
    return <PartnersFocusCarousel config={config} siteId={siteId} width={width} palette={palette} />;
  }
  if (design === "campuses") {
    return <CampusesCoverflowCarousel config={config} siteId={siteId} width={width} palette={palette} />;
  }
  // Separate component: switching design in the builder must not change this hook order.
  return <FeaturesCollection config={config} siteId={siteId} width={width} background={background} palette={palette} design={design} />;
}

function FeaturesCollection({
  config,
  siteId,
  width,
  background,
  palette,
  design,
}: {
  config: Config;
  siteId: number | null;
  width: number;
  background?: ReactNode;
  palette: (typeof presets)[keyof typeof presets];
  design: NonNullable<Config["design"]>;
}) {
  const display = config.display ?? "grid";
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const initialCount = config.initial_count && config.initial_count > 0 ? config.initial_count : 0;
  const [visible, setVisible] = useState(initialCount);
  // Follow the builder setting (and reset paging) when the initial count changes.
  useEffect(() => setVisible(initialCount), [initialCount]);

  const enabled = useMemo(
    () => (config.items ?? []).filter((item) => item.enabled !== false),
    [config.items],
  );

  const categories = useMemo(() => {
    const values = enabled.map((item) => item.category?.trim()).filter(Boolean) as string[];
    return [...new Set(values)];
  }, [enabled]);

  useEffect(() => {
    if (!config.search) setQuery("");
    if (!config.category_filter || (category && !categories.includes(category))) setCategory(null);
  }, [config.search, config.category_filter, categories, category]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enabled.filter((item) => {
      if (category && item.category?.trim() !== category) return false;
      if (!q) return true;
      return [item.title, item.text, item.category, item.label]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
  }, [enabled, query, category]);

  const items = visible > 0 ? filtered.slice(0, visible) : filtered;

  const columns = config.columns ?? (design === "icon" || design === "image" ? 4 : 3);
  const tablet = config.tablet_columns ?? Math.min(2, columns);
  const mobile = config.mobile_columns ?? 1;
  const count = width < 768 ? mobile : width < 1280 ? tablet : columns;
  const gap = config.spacing ?? 24;
  const carouselColumns =
    width < 768
      ? config.carousel_mobile ?? 1
      : width < 1280
        ? config.carousel_tablet ?? 2
        : config.carousel_desktop ?? Math.min(4, columns);

  const cards = items.map((item) => (
    <FeatureCard key={item.id} item={item} config={{ ...config, design }} siteId={siteId} palette={palette} />
  ));

  const body =
    display === "carousel" ? (
      <HorizontalCards
        label={config.heading?.trim() || "Feature showcase"}
        items={items.map((item, index) => ({ id: item.id, content: cards[index] }))}
        responsiveColumns
        columns={carouselColumns}
        autoplaySeconds={config.autoplay_seconds ?? 0}
        loop={config.loop ?? false}
        showArrows={config.show_arrows ?? true}
        showDots={config.show_dots ?? false}
        gap={gap}
      />
    ) : display === "list" ? (
      <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0, display: "grid", gap: gap + "px" }}>
        {items.map((item, index) => (
          <Box
            component="li"
            key={item.id}
            sx={{
              minWidth: 0,
              ...(config.dividers && index > 0
                ? { borderTop: "1px solid rgba(16,42,67,.18)", pt: Math.max(1, gap / 8) }
                : {}),
            }}
          >
            {cards[index]}
          </Box>
        ))}
      </Box>
    ) : (
      <Box
        component="ul"
        sx={{
          listStyle: "none",
          p: 0,
          m: 0,
          display: "grid",
          gridTemplateColumns: `repeat(${count},minmax(0,1fr))`,
          gap: gap + "px",
          alignItems: "stretch",
        }}
      >
        {items.map((item, index) => (
          <Box
            component="li"
            key={item.id}
            sx={{
              minWidth: 0,
              height: "100%",
              display: "flex",
              "& > *": { flex: 1 },
              ...(config.dividers && index % count !== 0
                ? {
                    position: "relative",
                    "&::before": {
                      content: '""',
                      position: "absolute",
                      left: -gap / 2,
                      top: "12%",
                      height: "76%",
                      width: "1px",
                      bgcolor: "currentColor",
                      opacity: 0.22,
                    },
                  }
                : {}),
            }}
          >
            {cards[index]}
          </Box>
        ))}
      </Box>
    );

  const surface = config.background_color ?? (design === "strip" ? "transparent" : palette.surface);
  return (
    <Box
      data-features-showcase=""
      data-features-design={design}
      data-features-display={display}
      data-features-columns={display === "carousel" ? carouselColumns : count}
      sx={{
        position: "relative",
        isolation: "isolate",
        overflow: "hidden",
        borderRadius: (config.radius ?? 0) + "px",
        color: config.label_color ?? palette.ink,
        bgcolor: surface,
        padding: (config.padding ?? (design === "strip" ? 0 : 48)) + "px",
        backgroundImage: config.gradient_end
          ? `linear-gradient(120deg,${surface},${config.gradient_end})`
          : undefined,
      }}
    >
      {background ? (
        <Box aria-hidden sx={{ position: "absolute", inset: 0, zIndex: -3, "& img": { width: "100%", height: "100%", objectFit: "cover" } }}>
          {background}
        </Box>
      ) : null}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          zIndex: -2,
          bgcolor: config.overlay_color ?? surface,
          opacity: (config.overlay_opacity ?? (background ? 82 : config.overlay_color ? 50 : 0)) / 100,
        }}
      />
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          zIndex: -1,
          opacity: 0.06,
          color: palette.ink,
          backgroundImage: patterns[config.pattern ?? "none"],
          backgroundSize: "18px 18px",
        }}
      />
      <SectionHeader config={config} ink={palette.ink} muted={palette.muted} accent={palette.accent} />

      {config.search ? (
        <TextField
          id={searchId}
          size="small"
          label="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          sx={{ mb: 2, maxWidth: 360, bgcolor: "background.paper", borderRadius: 1 }}
          inputProps={{ "aria-label": "Search feature items" }}
        />
      ) : null}

      {config.category_filter && categories.length > 0 ? (
        <Box role="group" aria-label="Filter by category" sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 2 }}>
          <Button
            type="button"
            size="small"
            variant={category === null ? "contained" : "outlined"}
            onClick={() => setCategory(null)}
            sx={{ textTransform: "none", minHeight: 36 }}
          >
            All
          </Button>
          {categories.map((name) => (
            <Button
              key={name}
              type="button"
              size="small"
              variant={category === name ? "contained" : "outlined"}
              onClick={() => setCategory(name)}
              sx={{ textTransform: "none", minHeight: 36 }}
            >
              {name}
            </Button>
          ))}
        </Box>
      ) : null}

      {!items.length ? (
        <Typography role="status">{query.trim() || category ? "No items match your search." : "No items to show yet."}</Typography>
      ) : (
        body
      )}

      {visible > 0 && filtered.length > visible ? (
        <Box sx={{ mt: 3, display: "flex", justifyContent: "center" }}>
          <Button
            type="button"
            variant="outlined"
            onClick={() => setVisible((count) => Math.min(filtered.length, count + (config.initial_count || 6)))}
            sx={{ minHeight: 44, textTransform: "none", fontWeight: 700 }}
          >
            Load more
          </Button>
        </Box>
      ) : null}
    </Box>
  );
}
