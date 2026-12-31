"use client";
import { useCallback, useEffect, useId, useState, type ComponentType } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import type { SvgIconProps } from "@mui/material/SvgIcon";
import FacebookIcon from "@mui/icons-material/Facebook";
import XIcon from "@mui/icons-material/X";
import LinkedInIcon from "@mui/icons-material/LinkedIn";
import YouTubeIcon from "@mui/icons-material/YouTube";
import TelegramIcon from "@mui/icons-material/Telegram";
import InstagramIcon from "@mui/icons-material/Instagram";
import MusicNoteRoundedIcon from "@mui/icons-material/MusicNoteRounded";
import EmailIcon from "@mui/icons-material/Email";
import ShareIcon from "@mui/icons-material/Share";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import type { FooterSocialFloatAlign, FooterSocialFloatSide, FooterSocialPlatform } from "@uog/types";

type SocialKey = FooterSocialPlatform | "email";

export interface SocialTile {
  key: SocialKey;
  label: string;
  href: string;
  color: string;
  Icon: ComponentType<SvgIconProps>;
}

/** Display order and brand colours; the order follows the common university pattern. */
const PLATFORMS: { key: FooterSocialPlatform; label: string; color: string; Icon: ComponentType<SvgIconProps> }[] = [
  { key: "facebook", label: "Facebook", color: "#1877F2", Icon: FacebookIcon },
  { key: "x", label: "X", color: "#000000", Icon: XIcon },
  { key: "linkedin", label: "LinkedIn", color: "#0A66C2", Icon: LinkedInIcon },
  { key: "youtube", label: "YouTube", color: "#FF0000", Icon: YouTubeIcon },
  { key: "telegram", label: "Telegram", color: "#229ED9", Icon: TelegramIcon },
  { key: "instagram", label: "Instagram", color: "#E4405F", Icon: InstagramIcon },
  { key: "tiktok", label: "TikTok", color: "#111111", Icon: MusicNoteRoundedIcon },
];

const EMAIL = /^[^\s@<>()"']+@[^\s@<>()"']+\.[^\s@<>()"']+$/;

/**
 * Tiles for the Site's own social profiles (Footer settings) plus its contact
 * email. Only https/http profile URLs are used.
 */
export function socialTiles(links: { platform: FooterSocialPlatform; url: string }[], email = ""): SocialTile[] {
  const byPlatform = new Map<FooterSocialPlatform, string>();
  for (const link of links) {
    try {
      const url = new URL(link.url);
      if ((url.protocol === "https:" || url.protocol === "http:") && !byPlatform.has(link.platform)) byPlatform.set(link.platform, url.toString());
    } catch { /* invalid URL: skip */ }
  }
  const tiles: SocialTile[] = PLATFORMS.flatMap(({ key, ...rest }) => {
    const href = byPlatform.get(key);
    return href ? [{ key, href, ...rest }] : [];
  });
  const address = email.trim();
  if (EMAIL.test(address)) tiles.push({ key: "email", label: "Email", href: `mailto:${address}`, color: "#5F6B7A", Icon: EmailIcon });
  return tiles;
}

const STORAGE_KEY = "uog.social.collapsed";
const TILE = 44;

const tileSx = {
  width: TILE,
  height: TILE,
  color: "#fff",
  display: "grid",
  placeItems: "center",
  transition: "width 160ms ease, filter 160ms ease",
  "& svg": { fontSize: 22 },
  "&:hover": { filter: "brightness(1.12)", width: TILE + 6 },
  "&:focus-visible": { outline: "3px solid #FBD632", outlineOffset: -3, zIndex: 1 },
  "@media (prefers-reduced-motion: reduce)": { transition: "none", "&:hover": { width: TILE } },
} as const;

function floatPlacement(side: FooterSocialFloatSide, align: FooterSocialFloatAlign, preview: boolean) {
  const edge = preview ? 0 : undefined;
  const vertical = align === "top"
    ? { top: preview ? 12 : "calc(88px + env(safe-area-inset-top))", transform: "none" }
    : align === "bottom"
      ? { bottom: preview ? 12 : "calc(88px + env(safe-area-inset-bottom))", transform: "none" }
      : { top: "50%", transform: "translateY(-50%)" };
  return side === "right"
    ? { ...vertical, right: edge ?? "env(safe-area-inset-right)", left: "auto" }
    : { ...vertical, left: edge ?? "env(safe-area-inset-left)", right: "auto" };
}

