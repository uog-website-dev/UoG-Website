"use client";

/**
 * Profile / People — authored page-builder cards (not Staff Directory sources).
 * Layout presets + grid / list / carousel display with accessible controls.
 */
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CloseRounded from "@mui/icons-material/CloseRounded";
import EmailOutlined from "@mui/icons-material/EmailOutlined";
import LocalPhoneOutlined from "@mui/icons-material/LocalPhoneOutlined";
import LocationOnOutlined from "@mui/icons-material/LocationOnOutlined";
import LanguageOutlined from "@mui/icons-material/LanguageOutlined";
import PersonOutline from "@mui/icons-material/PersonOutline";
import LinkedIn from "@mui/icons-material/LinkedIn";
import Facebook from "@mui/icons-material/Facebook";
import XIcon from "@mui/icons-material/X";
import YouTube from "@mui/icons-material/YouTube";
import Instagram from "@mui/icons-material/Instagram";
import Telegram from "@mui/icons-material/Telegram";
import WhatsApp from "@mui/icons-material/WhatsApp";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import BadgeOutlined from "@mui/icons-material/BadgeOutlined";
import LinkOutlined from "@mui/icons-material/LinkOutlined";
import type { WidgetPropsMap } from "@uog/types";
import { articleHref } from "./article-document";
import { PrivateMediaBase } from "./public-page";
import { HorizontalCards } from "./horizontal-cards";
import { safeMenuHref } from "./site-navigation";

type Config = WidgetPropsMap["people"];
type Person = Config["items"][number];
type SocialPlatform = NonNullable<Person["links"]>[number]["platform"];

const presets = {
  light: { surface: "#ffffff", ink: "#102a43", muted: "#465867", card: "#f7fafc", accent: "#164b35" },
  mist: { surface: "#edf3f7", ink: "#102a43", muted: "#465867", card: "#ffffff", accent: "#0A74FB" },
  navy: { surface: "#102a43", ink: "#ffffff", muted: "rgba(255,255,255,.78)", card: "rgba(255,255,255,.08)", accent: "#f6d781" },
  forest: { surface: "#103b29", ink: "#ffffff", muted: "rgba(255,255,255,.78)", card: "rgba(255,255,255,.08)", accent: "#f6d781" },
  gold: { surface: "#faedc8", ink: "#102a43", muted: "#465867", card: "#ffffff", accent: "#103b29" },
  dark: { surface: "#192532", ink: "#ffffff", muted: "rgba(255,255,255,.78)", card: "rgba(255,255,255,.06)", accent: "#ffffff" },
  none: { surface: "transparent", ink: "#102a43", muted: "#465867", card: "transparent", accent: "#164b35" },
} as const;

const EMAIL = /^(?:mailto:)?[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/i;
const DOMAIN = /^(?:www\.)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?:\/[^\s\\]*)?$/i;

const socialIcons: Record<SocialPlatform, typeof LinkedIn> = {
  linkedin: LinkedIn,
  facebook: Facebook,
  x: XIcon,
  youtube: YouTube,
  instagram: Instagram,
  telegram: Telegram,
  whatsapp: WhatsApp,
  researchgate: SchoolOutlined,
  scholar: MenuBookOutlined,
  orcid: BadgeOutlined,
  website: LanguageOutlined,
  custom: LinkOutlined,
};

const socialLabels: Record<SocialPlatform, string> = {
  linkedin: "LinkedIn",
  facebook: "Facebook",
  x: "X",
  youtube: "YouTube",
  instagram: "Instagram",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  researchgate: "ResearchGate",
  scholar: "Google Scholar",
  orcid: "ORCID",
  website: "Website",
  custom: "Link",
};

const ratios: Record<NonNullable<Config["image_ratio"]>, string> = {
  "1:1": "1 / 1",
  "3:4": "3 / 4",
  "4:3": "4 / 3",
  "16:9": "16 / 9",
  original: "auto",
};

const imageSizes: Record<NonNullable<Config["image_size"]>, { width: number; compact: number }> = {
  sm: { width: 96, compact: 56 },
  md: { width: 140, compact: 72 },
  lg: { width: 200, compact: 88 },
  xl: { width: 280, compact: 104 },
};

