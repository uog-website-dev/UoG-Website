"use client";

/**
 * Feature / Content Showcase — extends the `features` widget for icon/image
 * card sections (Statistics / Numbers remains a separate presentation mode).
 */
import { useId, useMemo, useState, type ReactNode } from "react";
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
import { safeMenuHref } from "./site-navigation";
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
  const sectionHref = config.section_href && safeMenuHref(config.section_href);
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
  const href = item.href && safeMenuHref(item.href);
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
  const centered = design === "icon" || design === "image" || design === "vertical";
  const showImage =
    Boolean(item.asset_id) && (design === "image" || design === "horizontal" || design === "vertical");
  const showIcon =
    Boolean(item.icon) &&
    (design === "icon" || design === "minimal" || (design === "horizontal" && !showImage) || (design === "vertical" && !showImage));
  const cardLink = !item.label && item.href ? safeMenuHref(item.href) : null;
  const media = showImage ? (
    <FeatureImage item={item} siteId={siteId} config={config} />
  ) : showIcon ? (
    <Box sx={centered ? { display: "flex", justifyContent: "center", width: "100%" } : undefined}>
      <FeatureIcon item={item} config={config} palette={palette} />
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
  const palette = presets[config.preset ?? "mist"];
  const design = config.design ?? (config.presentation === "plain" ? "minimal" : "icon");
  const display = config.display ?? "grid";
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [visible, setVisible] = useState(config.initial_count && config.initial_count > 0 ? config.initial_count : 0);

  const enabled = useMemo(
    () => (config.items ?? []).filter((item) => item.enabled !== false),
    [config.items],
  );

  const categories = useMemo(() => {
    const values = enabled.map((item) => item.category?.trim()).filter(Boolean) as string[];
    return [...new Set(values)];
  }, [enabled]);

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
        columns={carouselColumns}
        autoplaySeconds={config.autoplay_seconds ?? 0}
        loop={config.loop ?? false}
        showArrows={config.show_arrows ?? true}
        showDots={config.show_dots ?? false}
        gap={gap || 24}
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

  const surface = config.background_color ?? palette.surface;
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
        padding: (config.padding ?? 48) + "px",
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
        <Typography role="status">No items to show yet.</Typography>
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
