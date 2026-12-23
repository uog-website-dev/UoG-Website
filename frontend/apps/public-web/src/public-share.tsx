"use client";

import { useEffect, useId, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import { usePathname } from "next/navigation";

const focus = {
  "&:focus-visible": { outline: "3px solid", outlineColor: "secondary.main", outlineOffset: 2 },
};

/** Personal badge lookup stays off the share menu. */
export function shareAllowed(pathname: string): boolean {
  return !/^\/events\/[^/]+\/badge\/?$/.test(pathname);
}

export function shareTargets(url: string, title: string) {
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  const encodedBoth = encodeURIComponent(`${title} ${url}`.trim());
  return {
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    x: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`,
    whatsapp: `https://wa.me/?text=${encodedBoth}`,
    telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`,
    email: `mailto:?subject=${encodedTitle}&body=${encodedBoth}`,
  };
}

export function absoluteShareUrl(url: string, origin: string): string {
  try {
    return new URL(url, origin).toString();
  } catch {
    return url;
  }
}

/** Prefer the published canonical address, and keep listing filters from the current visit. */
export function currentShareUrl(location: Pick<Location, "href" | "origin" | "pathname" | "search" | "hash">, canonicalHref?: string | null): string {
  const current = new URL(location.href);
  if (!canonicalHref || current.search) return current.toString();
  try {
    const canonical = new URL(canonicalHref, current.origin);
    if (canonical.origin === current.origin && canonical.pathname === current.pathname) {
      canonical.hash = current.hash;
      return canonical.toString();
    }
  } catch {
    return current.toString();
  }
  return current.toString();
}

function pageTitle(): string {
  return document.title.replace(/\s+/g, " ").trim() || "University of Gondar";
}

function ShareIcon() {
  return (
    <Box component="svg" aria-hidden="true" viewBox="0 0 24 24" sx={{ width: 18, height: 18, display: "block" }}>
      <path d="M16 6.5a2.5 2.5 0 1 0-2.45-3A2.5 2.5 0 0 0 16 6.5Zm-8 8a2.5 2.5 0 1 0-2.45-3A2.5 2.5 0 0 0 8 14.5Zm8 6a2.5 2.5 0 1 0-2.45-3 2.5 2.5 0 0 0 2.45 3ZM9.7 13.1l4.7 2.7M14.4 8.2 9.7 10.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </Box>
  );
}

export function PublicShareButton({
  url,
  title,
  label = "Share",
  ariaLabel,
}: {
  url?: string;
  title?: string;
  label?: string;
  ariaLabel?: string;
}) {
  const menuId = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [status, setStatus] = useState("");
  const [nativeShare, setNativeShare] = useState(false);
  const open = Boolean(anchor);

  useEffect(() => {
    setNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  function payload() {
    const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href");
    const chosen = url || currentShareUrl(window.location, canonical);
    return {
      url: absoluteShareUrl(chosen, window.location.origin),
      title: title || pageTitle(),
    };
  }

  async function copyLink() {
    const next = payload();
    try {
      await navigator.clipboard.writeText(next.url);
      setStatus("Link copied.");
    } catch {
      setStatus("The link could not be copied.");
    }
    setAnchor(null);
  }

  async function shareWithDevice() {
    const next = payload();
    setAnchor(null);
    try {
      await navigator.share({ title: next.title, url: next.url, text: next.title });
      setStatus("Shared.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus("Sharing is unavailable on this device.");
    }
  }

  const targets = open ? shareTargets(payload().url, payload().title) : null;

  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 1 }}>
      <Button
        type="button"
        variant="outlined"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => setAnchor(event.currentTarget)}
        startIcon={<ShareIcon />}
        aria-label={ariaLabel}
        sx={{ minHeight: 44, textTransform: "none", fontWeight: 700, ...focus }}
      >
        {label}
      </Button>
      <Menu
        id={menuId}
        anchorEl={anchor}
        open={open}
        onClose={() => setAnchor(null)}
        disableScrollLock
        MenuListProps={{ "aria-label": "Share options" }}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { sx: { minWidth: 208, mt: 0.5 } } }}
      >
        <MenuItem onClick={() => void copyLink()} sx={{ minHeight: 44 }}>Copy link</MenuItem>
        {targets ? [
          <MenuItem key="facebook" component="a" href={targets.facebook} target="_blank" rel="noopener noreferrer" onClick={() => setAnchor(null)} sx={{ minHeight: 44 }}>Facebook</MenuItem>,
          <MenuItem key="linkedin" component="a" href={targets.linkedin} target="_blank" rel="noopener noreferrer" onClick={() => setAnchor(null)} sx={{ minHeight: 44 }}>LinkedIn</MenuItem>,
          <MenuItem key="x" component="a" href={targets.x} target="_blank" rel="noopener noreferrer" onClick={() => setAnchor(null)} sx={{ minHeight: 44 }}>X</MenuItem>,
          <MenuItem key="whatsapp" component="a" href={targets.whatsapp} target="_blank" rel="noopener noreferrer" onClick={() => setAnchor(null)} sx={{ minHeight: 44 }}>WhatsApp</MenuItem>,
          <MenuItem key="telegram" component="a" href={targets.telegram} target="_blank" rel="noopener noreferrer" onClick={() => setAnchor(null)} sx={{ minHeight: 44 }}>Telegram</MenuItem>,
          <MenuItem key="email" component="a" href={targets.email} onClick={() => setAnchor(null)} sx={{ minHeight: 44 }}>Email</MenuItem>,
        ] : null}
        {nativeShare ? (
          <MenuItem onClick={() => void shareWithDevice()} sx={{ minHeight: 44 }}>More apps</MenuItem>
        ) : null}
      </Menu>
      <Typography role="status" aria-live="polite" sx={status ? { fontSize: 14, color: "text.secondary", whiteSpace: "nowrap" } : { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
        {status}
      </Typography>
    </Box>
  );
}

const overlayShare = {
  position: "absolute",
  top: 12,
  left: 0,
  right: 0,
  zIndex: 4,
  maxWidth: "none",
  pt: 0,
  pointerEvents: "none",
  "& > *": { pointerEvents: "auto" },
  "& .MuiButton-root": {
    bgcolor: "background.paper",
    boxShadow: "0 1px 4px rgba(0, 22, 52, 0.18)",
    "&:hover": { bgcolor: "background.paper" },
  },
} as const;

export function PublicShareBar() {
  const pathname = usePathname() || "/";
  if (!shareAllowed(pathname)) return null;
  return (
    <Box
      data-public-share=""
      sx={{
        maxWidth: 1120,
        width: "100%",
        mx: "auto",
        px: { xs: 2, sm: 3, md: 4 },
        pt: 1.5,
        display: "flex",
        justifyContent: "flex-end",
        // Listing pages keep Share on the breadcrumb row.
        "main:has([data-public-breadcrumbs]) > &": { display: "none" },
        "main:has([data-content-banner]) > &, main:has([data-page-loading]) > &": { display: "flex" },
        'main:has([data-page-bleed="true"]) > &, main:has([data-page-homepage="true"]) > &, main:has([data-content-banner="styled"]) > &': overlayShare,
      }}
    >
      <PublicShareButton ariaLabel="Share this page" />
    </Box>
  );
}