function telHref(value: string): string | null {
  const cleaned = value.replace(/[^\d+]/g, "");
  return cleaned.length >= 6 ? `tel:${cleaned}` : null;
}

function peopleEmailHref(value: string): string | null {
  const trimmed = value.trim();
  if (!EMAIL.test(trimmed)) return null;
  return `mailto:${trimmed.replace(/^mailto:/i, "")}`;
}

function peopleEmailLabel(value: string): string {
  return value.replace(/^mailto:/i, "");
}

function websiteHref(value: string): string | null {
  const trimmed = value.trim();
  const direct = articleHref(trimmed);
  if (direct) return direct;
  return DOMAIN.test(trimmed) ? `https://${trimmed}` : null;
}

function socialHref(platform: SocialPlatform, url: string): string | null {
  const value = url.trim();
  const phone = platform === "whatsapp" ? value.replace(/^\//, "") : value;
  if (platform === "whatsapp" && /^\+?[0-9]/.test(phone) && !phone.includes("://")) {
    const digits = phone.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) return `https://wa.me/${digits}`;
  }
  return safeMenuHref(value);
}

const frames: Record<NonNullable<Config["image_frame"]>, Record<string, unknown>> = {
  none: {},
  line: { border: "1px solid", borderColor: "currentColor" },
  classic: { border: "3px solid", borderColor: "currentColor", p: "4px" },
  double: { border: "4px double", borderColor: "currentColor" },
  shadow: { boxShadow: "0 12px 28px rgba(16,42,67,.24)" },
  gold: { border: "3px solid #c6a15b", boxShadow: "0 0 0 4px rgba(198,161,91,.28)" },
  offset: { border: "2px solid", borderColor: "currentColor", boxShadow: "8px 8px 0 rgba(16,42,67,.2)" },
};

function PersonPhoto({
  person,
  shape,
  ratio,
  fit,
  size,
  circular,
  frame,
  fill,
  align = "start",
  placeInColumn,
}: {
  person: Person;
  shape: NonNullable<Config["image_shape"]>;
  ratio: NonNullable<Config["image_ratio"]>;
  fit: NonNullable<Config["image_fit"]>;
  size: number;
  circular?: boolean;
  frame: NonNullable<Config["image_frame"]>;
  fill?: boolean;
  align?: "start" | "center" | "end";
  placeInColumn?: boolean;
}) {
  const privateBase = useContext(PrivateMediaBase);
  const [failed, setFailed] = useState(false);
  const radius = circular || shape === "circle" ? "50%" : shape === "rounded" ? 2 : 0;
  const alt = (person.alt || person.name || "Profile photo").slice(0, 255);
  const showImage = Boolean(person.asset_id && !failed);
  const src = person.asset_id
    ? privateBase
      ? `${privateBase}/${person.asset_id}/image?variant=display`
      : `/api/v1/site-context/media/${person.asset_id}/?variant=display`
    : "";
  useEffect(() => setFailed(false), [person.asset_id, privateBase]);
  return (
    <Box
      data-people-frame={frame}
      role={showImage ? undefined : "img"}
      aria-label={showImage ? undefined : alt}
      sx={{
        width: fill ? "100%" : size,
        maxWidth: fill ? Math.min(Math.max(size, 168), 320) : "100%",
        mx: !(fill || placeInColumn) ? 0 : align === "center" ? "auto" : align === "end" ? "0 0 0 auto" : 0,
        alignSelf: !placeInColumn ? undefined : align === "center" ? "center" : align === "end" ? "end" : "start",
        height: ratio === "original" && !showImage ? size : undefined,
        aspectRatio: ratio === "original" ? undefined : ratios[ratio],
        borderRadius: radius,
        color: "inherit",
        overflow: "visible",
        flexShrink: 0,
        ...frames[frame],
      }}
    >
      <Box
        sx={{
          width: "100%",
          height: ratio === "original" ? "auto" : "100%",
          minHeight: ratio === "original" && !showImage ? size : undefined,
          borderRadius: radius,
          bgcolor: "action.hover",
          display: "grid",
          placeItems: "center",
          color: "text.secondary",
          overflow: "hidden",
          "& img": {
            display: "block",
            width: "100%",
            height: ratio === "original" ? "auto" : "100%",
            objectFit: fit,
            transition: "transform 280ms ease",
          },
        }}
      >
        {showImage ? (
          <Box
            component="img"
            src={src}
            alt={alt}
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          <PersonOutline aria-hidden sx={{ fontSize: Math.max(28, size * 0.35) }} />
        )}
      </Box>
    </Box>
  );
}