/**
 * Floating bar on the chosen screen edge linking to the Site's official social
 * media accounts (the same links as the footer). Open by default on wide screens
 * and folded to a tab on phones; the visitor's choice is remembered. Renders
 * nothing when the Site has no social links configured or the bar is disabled.
 */
export function SocialMediaBar({
  links,
  email = "",
  siteName = "",
  enabled = true,
  side = "left",
  align = "middle",
  preview = false,
}: {
  links: { platform: FooterSocialPlatform; url: string }[];
  email?: string;
  siteName?: string;
  enabled?: boolean;
  side?: FooterSocialFloatSide;
  align?: FooterSocialFloatAlign;
  preview?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const listId = useId();

  useEffect(() => {
    let stored: string | null = null;
    try { stored = window.localStorage.getItem(STORAGE_KEY); } catch { /* storage unavailable */ }
    const narrow = window.matchMedia("(max-width: 899.95px)").matches;
    setCollapsed(stored === null ? narrow : stored === "1");
  }, []);

  const toggle = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try { window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0"); } catch { /* storage unavailable */ }
      return next;
    });
  }, []);

  const tiles = socialTiles(links, email);
  if (!enabled || !tiles.length) return null;
  const owner = siteName.trim();
  const onRight = side === "right";
  const Chevron = onRight ? ChevronRightIcon : ChevronLeftIcon;

  return (
    <Box
      component="nav"
      aria-label={owner ? `${owner} on social media` : "Social media"}
      data-social-bar=""
      data-social-side={side}
      data-social-align={align}
      sx={{
        position: preview ? "absolute" : "fixed",
        ...floatPlacement(side, align, preview),
        zIndex: 1150,
        display: "flex",
        flexDirection: onRight ? "row-reverse" : "row",
        alignItems: "center",
        pointerEvents: "none",
        "& > *": { pointerEvents: "auto" },
        "@media print": { display: "none" },
      }}
    >
      <Box
        component="ul"
        id={listId}
        hidden={collapsed}
        sx={{
          listStyle: "none",
          m: 0,
          p: 0,
          display: collapsed ? "none" : "flex",
          flexDirection: "column",
          borderRadius: onRight ? "12px 0 0 12px" : "0 12px 12px 0",
          overflow: "hidden",
          boxShadow: "0 6px 18px rgba(10,18,32,.22)",
          "@media (prefers-reduced-motion: no-preference)": {
            "@keyframes socialSlideIn": { from: { transform: onRight ? "translateX(100%)" : "translateX(-100%)" }, to: { transform: "translateX(0)" } },
            animation: "socialSlideIn 200ms ease-out",
          },
        }}
      >
        {tiles.map(({ key, label, href, color, Icon }) => {
          const name = key === "email" ? "Email us" : owner ? `${owner} on ${label}` : label;
          return (
            <li key={key}>
              <Tooltip title={name} placement={onRight ? "left" : "right"} disableTouchListener>
                <ButtonBase
                  component="a"
                  href={href}
                  {...(key === "email" ? {} : { target: "_blank", rel: "noopener noreferrer" })}
                  aria-label={key === "email" ? name : `${name} (opens in a new tab)`}
                  data-social={key}
                  sx={{ ...tileSx, bgcolor: color }}
                >
                  <Icon aria-hidden />
                </ButtonBase>
              </Tooltip>
            </li>
          );
        })}
      </Box>
      <ButtonBase
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        aria-controls={listId}
        aria-label={collapsed ? "Show social media links" : "Hide social media links"}
        sx={{
          width: 34,
          minHeight: 64,
          py: 1,
          display: "flex",
          flexDirection: "column",
          gap: 0.25,
          bgcolor: "secondary.main",
          color: "secondary.contrastText",
          borderRadius: onRight ? "12px 0 0 12px" : "0 12px 12px 0",
          boxShadow: "0 4px 12px rgba(10,18,32,.2)",
          "& svg": { fontSize: 20 },
          "&:hover": { filter: "brightness(1.05)" },
          "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 2 },
        }}
      >
        <ShareIcon aria-hidden />
        <Chevron aria-hidden sx={{ transform: collapsed ? "rotate(180deg)" : "none", transition: "transform 160ms ease" }} />
      </ButtonBase>
    </Box>
  );
}
