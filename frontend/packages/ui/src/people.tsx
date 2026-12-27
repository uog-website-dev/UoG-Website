"use client";

/**
 * Profile / People — authored page-builder cards (not Staff Directory sources).
 * Layout presets + grid / list / carousel display with accessible controls.
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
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
import { BlockView } from "./public-page";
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
} as const;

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

function PersonPhoto({
  person,
  siteId,
  shape,
  ratio,
  fit,
  size,
  circular,
}: {
  person: Person;
  siteId: number | null;
  shape: NonNullable<Config["image_shape"]>;
  ratio: NonNullable<Config["image_ratio"]>;
  fit: NonNullable<Config["image_fit"]>;
  size: number;
  circular?: boolean;
}) {
  const radius = circular || shape === "circle" ? "50%" : shape === "rounded" ? 2 : 0;
  const alt = (person.alt || person.name || "Profile photo").slice(0, 255);
  if (!person.asset_id || siteId == null) {
    return (
      <Box
        role="img"
        aria-label={alt}
        sx={{
          width: size,
          maxWidth: "100%",
          height: ratio === "original" ? size : undefined,
          aspectRatio: ratio === "original" ? undefined : ratios[ratio],
          borderRadius: radius,
          bgcolor: "action.hover",
          display: "grid",
          placeItems: "center",
          color: "text.secondary",
          overflow: "hidden",
          flexShrink: 0,
        }}
      >
        <PersonOutline sx={{ fontSize: Math.max(28, size * 0.35) }} />
      </Box>
    );
  }
  return (
    <Box
      sx={{
        width: size,
        maxWidth: "100%",
        aspectRatio: ratio === "original" ? undefined : ratios[ratio],
        borderRadius: radius,
        overflow: "hidden",
        flexShrink: 0,
        bgcolor: "action.hover",
        "& img": {
          display: "block",
          width: "100%",
          height: ratio === "original" ? "auto" : "100%",
          objectFit: fit,
        },
      }}
    >
      <BlockView
        block={{ type: "image", ref: `sites/${siteId}/assets/${person.asset_id}`, alt }}
        siteId={siteId}
      />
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
}: {
  person: Person;
  showLabels: boolean;
}) {
  const links = (person.links ?? []).filter((link) => safeMenuHref(link.url));
  if (!links.length) return null;
  return (
    <Box component="ul" aria-label={`${person.name} social links`} sx={{ listStyle: "none", p: 0, m: 0, display: "flex", flexWrap: "wrap", gap: 1 }}>
      {links.map((link) => {
        const href = safeMenuHref(link.url)!;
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
                "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 },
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

function ActionButtons({ person }: { person: Person }) {
  const actions = (person.actions ?? []).filter((action) => action.visible !== false && articleHref(action.href));
  if (!actions.length) return null;
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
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
  siteId,
  width,
  onOpenDetail,
}: {
  person: Person;
  config: Config;
  siteId: number | null;
  width: number;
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
  const photoSize = layout === "compact" ? imageSizes[sizeToken].compact : imageSizes[sizeToken].width;
  const circular = layout === "circular" || config.image_shape === "circle";
  const stack = width < 720 && (layout === "horizontal" || layout === "featured");
  const detailMode = config.detail_mode ?? "none";
  const detailHref = person.detail_href ? articleHref(person.detail_href) : null;
  const emailHref = person.email ? articleHref(person.email) : null;
  const emailAltHref = person.email_alt ? articleHref(person.email_alt) : null;
  const websiteHref = person.website ? articleHref(person.website) : null;

  const photo = showImages ? (
    <PersonPhoto
      person={person}
      siteId={siteId}
      shape={config.image_shape ?? (circular ? "circle" : "rounded")}
      ratio={config.image_ratio ?? (circular ? "1:1" : layout === "featured" ? "3:4" : "1:1")}
      fit={config.image_fit ?? "cover"}
      size={photoSize}
      circular={circular}
    />
  ) : null;

  const meta = (
    <Box sx={{ minWidth: 0, display: "grid", gap: 1, textAlign: layout === "circular" ? "center" : "start", justifyItems: layout === "circular" ? "center" : "stretch" }}>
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
          {emailHref ? <ContactRow icon={<EmailOutlined fontSize="small" />} href={emailHref}>{person.email!.replace(/^mailto:/i, "")}</ContactRow> : null}
          {emailAltHref ? <ContactRow icon={<EmailOutlined fontSize="small" />} href={emailAltHref}>{person.email_alt!.replace(/^mailto:/i, "")}</ContactRow> : null}
          {person.phone ? <ContactRow icon={<LocalPhoneOutlined fontSize="small" />} href={telHref(person.phone)}>{person.phone}</ContactRow> : null}
          {person.mobile ? <ContactRow icon={<LocalPhoneOutlined fontSize="small" />} href={telHref(person.mobile)}>{person.mobile}</ContactRow> : null}
          {person.office || person.building ? <ContactRow icon={<LocationOnOutlined fontSize="small" />}>{[person.office, person.building].filter(Boolean).join(" · ")}</ContactRow> : null}
          {person.address ? <ContactRow icon={<LocationOnOutlined fontSize="small" />}>{person.address}</ContactRow> : null}
          {websiteHref ? <ContactRow icon={<LanguageOutlined fontSize="small" />} href={websiteHref}>{person.website!.replace(/^https?:\/\//i, "")}</ContactRow> : null}
        </Box>
      ) : null}
      {showSocial ? <SocialLinks person={person} showLabels={Boolean(config.social_labels)} /> : null}
      {showActions ? <ActionButtons person={person} /> : null}
      {detailMode === "link" && detailHref ? (
        // Already sanitized via articleHref (allows mailto + site/http links).
        <Button
          component="a"
          href={detailHref}
          variant="outlined"
          sx={{ justifySelf: layout === "circular" ? "center" : "start", minHeight: 44, textTransform: "none", fontWeight: 700, "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: 2 } }}
        >
          View full profile
        </Button>
      ) : null}
      {detailMode === "modal" && (person.bio_detail || person.bio) ? (
        <Button
          type="button"
          onClick={() => onOpenDetail(person)}
          sx={{ justifySelf: layout === "circular" ? "center" : "start", minHeight: 44, textTransform: "none", fontWeight: 700 }}
        >
          Read biography
        </Button>
      ) : null}
    </Box>
  );

  const cardSx = {
    height: "100%",
    minWidth: 0,
    p: layout === "compact" ? 1.5 : 2.5,
    borderRadius: ((config.card_radius ?? 12) / 8),
    bgcolor: "transparent",
    boxShadow: { none: 0, sm: 1, md: 3 }[config.card_shadow ?? "sm"],
    border: 1,
    borderColor: "divider",
    backgroundColor: "var(--people-card)",
  } as const;

  if (layout === "compact") {
    return (
      <Box component="article" data-people-layout="compact" sx={{ ...cardSx, display: "flex", gap: 2, alignItems: "flex-start" }}>
        {photo}
        {meta}
      </Box>
    );
  }

  if (layout === "circular") {
    return (
      <Box component="article" data-people-layout="circular" sx={{ ...cardSx, display: "grid", justifyItems: "center", gap: 2, textAlign: "center" }}>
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
        sx={{
          ...cardSx,
          display: "flex",
          flexDirection: stack ? "column" : reverse ? "row-reverse" : "row",
          gap: layout === "featured" ? 3 : 2.5,
          alignItems: stack ? "stretch" : "center",
        }}
      >
        {photo}
        <Box sx={{ flex: 1, minWidth: 0 }}>{meta}</Box>
      </Box>
    );
  }

  return (
    <Box component="article" data-people-layout="vertical" sx={{ ...cardSx, display: "grid", gap: 2, alignContent: "start" }}>
      {photo}
      {meta}
    </Box>
  );
}

export function People({
  config,
  siteId,
  width,
}: {
  config: Config;
  siteId: number | null;
  width: number;
}) {
  const palette = presets[config.preset ?? "light"];
  const base = config.background_color ?? palette.surface;
  const display = config.display ?? "grid";
  const gap = config.gap ?? 16;
  // Never squeeze cards below a readable width, whatever the authored column count.
  const minCard = (config.layout ?? "vertical") === "compact" || config.layout === "horizontal" ? 260 : 150;
  const fit = Math.max(1, Math.floor((width + gap) / (minCard + gap)));
  const authoredColumns = width < 768 ? config.mobile_columns ?? 1 : width < 1280 ? config.tablet_columns ?? Math.min(2, config.columns ?? 3) : config.columns ?? 3;
  const columns = Math.min(authoredColumns, fit);
  const carouselColumns = Math.min(
    fit,
    width < 768
      ? config.carousel_mobile ?? 1
      : width < 1280
        ? config.carousel_tablet ?? 2
        : config.carousel_desktop ?? Math.min(4, config.columns ?? 3),
  );
  const [query, setQuery] = useState("");
  const initialCount = config.initial_count && config.initial_count > 0 ? config.initial_count : 0;
  const [visible, setVisible] = useState(initialCount);
  // Follow the builder setting (and reset paging) when the initial count changes.
  useEffect(() => setVisible(initialCount), [initialCount]);
  const [detail, setDetail] = useState<Person | null>(null);
  const searchId = useId();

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

  const cards = shown.map((person) => (
    <PersonCard
      key={person.id}
      person={person}
      config={config}
      siteId={siteId}
      width={width}
      onOpenDetail={setDetail}
    />
  ));

  return (
    <Box
      data-people=""
      data-people-display={display}
      data-people-layout={config.layout ?? "vertical"}
      sx={{
        "--people-card": palette.card,
        position: "relative",
        color: palette.ink,
        bgcolor: base,
        backgroundImage: config.gradient_end ? `linear-gradient(120deg,${base},${config.gradient_end})` : undefined,
        borderRadius: 2,
        p: { xs: 2, md: 3 },
        minWidth: 0,
      }}
    >
      {(config.heading || config.subtitle) ? (
        <Box sx={{ mb: 3, maxWidth: "70ch" }}>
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
          sx={{ mb: 2, maxWidth: 360, bgcolor: "background.paper", borderRadius: 1 }}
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
          onClose={() => setDetail(null)}
          fullWidth
          maxWidth="sm"
          aria-labelledby="people-detail-title"
        >
          <DialogTitle id="people-detail-title" sx={{ pr: 6 }}>
            {detail.name}
            <IconButton
              aria-label="Close profile details"
              onClick={() => setDetail(null)}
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