function ContactRow({ icon, children, href }: { icon: ReactNode; children: ReactNode; href?: string | null }) {
  const body = (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 1, minHeight: 44, maxWidth: "100%" }}>
      <Box aria-hidden sx={{ display: "inline-flex", color: "inherit", opacity: 0.85 }}>{icon}</Box>
      <Typography component="span" variant="body2" sx={{ overflowWrap: "anywhere" }}>{children}</Typography>
    </Box>
  );
  if (!href) return body;
  return (
    <Link
      href={href}
      color="inherit"
      underline="hover"
      sx={{ display: "inline-flex", maxWidth: "100%", "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
    >
      {body}
    </Link>
  );
}

function SocialLinks({
  person,
  showLabels,
  justify = "start",
}: {
  person: Person;
  showLabels: boolean;
  justify?: "start" | "center" | "end";
}) {
  const links = (person.links ?? []).filter((link) => socialHref(link.platform, link.url));
  if (!links.length) return null;
  return (
    <Box component="ul" aria-label={`${person.name} social links`} sx={{ listStyle: "none", p: 0, m: 0, display: "flex", flexWrap: "wrap", gap: 1, justifyContent: justify }}>
      {links.map((link) => {
        const href = socialHref(link.platform, link.url)!;
        const Icon = socialIcons[link.platform] ?? LinkOutlined;
        const label = link.label?.trim() || socialLabels[link.platform] || "Link";
        return (
          <Box component="li" key={link.id}>
            <Button
              component="a"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={label}
              size="small"
              sx={{
                minWidth: 44,
                minHeight: 44,
                px: showLabels ? 1.25 : 0,
                borderRadius: 2,
                color: "inherit",
                border: 1,
                borderColor: "currentColor",
                opacity: 0.9,
                transition: "transform 180ms ease, background-color 180ms ease, box-shadow 180ms ease, opacity 180ms ease",
                "@media (hover:hover) and (prefers-reduced-motion: no-preference)": {
                  "&:hover": { transform: "translateY(-3px) scale(1.06)", bgcolor: "rgba(127,127,127,.14)", opacity: 1, boxShadow: 2 },
                },
                "&:active": { transform: "scale(.96)" },
                "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 },
                "@media (prefers-reduced-motion: reduce)": {
                  transition: "none",
                  "&:hover": { transform: "none" },
                  "&:active": { transform: "none" },
                },
              }}
            >
              <Icon aria-hidden fontSize="small" />
              {showLabels ? <Box component="span" sx={{ ml: 0.75, fontSize: 13 }}>{label}</Box> : null}
            </Button>
          </Box>
        );
      })}
    </Box>
  );
}

function ActionButtons({ person, justify = "start" }: { person: Person; justify?: "start" | "center" | "end" }) {
  const actions = (person.actions ?? []).filter((action) => action.visible !== false && articleHref(action.href));
  if (!actions.length) return null;
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, justifyContent: justify }}>
      {actions.map((action) => {
        const href = articleHref(action.href)!;
        const variant =
          action.style === "outline" || action.style === "secondary"
            ? "outlined"
            : action.style === "text"
              ? "text"
              : "contained";
        return (
          <Button
            key={action.id}
            component="a"
            href={href}
            target={action.new_tab ? "_blank" : undefined}
            rel={action.new_tab ? "noopener noreferrer" : undefined}
            variant={variant}
            sx={{ minHeight: 44, textTransform: "none", fontWeight: 700, maxWidth: "100%", overflowWrap: "anywhere", "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
          >
            {action.label}
          </Button>
        );
      })}
    </Box>
  );
}

function PersonCard({
  person,
  config,
  width,
  index,
  onOpenDetail,
}: {
  person: Person;
  config: Config;
  width: number;
  index: number;
  onOpenDetail: (person: Person) => void;
}) {
  const layout = config.layout ?? "vertical";
  const showImages = config.show_images !== false;
  const showBio = config.show_bio !== false;
  const showContact = config.show_contact !== false;
  const showSocial = config.show_social !== false;
  const showActions = config.show_actions !== false;
  const reverse = Boolean(config.reverse);
  const sizeToken = config.image_size ?? (layout === "featured" ? "xl" : layout === "compact" ? "sm" : "md");
  const circular = layout === "circular" || config.image_shape === "circle";
  const stack = width < 720 && (layout === "horizontal" || layout === "featured");
  const narrow = width < 640;
  const photoSize = Math.min(
    layout === "compact" ? imageSizes[sizeToken].compact : imageSizes[sizeToken].width,
    narrow ? (layout === "featured" || layout === "horizontal" ? 240 : 180) : width < 960 && (layout === "featured" || layout === "horizontal") ? 220 : 999,
  );
  const detailMode = config.detail_mode ?? "none";
  const detailHref = person.detail_href ? articleHref(person.detail_href) : null;
  const emailHref = person.email ? peopleEmailHref(person.email) : null;
  const emailAltHref = person.email_alt ? peopleEmailHref(person.email_alt) : null;
  const websiteLink = person.website ? websiteHref(person.website) : null;
  const align = config.align ?? "start";
  const textAlign = align === "center" ? "center" : align === "end" ? "end" : "start";
  const justify = textAlign === "center" ? "center" : textAlign === "end" ? "end" : "start";
  const photoGap = config.photo_gap ?? (layout === "featured" ? 24 : layout === "horizontal" ? 20 : 16);
  const groupJustify = align === "center" ? "center" : align === "end" ? "flex-end" : "flex-start";
  const columnAlign = align === "center" ? "center" : align === "end" ? "end" : "start";
  const stackedColumn = stack || layout === "vertical" || layout === "circular" || (layout === "compact" && narrow);

  const photo = showImages ? (
    <PersonPhoto
      person={person}
      shape={config.image_shape ?? (circular ? "circle" : "rounded")}
      ratio={config.image_ratio ?? (circular ? "1:1" : layout === "featured" ? "3:4" : "1:1")}
      fit={config.image_fit ?? "cover"}
      size={photoSize}
      circular={circular}
      frame={config.image_frame ?? "none"}
      fill={stackedColumn}
      align={align}
      placeInColumn={stackedColumn}
    />
  ) : null;

  const meta = (
    <Box sx={{ minWidth: 0, display: "grid", gap: 1, textAlign, justifyItems: justify === "start" ? "stretch" : justify }}>
      <Typography component="h3" sx={{ m: 0, fontWeight: 750, fontSize: layout === "featured" ? "clamp(1.35rem,2.5cqi,2rem)" : "1.15rem", lineHeight: 1.25, overflowWrap: "anywhere" }}>
        {person.name}
      </Typography>
      {person.title ? <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{person.title}</Typography> : null}
      {person.rank || person.department ? (
        <Typography variant="body2" sx={{ opacity: 0.85, overflowWrap: "anywhere" }}>
          {[person.rank, person.department].filter(Boolean).join(" · ")}
        </Typography>
      ) : null}
      {person.qualification ? <Typography variant="body2" sx={{ opacity: 0.85, overflowWrap: "anywhere" }}>{person.qualification}</Typography> : null}
      {showBio && person.bio ? <Typography sx={{ lineHeight: 1.65, overflowWrap: "anywhere" }}>{person.bio}</Typography> : null}
      {showContact ? (
        <Box sx={{ display: "grid", gap: 0.25 }}>
          {emailHref ? <ContactRow icon={<EmailOutlined fontSize="small" />} href={emailHref}>{peopleEmailLabel(person.email!)}</ContactRow> : null}
          {emailAltHref ? <ContactRow icon={<EmailOutlined fontSize="small" />} href={emailAltHref}>{peopleEmailLabel(person.email_alt!)}</ContactRow> : null}
          {person.phone ? <ContactRow icon={<LocalPhoneOutlined fontSize="small" />} href={telHref(person.phone)}>{person.phone}</ContactRow> : null}
          {person.mobile ? <ContactRow icon={<LocalPhoneOutlined fontSize="small" />} href={telHref(person.mobile)}>{person.mobile}</ContactRow> : null}
          {person.office || person.building ? <ContactRow icon={<LocationOnOutlined fontSize="small" />}>{[person.office, person.building].filter(Boolean).join(" · ")}</ContactRow> : null}
          {person.address ? <ContactRow icon={<LocationOnOutlined fontSize="small" />}>{person.address}</ContactRow> : null}
          {websiteLink ? <ContactRow icon={<LanguageOutlined fontSize="small" />} href={websiteLink}>{person.website!.replace(/^https?:\/\//i, "")}</ContactRow> : null}
        </Box>
      ) : null}
      {showSocial ? <SocialLinks person={person} showLabels={Boolean(config.social_labels)} justify={justify} /> : null}
      {showActions ? <ActionButtons person={person} justify={justify} /> : null}
      {detailMode === "link" && detailHref ? (
        // Already sanitized via articleHref (allows mailto + site/http links).
        <Button
          component="a"
          href={detailHref}
          variant="outlined"
          sx={{ justifySelf: justify, minHeight: 44, textTransform: "none", fontWeight: 700, "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
        >
          View full profile
        </Button>
      ) : null}
      {detailMode === "modal" && (person.bio_detail || person.bio) ? (
        <Button
          type="button"
          onClick={() => onOpenDetail(person)}
          sx={{ justifySelf: justify, minHeight: 44, textTransform: "none", fontWeight: 700 }}
        >
          Read biography
        </Button>
      ) : null}
    </Box>
  );

  const openDetail = detailMode === "modal" && Boolean(person.bio_detail || person.bio);
  const cardSx = {
    height: "100%",
    minWidth: 0,
    p: { xs: layout === "compact" ? 1.25 : 1.75, sm: layout === "compact" ? 1.5 : 2.5 },
    borderRadius: ((config.card_radius ?? 12) / 8),
    bgcolor: "transparent",
    boxShadow: { none: 0, sm: 1, md: 3 }[config.card_shadow ?? "sm"],
    border: "var(--people-card-border)",
    borderColor: "divider",
    backgroundColor: "var(--people-card)",
    cursor: openDetail ? "pointer" : "default",
    transition: "transform 220ms ease, box-shadow 220ms ease",
    animation: "peopleCardIn 420ms ease backwards",
    animationDelay: `${Math.min(index, 8) * 60}ms`,
    "@keyframes peopleCardIn": {
      from: { opacity: 0, transform: "translateY(12px)" },
      to: { opacity: 1, transform: "none" },
    },
    "@media (hover:hover) and (prefers-reduced-motion: no-preference)": {
      "&:hover": { transform: "translateY(-4px)", boxShadow: 4 },
      "&:hover img": { transform: "scale(1.04)" },
    },
    "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 3 },
    "@media (prefers-reduced-motion: reduce)": {
      animation: "none",
      transition: "none",
      "&:hover": { transform: "none" },
      "& img": { transition: "none", transform: "none" },
    },
  } as const;
  const cardInteraction = openDetail ? {
    tabIndex: 0,
    onClick: (event: { target: EventTarget | null }) => {
      if ((event.target as HTMLElement | null)?.closest("a,button")) return;
      onOpenDetail(person);
    },
    onKeyDown: (event: { key: string; preventDefault: () => void }) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onOpenDetail(person);
      }
    },
  } : {};

  if (layout === "compact") {
    return (
      <Box component="article" data-people-layout="compact" {...cardInteraction} sx={{ ...cardSx, display: "flex", flexDirection: narrow ? "column" : "row", gap: `${photoGap}px`, alignItems: narrow ? (align === "center" ? "center" : align === "end" ? "flex-end" : "flex-start") : "flex-start", justifyContent: narrow ? "flex-start" : groupJustify }}>
        {photo}
        {meta}
      </Box>
    );
  }

  if (layout === "circular") {
    return (
      <Box component="article" data-people-layout="circular" {...cardInteraction} sx={{ ...cardSx, display: "grid", justifyItems: columnAlign, gap: `${photoGap}px`, textAlign }}>
        {photo}
        {meta}
      </Box>
    );
  }

  if (layout === "horizontal" || layout === "featured") {
    return (
      <Box
        component="article"
        data-people-layout={layout}
        data-people-stacked={stack ? "true" : "false"}
        {...cardInteraction}
        sx={{
          ...cardSx,
          display: "flex",
          flexDirection: stack ? "column" : reverse ? "row-reverse" : "row",
          gap: `${photoGap}px`,
          alignItems: stack ? "stretch" : "center",
          justifyContent: stack ? "flex-start" : groupJustify,
        }}
      >
        {photo}
        <Box sx={{ flex: align === "start" && !stack ? 1 : "0 1 auto", minWidth: 0, maxWidth: "100%" }}>{meta}</Box>
      </Box>
    );
  }

  return (
    <Box component="article" data-people-layout="vertical" {...cardInteraction} sx={{ ...cardSx, display: "grid", gap: `${photoGap}px`, alignContent: "start", justifyItems: columnAlign }}>
      {photo}
      {meta}
    </Box>
  );
}

export function People({
  config,
  siteId: _siteId,
  width,
}: {
  config: Config;
  siteId: number | null;
  width: number;
}) {
  void _siteId;
  const palette = presets[config.preset ?? "light"] ?? presets.light;
  const plain = (config.preset ?? "light") === "none" || config.background_color === "transparent";
  const base = plain ? "transparent" : (config.background_color ?? palette.surface);
  const align = config.align ?? "start";
  const textAlign = align === "center" ? "center" : align === "end" ? "end" : "start";
  const display = config.display ?? "grid";
  const gap = config.gap ?? 16;
  const [query, setQuery] = useState("");
  useEffect(() => { if (!config.search) setQuery(""); }, [config.search]);
  const initialCount = config.initial_count && config.initial_count > 0 ? config.initial_count : 0;
  const [visible, setVisible] = useState(initialCount);
  // Follow the builder setting (and reset paging) when the initial count changes.
  useEffect(() => setVisible(initialCount), [initialCount]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = config.items.find(person => person.id === detailId && person.enabled !== false);
  const searchId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(width);
  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const update = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setMeasuredWidth(next);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [width]);
  const layoutWidth = measuredWidth || width;
  const minCard = (config.layout ?? "vertical") === "compact" || config.layout === "horizontal" ? 260 : 150;
  const fit = Math.max(1, Math.floor((layoutWidth + gap) / (minCard + gap)));
  const authoredColumns = layoutWidth < 768 ? config.mobile_columns ?? 1 : layoutWidth < 1100 ? config.tablet_columns ?? Math.min(2, config.columns ?? 3) : config.columns ?? 3;
  const columns = Math.min(authoredColumns, fit);
  const carouselColumns = Math.min(
    fit,
    layoutWidth < 768
      ? config.carousel_mobile ?? 1
      : layoutWidth < 1100
        ? config.carousel_tablet ?? 2
        : config.carousel_desktop ?? Math.min(4, config.columns ?? 3),
  );

  const people = useMemo(() => {
    const enabled = (config.items ?? []).filter((person) => person.enabled !== false);
    const q = query.trim().toLowerCase();
    if (!q) return enabled;
    return enabled.filter((person) =>
      [person.name, person.title, person.department, person.rank, person.qualification, person.bio]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [config.items, query]);

  const shown = visible > 0 ? people.slice(0, visible) : people;

  const cards = shown.map((person, index) => (
    <PersonCard
      key={person.id}
      person={person}
      config={config}
      width={layoutWidth}
      index={index}
      onOpenDetail={person => setDetailId(person.id)}
    />
  ));

  return (
    <Box
      ref={rootRef}
      data-people=""
      data-people-display={display}
      data-people-layout={config.layout ?? "vertical"}
      sx={{
        "--people-card": plain ? "transparent" : palette.card,
        "--people-card-border": plain ? "0" : "1px solid",
        position: "relative",
        color: palette.ink,
        bgcolor: base,
        backgroundImage: !plain && config.gradient_end ? `linear-gradient(120deg,${base},${config.gradient_end})` : undefined,
        borderRadius: plain ? 0 : 2,
        p: plain ? 0 : { xs: 1.5, sm: 2, md: 3 },
        minWidth: 0,
        width: "100%",
        maxWidth: config.width === "content" ? 1120 : "100%",
        mx: config.width === "content" ? "auto" : 0,
        textAlign,
      }}
    >
      {(config.heading || config.subtitle) ? (
        <Box sx={{ mb: 3, maxWidth: "70ch", mx: textAlign === "center" ? "auto" : textAlign === "end" ? "0 0 0 auto" : 0, textAlign }}>
          {config.heading ? (
            <Typography component="h2" sx={{ m: 0, mb: config.subtitle ? 1 : 0, fontWeight: 750, fontSize: "clamp(1.4rem,2.5cqi,2rem)" }}>
              {config.heading}
            </Typography>
          ) : null}
          {config.subtitle ? <Typography sx={{ opacity: 0.9, lineHeight: 1.65 }}>{config.subtitle}</Typography> : null}
        </Box>
      ) : null}

      {config.search ? (
        <TextField
          id={searchId}
          size="small"
          label="Search profiles"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          sx={{ mb: 2, width: "100%", maxWidth: { xs: "100%", sm: 360 }, bgcolor: "background.paper", borderRadius: 1 }}
          inputProps={{ "aria-label": "Search profiles by name or role" }}
        />
      ) : null}

      {!shown.length ? (
        <Typography role="status">{query.trim() ? "No profiles match your search." : "No profiles to show yet."}</Typography>
      ) : display === "list" ? (
        <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0, display: "grid", gap: `${gap}px` }}>
          {cards.map((card, index) => (
            <Box component="li" key={shown[index]!.id} sx={{ minWidth: 0 }}>{card}</Box>
          ))}
        </Box>
      ) : display === "carousel" ? (
        <HorizontalCards
          label={config.heading || "People profiles"}
          responsiveColumns
          gap={gap}
          columns={Math.min(6, carouselColumns)}
          autoplaySeconds={config.autoplay_seconds ?? 0}
          loop={Boolean(config.loop)}
          showArrows={config.show_arrows !== false}
          showDots={Boolean(config.show_dots)}
          items={shown.map((person, index) => ({ id: person.id, content: cards[index]! }))}
        />
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gap: `${gap}px`,
          }}
        >
          {cards}
        </Box>
      )}

      {visible > 0 && people.length > visible ? (
        <Box sx={{ mt: 3, display: "flex", justifyContent: "center" }}>
          <Button
            type="button"
            variant="outlined"
            onClick={() => setVisible((count) => Math.min(people.length, count + (config.initial_count || 6)))}
            sx={{ minHeight: 44, textTransform: "none", fontWeight: 700 }}
          >
            Load more profiles
          </Button>
        </Box>
      ) : null}

      {detail ? (
        <Dialog
          open
          onClose={() => setDetailId(null)}
          fullWidth
          maxWidth="sm"
          aria-labelledby="people-detail-title"
        >
          <DialogTitle id="people-detail-title" sx={{ pr: 6 }}>
            {detail.name}
            <IconButton
              aria-label="Close profile details"
              onClick={() => setDetailId(null)}
              sx={{ position: "absolute", right: 8, top: 8, minWidth: 44, minHeight: 44 }}
            >
              <CloseRounded />
            </IconButton>
          </DialogTitle>
          <DialogContent dividers sx={{ display: "grid", gap: 2 }}>
            {detail.title ? <Typography fontWeight={700}>{detail.title}</Typography> : null}
            <Typography sx={{ whiteSpace: "pre-line", lineHeight: 1.7 }}>
              {detail.bio_detail || detail.bio || "No detailed biography provided."}
            </Typography>
            {config.show_social !== false ? <SocialLinks person={detail} showLabels /> : null}
            {config.show_actions !== false ? <ActionButtons person={detail} /> : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </Box>
  );
}
