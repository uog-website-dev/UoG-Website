"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { PublicDirectoryPagination, publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { revealOnScroll } from "@/event-reveal";
import { ArrowIcon, CountUp, EASE, MOTION, PageBanner, ctaPrimary, ctaSecondary, drift, rise, usePrefersReducedMotion } from "@/public-motion";
import { usePublicBreadcrumbTitle } from "@/public-menus";

export interface PublicWhoProfile {
  id: string;
  full_name: string;
  slug: string;
  professional_title: string;
  category: string;
  category_label: string;
  affiliation: string;
  headline: string;
  short_biography: string;
  biography: string;
  achievements: string;
  contributions: string;
  memberships?: string;
  research_interests?: string;
  education?: Record<string, string>[];
  career?: Record<string, string>[];
  publications?: Record<string, string>[];
  awards?: Record<string, string>[];
  portrait_url?: string | null;
  featured: boolean;
  href: string;
}

interface HomePayload {
  featured: PublicWhoProfile[];
  recent: PublicWhoProfile[];
  categories: { value: string; label: string }[];
}

const CATEGORIES = [
  ["academic", "Distinguished academic"],
  ["alumni", "Distinguished alumni"],
  ["leadership", "University leadership"],
  ["staff", "Current or former staff"],
  ["researcher", "Distinguished researcher"],
  ["partner", "Institutional partner"],
  ["community", "Community contributor"],
  ["other", "Other distinguished individual"],
] as const;

const ROTATE_MS = 7000;
const HOME_PAGE_SIZE = 9;
const DIRECTORY_PAGE_SIZE = 12;

/** "1–9 of 22" style range for a list status line. */
function rangeText(page: number, size: number, total: number, noun: string) {
  if (!total) return `0 ${noun}`;
  const first = (page - 1) * size + 1;
  const last = Math.min(total, page * size);
  return total <= size ? `${total} ${total === 1 ? noun.replace(/ies$/, "y") : noun}` : `Showing ${first}–${last} of ${total} ${noun}`;
}

/** Bring a list back into view after a page change (no motion when reduced). */
function scrollToList(id: string) {
  const node = document.getElementById(id);
  if (!node) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  node.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
}
function isProfile(value: unknown): value is PublicWhoProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.full_name === "string" && typeof row.slug === "string";
}

function safePortrait(url: string | null | undefined) {
  return typeof url === "string" && url.startsWith("/api/v1/site-context/media/") ? url : null;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "WW";
}

function summary(profile: PublicWhoProfile) {
  return profile.headline || profile.short_biography || profile.biography;
}

function Portrait({ profile, size = 88 }: { profile: PublicWhoProfile; size?: number }) {
  const src = safePortrait(profile.portrait_url);
  if (src) {
    return (
      <Box
        component="img"
        src={src}
        alt=""
        data-portrait
        sx={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flex: "0 0 auto", bgcolor: "action.hover", display: "block" }}
      />
    );
  }
  return (
    <Box
      aria-hidden
      data-portrait
      sx={{
        width: size,
        height: size,
        borderRadius: "50%",
        display: "grid",
        placeItems: "center",
        flex: "0 0 auto",
        bgcolor: "primary.main",
        color: "primary.contrastText",
        fontWeight: 800,
        fontSize: size > 120 ? 40 : 22,
      }}
    >
      {initials(profile.full_name)}
    </Box>
  );
}

/** Portrait inside a slowly turning gradient ring. */
function RingPortrait({ profile, size, light = false }: { profile: PublicWhoProfile; size: number; light?: boolean }) {
  return (
    <Box sx={{ position: "relative", width: size + 16, height: size + 16, display: "grid", placeItems: "center", flex: "0 0 auto" }}>
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          background: light
            ? "conic-gradient(from 0deg, rgba(255,255,255,.95), rgba(255,255,255,.12), rgba(255,206,84,.9), rgba(255,255,255,.12), rgba(255,255,255,.95))"
            : "conic-gradient(from 0deg, currentColor, transparent, currentColor)",
          color: "primary.main",
          "@media (prefers-reduced-motion: no-preference)": { animation: "whoSpin 14s linear infinite" },
        }}
      />
      <Box sx={{ position: "relative", p: "5px", borderRadius: "50%", bgcolor: light ? "rgba(8,18,36,.85)" : "background.paper" }}>
        <Portrait profile={profile} size={size} />
      </Box>
    </Box>
  );
}

function ProfileCard({ profile }: { profile: PublicWhoProfile }) {
  return (
    <Box
      component={Link}
      ref={revealOnScroll}
      href={`/whoswho/${profile.slug}`}
      aria-label={`View the biography of ${profile.full_name}`}
      sx={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
        height: "100%",
        p: 2.5,
        pt: 3,
        color: "inherit",
        textDecoration: "none",
        border: "1px solid",
        borderColor: "divider",
        borderRadius: 3,
        bgcolor: "background.paper",
        overflow: "hidden",
        boxShadow: "0 4px 16px rgba(16,42,67,.06)",
        "&::before": {
          content: '""',
          position: "absolute",
          inset: "0 0 auto 0",
          height: 4,
          bgcolor: "primary.main",
          transform: "scaleX(0)",
          transformOrigin: "left",
        },
        "&:hover, &:focus-visible": { borderColor: "primary.main", boxShadow: "0 18px 38px rgba(16,42,67,.16)" },
        "&:hover::before, &:focus-visible::before": { transform: "scaleX(1)" },
        "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 2 },
        "& [data-portrait]": { transition: "scale .45s ease" },
        "@media (prefers-reduced-motion: no-preference)": {
          transition: "transform .3s ease, box-shadow .3s ease, border-color .3s ease",
          "&::before": { transition: `transform .45s ${EASE}` },
          "&:hover, &:focus-visible": { transform: "translateY(-6px)" },
          "&:hover [data-portrait], &:focus-visible [data-portrait]": { scale: "1.08" },
          "&:hover [data-arrow], &:focus-visible [data-arrow]": { translate: "5px 0" },
        },
      }}
    >
      <Stack direction="row" spacing={1.75} alignItems="center">
        <Box sx={{ borderRadius: "50%", overflow: "hidden", flex: "0 0 auto", boxShadow: "0 0 0 3px #fff, 0 0 0 5px rgba(16,42,67,.12)" }}>
          <Portrait profile={profile} size={72} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography component="h3" variant="h6" sx={{ fontWeight: 800, lineHeight: 1.25 }}>{profile.full_name}</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.35, fontSize: ".95rem" }}>
            {[profile.professional_title, profile.affiliation].filter(Boolean).join(" · ")}
          </Typography>
        </Box>
      </Stack>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Chip size="small" label={profile.category_label} />
        {profile.featured ? <Chip size="small" color="primary" label="Featured" /> : null}
      </Stack>
      {summary(profile) ? (
        <Typography sx={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {summary(profile)}
        </Typography>
      ) : null}
      <Typography color="primary" sx={{ mt: "auto", fontWeight: 800, display: "inline-flex", alignItems: "center" }}>
        View biography<ArrowIcon />
      </Typography>
    </Box>
  );
}

function Unavailable() {
  return (
    <Box sx={{ maxWidth: 960, mx: "auto", px: 2, py: 6 }}>
      <Typography component="h1" variant="h4">Who's Who is not available</Typography>
      <Typography sx={{ mt: 1 }}>This Site has not published a Who's Who directory.</Typography>
    </Box>
  );
}

function FeaturedSlider({ profiles, siteName }: { profiles: PublicWhoProfile[]; siteName: string }) {
  const [index, setIndex] = useState(0);
  const [manualPause, setManualPause] = useState(false);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const section = useRef<HTMLElement>(null);
  const swipe = useRef<number | null>(null);
  const paused = manualPause || hover || focused;
  const count = profiles.length;

  useEffect(() => {
    setIndex(0);
  }, [profiles]);

  // Fallback timer for browsers that never fire animationend (the progress bar
  // normally advances the slide so the bar and the slide always agree).
  useEffect(() => {
    if (count < 2 || paused || reducedMotion) return;
    const id = window.setTimeout(() => setIndex((value) => (value + 1) % count), ROTATE_MS + 1500);
    return () => window.clearTimeout(id);
  }, [count, paused, reducedMotion, index]);

  if (!count) {
    return (
      <Box sx={{ bgcolor: "primary.main", color: "primary.contrastText", py: { xs: 7, md: 10 } }}>
        <Box sx={{ maxWidth: 1120, mx: "auto", px: { xs: 2, md: 4 } }}>
          <Typography variant="overline" sx={{ letterSpacing: "0.14em", fontWeight: 800, ...rise(0) }}>Who's Who</Typography>
          <Typography component="h1" sx={{ mt: 1, fontWeight: 800, fontSize: { xs: "2.2rem", md: "3.4rem" }, lineHeight: 1.1, ...rise(1) }}>
            Distinguished contributors
          </Typography>
          <Typography sx={{ mt: 1.5, maxWidth: 640, ...rise(2) }}>
            {siteName} recognises people whose published record has completed review, approval, and publication.
          </Typography>
        </Box>
      </Box>
    );
  }

  const go = (next: number) => setIndex((next + count) % count);
  const active = profiles[index] ?? profiles[0]!;
  const parallax = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse" || reducedMotion || !section.current) return;
    const box = section.current.getBoundingClientRect();
    section.current.style.setProperty("--mx", String((event.clientX - box.left) / box.width - 0.5));
    section.current.style.setProperty("--my", String((event.clientY - box.top) / box.height - 0.5));
  };

  return (
    <Box
      component="section"
      ref={section}
      aria-roledescription="carousel"
      aria-label="Featured Who's Who"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
        section.current?.style.setProperty("--mx", "0");
        section.current?.style.setProperty("--my", "0");
      }}
      onPointerMove={parallax}
      onPointerDown={(event) => { if (event.pointerType !== "mouse") swipe.current = event.clientX; }}
      onPointerUp={(event) => {
        if (swipe.current == null) return;
        const distance = event.clientX - swipe.current;
        swipe.current = null;
        if (Math.abs(distance) > 50) go(index + (distance < 0 ? 1 : -1));
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") { event.preventDefault(); go(index + 1); }
        if (event.key === "ArrowLeft") { event.preventDefault(); go(index - 1); }
      }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setFocused(false); }}
      sx={{
        position: "relative",
        bgcolor: "primary.dark",
        color: "primary.contrastText",
        overflow: "hidden",
        minHeight: { xs: 560, md: 600 },
        display: "flex",
        alignItems: "center",
        touchAction: "pan-y",
        "--mx": "0",
        "--my": "0",
      } as Record<string, unknown>}
    >
      {profiles.map((profile, slideIndex) => {
        const portrait = safePortrait(profile.portrait_url);
        const current = slideIndex === index;
        return (
          <Box
            key={profile.id}
            aria-hidden
            sx={{
              position: "absolute",
              inset: "-4%",
              opacity: current ? 1 : 0,
              transition: reducedMotion ? "none" : "opacity 1s ease",
              backgroundImage: portrait
                ? `linear-gradient(90deg, rgba(8,18,36,.95) 0%, rgba(8,18,36,.78) 50%, rgba(8,18,36,.45) 100%), url("${portrait.replace(/"/g, "%22")}")`
                : "linear-gradient(135deg, rgba(8,18,36,.96), rgba(18,52,92,.88))",
              backgroundSize: "cover",
              backgroundPosition: "center 30%",
              filter: "blur(3px) saturate(1.05)",
              "@media (prefers-reduced-motion: no-preference)": current
                ? { animation: `whoZoom ${ROTATE_MS + 2000}ms ease-out both` }
                : {},
            }}
          />
        );
      })}
      {/* Soft light that follows the pointer. */}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background: "radial-gradient(600px circle at calc(50% + var(--mx) * 100%) calc(50% + var(--my) * 100%), rgba(255,255,255,.10), transparent 60%)",
        }}
      />
      <Box sx={{ position: "relative", width: "100%", maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, pt: { xs: 6, md: 9 }, pb: { xs: 14, md: 11 }, display: "grid", gap: { xs: 4, md: 6 }, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1.25fr) minmax(260px, .75fr)" }, alignItems: "center" }}>
        <Box
          key={active.id}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} of ${count}: ${active.full_name}`}
          sx={{
            minWidth: 0,
            "@media (prefers-reduced-motion: no-preference)": {
              transform: "translate(calc(var(--mx) * -10px), calc(var(--my) * -6px))",
              transition: "transform .4s ease-out",
            },
          }}
        >
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: 1, px: 1.5, py: 0.5, borderRadius: 999, bgcolor: "rgba(255,255,255,.12)", border: "1px solid rgba(255,255,255,.25)", backdropFilter: "blur(6px)", ...rise(0) }}>
            <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#ffce54", boxShadow: "0 0 0 4px rgba(255,206,84,.25)" }} />
            <Typography component="span" sx={{ letterSpacing: "0.12em", fontWeight: 800, fontSize: 12, textTransform: "uppercase" }}>
              {active.featured ? "Featured biography" : "Published biography"} · {active.category_label}
            </Typography>
          </Box>
          <Typography component="h1" sx={{ mt: 2, fontWeight: 900, fontSize: { xs: "2.4rem", md: "3.9rem" }, lineHeight: 1.04, letterSpacing: "-.01em", textWrap: "balance", ...rise(1) }}>
            {active.full_name}
          </Typography>
          <Typography sx={{ mt: 1.5, fontSize: { xs: "1.05rem", md: "1.2rem" }, fontWeight: 600, color: "rgba(255,255,255,.92)", ...rise(2) }}>
            {[active.professional_title, active.affiliation].filter(Boolean).join(" · ")}
          </Typography>
          {summary(active) ? (
            <Typography sx={{ mt: 2, maxWidth: 640, color: "rgba(255,255,255,.85)", fontSize: "1.05rem", lineHeight: 1.65, display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden", ...rise(3) }}>
              {summary(active)}
            </Typography>
          ) : null}
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 4, ...rise(4) }}>
            <Button component={Link} href={`/whoswho/${active.slug}`} variant="contained"
              sx={{ ...ctaPrimary, bgcolor: "#fff", color: "primary.dark", "&:hover": { bgcolor: "#eef3f8" } }}>
              Read biography<ArrowIcon />
            </Button>
            <Button component={Link} href="/whoswho/directory" variant="outlined"
              sx={{ ...ctaSecondary, color: "#fff", borderColor: "rgba(255,255,255,.7)", "&:hover": { borderColor: "#fff", bgcolor: "rgba(255,255,255,.12)" } }}>
              Browse the directory
            </Button>
          </Stack>
        </Box>
        <Box sx={{
          display: { xs: "none", md: "grid" },
          placeItems: "center",
          "@media (prefers-reduced-motion: no-preference)": {
            transform: "translate(calc(var(--mx) * 18px), calc(var(--my) * 14px))",
            transition: "transform .4s ease-out",
          },
        }}>
          <Box key={active.id} sx={{ "@media (prefers-reduced-motion: no-preference)": { animation: `whoPop .9s ${EASE} both` } }}>
            <Box
              component={Link}
              href={`/whoswho/${active.slug}`}
              aria-label={`Open the biography of ${active.full_name}`}
              tabIndex={-1}
              sx={{
                display: "block",
                borderRadius: "50%",
                "@media (prefers-reduced-motion: no-preference)": {
                  animation: "whoFloat 6s ease-in-out infinite",
                  transition: "scale .35s ease",
                  "&:hover": { scale: "1.04" },
                },
              }}
            >
              <RingPortrait profile={active} size={250} light />
            </Box>
          </Box>
        </Box>
      </Box>

      {count > 1 ? (
        <>
          <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 4, bgcolor: "rgba(255,255,255,.15)" }} aria-hidden>
            {!reducedMotion ? (
              <Box
                key={`${active.id}-${index}`}
                onAnimationEnd={() => go(index + 1)}
                sx={{
                  height: "100%",
                  bgcolor: "#ffce54",
                  transformOrigin: "left",
                  transform: "scaleX(0)",
                  animation: `whoProgress ${ROTATE_MS}ms linear forwards`,
                  animationPlayState: paused ? "paused" : "running",
                }}
              />
            ) : null}
          </Box>
          <Box sx={{ position: "absolute", right: { xs: 12, md: 28 }, bottom: 18, display: "flex", alignItems: "center", gap: 0.5, bgcolor: "rgba(8,18,36,.72)", backdropFilter: "blur(8px)", borderRadius: 999, px: 0.75, py: 0.25, border: "1px solid rgba(255,255,255,.15)" }}>
            {!reducedMotion ? (
              <IconButton aria-label={manualPause ? "Resume slideshow" : "Pause slideshow"} onClick={() => setManualPause((value) => !value)} sx={{ color: "#fff" }}>
                <Box component="svg" aria-hidden viewBox="0 0 24 24" sx={{ width: 18, height: 18 }} fill="currentColor">
                  {manualPause ? <path d="M8 5v14l11-7z" /> : <path d="M7 5h4v14H7zM13 5h4v14h-4z" />}
                </Box>
              </IconButton>
            ) : null}
            <IconButton aria-label="Previous featured biography" onClick={() => go(index - 1)} sx={{ color: "#fff", fontSize: 22 }}>‹</IconButton>
            {profiles.map((profile, slideIndex) => {
              const current = slideIndex === index;
              const src = safePortrait(profile.portrait_url);
              return (
                <Box
                  key={profile.id}
                  component="button"
                  type="button"
                  title={profile.full_name}
                  aria-label={`Show ${profile.full_name}`}
                  aria-current={current ? "true" : undefined}
                  onClick={() => go(slideIndex)}
                  sx={{ width: { xs: 22, md: 40 }, height: 44, border: 0, p: 0, bgcolor: "transparent", cursor: "pointer", display: "grid", placeItems: "center", "&:focus-visible": { outline: "2px solid #fff", borderRadius: 1 } }}
                >
                  <Box sx={{ display: { xs: "block", md: "none" }, width: current ? 16 : 8, height: 8, borderRadius: 999, bgcolor: current ? "#fff" : "rgba(255,255,255,.45)", transition: "width .3s ease" }} />
                  <Box
                    sx={{
                      display: { xs: "none", md: "block" },
                      width: 30,
                      height: 30,
                      borderRadius: "50%",
                      overflow: "hidden",
                      opacity: current ? 1 : 0.55,
                      boxShadow: current ? "0 0 0 2px #ffce54" : "0 0 0 1px rgba(255,255,255,.4)",
                      transition: "opacity .3s ease, box-shadow .3s ease, scale .3s ease",
                      scale: current ? "1.12" : "1",
                      "button:hover > &": { opacity: 1, scale: "1.12" },
                      bgcolor: "primary.main",
                      backgroundImage: src ? `url("${src.replace(/"/g, "%22")}")` : "none",
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                    }}
                  />
                </Box>
              );
            })}
            <IconButton aria-label="Next featured biography" onClick={() => go(index + 1)} sx={{ color: "#fff", fontSize: 22 }}>›</IconButton>
          </Box>
        </>
      ) : null}
      <Box
        component="a"
        href="#directory"
        sx={{ position: "absolute", left: { xs: 16, md: 32 }, bottom: 22, display: { xs: "none", sm: "inline-flex" }, alignItems: "center", gap: 1, color: "rgba(255,255,255,.85)", textDecoration: "none", fontWeight: 700, fontSize: 14, "&:hover": { color: "#fff" } }}
      >
        <Box component="svg" aria-hidden viewBox="0 0 24 24" sx={{ width: 20, height: 20, "@media (prefers-reduced-motion: no-preference)": { animation: "whoBounce 1.8s ease-in-out infinite" } }}
          fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </Box>
        Explore the directory
      </Box>
      <Box role="status" sx={{ position: "absolute", width: "1px", height: "1px", margin: "-1px", padding: 0, overflow: "hidden", clipPath: "inset(50%)" }}>
        {(paused || reducedMotion) ? `${index + 1} of ${count}: ${active.full_name}` : ""}
      </Box>
    </Box>
  );
}

function CategoryChips({ value, onChange, counts }: { value: string; onChange: (value: string) => void; counts?: Map<string, number> }) {
  const options = counts ? CATEGORIES.filter(([key]) => counts.has(key)) : CATEGORIES;
  return (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 2 }} role="group" aria-label="Filter by category">
      {[["", "All"] as const, ...options].map(([key, label]) => (
        <Chip
          key={key || "all"}
          label={counts && key ? `${label} (${counts.get(key) ?? 0})` : label}
          color={value === key ? "primary" : "default"}
          variant={value === key ? "filled" : "outlined"}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          clickable
          sx={{ fontWeight: 700, "@media (prefers-reduced-motion: no-preference)": { transition: "transform .2s ease, background-color .2s ease", "&:hover": { transform: "translateY(-2px)" } } }}
        />
      ))}
    </Stack>
  );
}

function CardGrid({ profiles }: { profiles: PublicWhoProfile[] }) {
  return (
    <Box sx={{ display: "grid", gap: 2.5, mt: 3, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))" } }}>
      {profiles.map((profile) => <ProfileCard key={profile.id} profile={profile} />)}
    </Box>
  );
}

export function PublicWhoWhoHome() {
  const site = usePublicSiteBranding();
  const [home, setHome] = useState<HomePayload | null>(null);
  const [profiles, setProfiles] = useState<PublicWhoProfile[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  usePublicBreadcrumbTitle("Who's Who");

  useEffect(() => {
    if (!site.modules.whoswho || site.id == null) return;
    const controller = new AbortController();
    void Promise.all([
      fetch("/api/v1/site-context/whoswho/", { ...publicFetchInit(), signal: controller.signal }),
      fetch("/api/v1/site-context/whoswho/profiles/?page_size=100", { ...publicFetchInit(), signal: controller.signal }),
    ]).then(async ([homeResponse, listResponse]) => {
      if (!homeResponse.ok || !listResponse.ok) throw new Error("Who's Who is temporarily unavailable.");
      const homeBody = await homeResponse.json() as HomePayload;
      const listBody = await listResponse.json() as { results?: unknown };
      if (!Array.isArray(homeBody.featured) || !Array.isArray(homeBody.recent) || !Array.isArray(listBody.results) || !listBody.results.every(isProfile)) {
        throw new Error("Who's Who could not be loaded safely.");
      }
      setHome(homeBody);
      setProfiles(listBody.results);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "Who's Who is temporarily unavailable.");
    });
    return () => controller.abort();
  }, [site.id, site.modules.whoswho]);

  const slides = (home?.featured.length ? home.featured : home?.recent) ?? [];
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const profile of profiles) map.set(profile.category, (map.get(profile.category) ?? 0) + 1);
    return map;
  }, [profiles]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return profiles.filter((profile) => {
      if (category && profile.category !== category) return false;
      if (!needle) return true;
      return [profile.full_name, profile.professional_title, profile.affiliation, profile.headline, profile.short_biography]
        .some((value) => value.toLowerCase().includes(needle));
    });
  }, [profiles, query, category]);
  const pageCount = Math.max(1, Math.ceil(visible.length / HOME_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visible.slice((currentPage - 1) * HOME_PAGE_SIZE, currentPage * HOME_PAGE_SIZE);

  if (!site.modules.whoswho) return <Unavailable />;
  const stats: [number, string][] = [
    [profiles.length, "Published biographies"],
    [profiles.filter((profile) => profile.featured).length, "Featured profiles"],
    [counts.size, "Categories represented"],
  ];
  return (
    <Box data-page-bleed="true" sx={{ ...MOTION, "& #directory": { scrollMarginTop: 96 } }}>
      <FeaturedSlider profiles={slides} siteName={site.displayName} />
      <Box sx={{ position: "relative", bgcolor: "background.paper", borderBottom: "1px solid", borderColor: "divider" }}>
        <Box sx={{ maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, py: 3.5, display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" } }}>
          {stats.map(([value, label]) => (
            <Box key={label} ref={revealOnScroll} sx={{ display: "flex", alignItems: "baseline", gap: 1.5, borderLeft: "4px solid", borderColor: "primary.main", pl: 2 }}>
              <Typography sx={{ fontWeight: 900, fontSize: { xs: "2rem", md: "2.6rem" }, lineHeight: 1, color: "primary.main" }}>
                {home ? <CountUp value={value} /> : "—"}
              </Typography>
              <Typography color="text.secondary" sx={{ fontWeight: 600 }}>{label}</Typography>
            </Box>
          ))}
        </Box>
      </Box>

      <Box id="directory" sx={{ maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, py: { xs: 5, md: 7 } }}>
        {error ? <Typography role="alert">{error}</Typography> : null}
        <Box ref={revealOnScroll}>
          <Typography variant="overline" color="primary" sx={{ fontWeight: 800, letterSpacing: ".14em" }}>The directory</Typography>
          <Typography component="h2" variant="h4" sx={{ fontWeight: 850 }}>Published directory</Typography>
          <Typography color="text.secondary" sx={{ mt: 1, maxWidth: 720 }}>
            Every biography below has been reviewed, approved, and published. Draft and in-review applications stay private.
          </Typography>
        </Box>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ mt: 3 }}>
          <TextField label="Search published biographies" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} fullWidth />
          <TextField select label="Category" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} sx={{ minWidth: { md: 260 } }}>
            <MenuItem value="">All categories</MenuItem>
            {CATEGORIES.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
          </TextField>
        </Stack>
        <CategoryChips value={category} onChange={(value) => { setCategory(value); setPage(1); }} counts={profiles.length ? counts : undefined} />
        {home ? (
          <Typography role="status" color="text.secondary" sx={{ mt: 2, fontWeight: 600 }}>
            {rangeText(currentPage, HOME_PAGE_SIZE, visible.length, "biographies")}
            {visible.length !== profiles.length ? ` (filtered from ${profiles.length})` : ""}
          </Typography>
        ) : null}
        <CardGrid profiles={pageRows} />
        {visible.length > HOME_PAGE_SIZE ? (
          <Box sx={{ mt: 3 }}>
            <PublicDirectoryPagination
              page={currentPage}
              count={visible.length}
              pageSize={HOME_PAGE_SIZE}
              label="Who's Who pagination"
              onPageChange={(next) => { setPage(next); scrollToList("directory"); }}
            />
          </Box>
        ) : null}
        {home && visible.length === 0 && !error ? (
          <Typography color="text.secondary" sx={{ mt: 2 }}>
            {profiles.length ? "No published biographies match this search." : "No published biographies are available yet."}
          </Typography>
        ) : null}
      </Box>

      <Box sx={{ bgcolor: "action.hover" }}>
        <Box sx={{ maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, py: { xs: 5, md: 7 } }}>
          <Box ref={revealOnScroll}>
            <Typography variant="overline" color="primary" sx={{ fontWeight: 800, letterSpacing: ".14em" }}>Recognition</Typography>
            <Typography component="h2" variant="h4" sx={{ fontWeight: 850 }}>How recognition works</Typography>
          </Box>
          <Box sx={{ position: "relative", display: "grid", gap: 2.5, mt: 4, gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" } }}>
            <Box aria-hidden sx={{ display: { xs: "none", md: "block" }, position: "absolute", top: 44, left: "16%", right: "16%", borderTop: "2px dashed", borderColor: "primary.main", opacity: 0.35 }} />
            {[
              ["Review", "A Who's Who reviewer checks the application, supporting documents, and the public biography."],
              ["Approval", "A Who's Who approver confirms the record is ready. Approval alone does not publish it."],
              ["Publication", "A Who's Who publisher releases the approved biography to this public directory."],
            ].map(([title, body], step) => (
              <Box key={title} ref={revealOnScroll} sx={{
                position: "relative",
                p: 3,
                bgcolor: "background.paper",
                border: "1px solid",
                borderColor: "divider",
                borderRadius: 3,
                "@media (prefers-reduced-motion: no-preference)": {
                  transition: "transform .3s ease, box-shadow .3s ease",
                  "&:hover": { transform: "translateY(-5px)", boxShadow: "0 16px 32px rgba(16,42,67,.12)" },
                  "&:hover [data-step]": { scale: "1.1" },
                },
              }}>
                <Box data-step aria-hidden sx={{ width: 48, height: 48, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "primary.main", color: "primary.contrastText", fontWeight: 900, fontSize: 20, boxShadow: "0 0 0 6px rgba(16,42,67,.08)", transition: "scale .3s ease" }}>
                  {step + 1}
                </Box>
                <Typography component="h3" variant="h6" sx={{ mt: 2, fontWeight: 800 }}>{`${step + 1}. ${title}`}</Typography>
                <Typography sx={{ mt: 1 }} color="text.secondary">{body}</Typography>
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      <Box sx={{
        color: "primary.contrastText", ...drift(14) }}>
        <Box ref={revealOnScroll} sx={{ maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, py: { xs: 6, md: 8 }, display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "1.3fr auto" }, alignItems: "center" }}>
          <Box>
            <Typography component="h2" variant="h4" sx={{ fontWeight: 850 }}>Nominate or follow an application</Typography>
            <Typography sx={{ mt: 1, maxWidth: 680, color: "rgba(255,255,255,.88)" }}>
              Submit a biography for consideration, or track an application with its reference number and applicant email.
            </Typography>
          </Box>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <Button component={Link} href="/whoswho/apply" variant="contained" sx={{ ...ctaPrimary, bgcolor: "#fff", color: "primary.dark", "&:hover": { bgcolor: "#eef3f8" } }}>
              Submit a biography<ArrowIcon />
            </Button>
            <Button component={Link} href="/whoswho/track" variant="outlined" sx={{ ...ctaSecondary, color: "#fff", borderColor: "rgba(255,255,255,.7)", "&:hover": { borderColor: "#fff", bgcolor: "rgba(255,255,255,.12)" } }}>
              Track an application
            </Button>
            <Button component={Link} href="/whoswho/about" variant="text" sx={{ ...ctaSecondary, color: "#fff" }}>
              About this directory
            </Button>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}

/** Page banner shared by the directory and about pages. */
export function PublicWhoWhoDirectory() {
  const site = usePublicSiteBranding();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [rows, setRows] = useState<PublicWhoProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  usePublicBreadcrumbTitle("Who's Who directory");

  useEffect(() => {
    if (!site.modules.whoswho || site.id == null) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), page_size: String(DIRECTORY_PAGE_SIZE) });
    if (query.trim()) params.set("q", query.trim());
    if (category) params.set("category", category);
    void fetch(`/api/v1/site-context/whoswho/profiles/?${params}`, { ...publicFetchInit(), signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("The directory is temporarily unavailable.");
        const body = await response.json() as { count?: unknown; results?: unknown };
        if (!Array.isArray(body.results) || !body.results.every(isProfile)) throw new Error("The directory could not be loaded safely.");
        setRows(body.results);
        setTotal(typeof body.count === "number" ? body.count : body.results.length);
        setLoaded(true);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "The directory is temporarily unavailable.");
      });
    return () => controller.abort();
  }, [site.id, site.modules.whoswho, query, category, page]);

  if (!site.modules.whoswho) return <Unavailable />;
  return (
    <Box data-page-bleed="true" sx={{ ...MOTION, "& #directory-results": { scrollMarginTop: 96 } }}>
      <PageBanner overline="Who's Who" title="Who's Who directory">
        <Typography>Search published biographies by name, title, affiliation, or category.</Typography>
      </PageBanner>
      <Box sx={{ maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, py: 5 }}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField label="Search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} fullWidth />
          <TextField select label="Category" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} sx={{ minWidth: 240 }}>
            <MenuItem value="">All categories</MenuItem>
            {CATEGORIES.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
          </TextField>
        </Stack>
        <CategoryChips value={category} onChange={(value) => { setCategory(value); setPage(1); }} />
        {error ? <Typography role="alert" sx={{ mt: 2 }}>{error}</Typography> : null}
        <Box id="directory-results">
          {loaded ? <Typography role="status" color="text.secondary" sx={{ mt: 2, fontWeight: 600 }}>{rangeText(page, DIRECTORY_PAGE_SIZE, total, "biographies")}</Typography> : null}
          <CardGrid profiles={rows} />
        </Box>
        {total > DIRECTORY_PAGE_SIZE ? (
          <Box sx={{ mt: 3 }}>
            <PublicDirectoryPagination
              page={page}
              count={total}
              pageSize={DIRECTORY_PAGE_SIZE}
              label="Who's Who directory pagination"
              onPageChange={(next) => { setPage(next); scrollToList("directory-results"); }}
            />
          </Box>
        ) : null}
        {loaded && rows.length === 0 && !error ? <Typography color="text.secondary" sx={{ mt: 2 }}>No published profiles match this search.</Typography> : null}
      </Box>
    </Box>
  );
}

export function PublicWhoWhoAbout() {
  const site = usePublicSiteBranding();
  usePublicBreadcrumbTitle("About Who's Who");
  if (!site.modules.whoswho) return <Unavailable />;
  return (
    <Box data-page-bleed="true" sx={MOTION}>
      <PageBanner overline="Who's Who" title="About Who's Who" />
      <Box sx={{ maxWidth: 800, mx: "auto", px: 2, py: 6 }}>
        {[
          `${site.displayName} uses this directory to recognise people whose work, leadership, research, alumni service, or community contribution has shaped the institution.`,
          "A biography appears here only after review, approval, and publication. Applications, contact details, and supporting documents remain private throughout that process.",
          "Featured profiles are selected from the published directory and appear in the homepage slider. The directory itself lists every published biography and can be searched by category.",
        ].map((text) => <Typography key={text.slice(0, 24)} ref={revealOnScroll} sx={{ mt: 2, fontSize: "1.05rem", lineHeight: 1.75 }}>{text}</Typography>)}
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 4 }}>
          <Button component={Link} href="/whoswho/directory" variant="contained" sx={ctaPrimary}>Open the directory<ArrowIcon /></Button>
          <Button component={Link} href="/whoswho/apply" variant="outlined" sx={ctaSecondary}>Submit a biography</Button>
        </Stack>
      </Box>
    </Box>
  );
}

/**
 * Renders the module's plain-text fields: blank lines separate blocks,
 * "•", "–" or "-" start list items, "◦" (or indentation) starts a sub-item,
 * and a short line without end punctuation followed by a list is a subheading.
 */
function RichPlainText({ value }: { value: string }) {
  const blocks = value.split(/\n\s*\n/).map((block) => block.split("\n").filter((line) => line.trim()));
  const out: ReactNode[] = [];
  blocks.forEach((lines, blockIndex) => {
    let items: { text: string; children: string[] }[] = [];
    const flush = (key: string) => {
      if (!items.length) return;
      out.push(
        <Box component="ul" key={key} sx={{ m: 0, mt: 1, pl: 2.5, "& li": { mt: 0.75, lineHeight: 1.7 }, "& li::marker": { color: "primary.main" } }}>
          {items.map((item, index) => (
            <li key={index}>
              {item.text}
              {item.children.length ? (
                <Box component="ul" sx={{ pl: 2.5, m: 0, listStyle: "circle" }}>
                  {item.children.map((child, childIndex) => <li key={childIndex}>{child}</li>)}
                </Box>
              ) : null}
            </li>
          ))}
        </Box>,
      );
      items = [];
    };
    lines.forEach((raw, lineIndex) => {
      const key = `${blockIndex}-${lineIndex}`;
      const line = raw.trim();
      const sub = /^\s{2,}|^◦/.test(raw) || line.startsWith("◦");
      const bullet = /^[•◦–\-]\s+/.test(line);
      const text = line.replace(/^[•◦–\-]\s+/, "");
      if (bullet && sub && items.length) {
        items[items.length - 1]!.children.push(text);
      } else if (bullet) {
        items.push({ text, children: [] });
      } else {
        flush(`${key}-list`);
        const next = lines[lineIndex + 1]?.trim() ?? blocks[blockIndex + 1]?.[0]?.trim() ?? "";
        const heading = text.length <= 90 && !/[.;:,!?)]$/.test(text) && Boolean(next) && (/^[•◦–\-]\s+/.test(next) || lineIndex === 0);
        out.push(heading
          ? <Typography key={key} component="h3" sx={{ mt: 2.5, fontWeight: 800, color: "primary.main", fontSize: "1.02rem" }}>{text}</Typography>
          : <Typography key={key} sx={{ mt: 1.5, lineHeight: 1.8 }}>{text}</Typography>);
      }
    });
    flush(`${blockIndex}-end`);
  });
  return <>{out}</>;
}

/** A biography section that collapses long text behind "Show more". */
function ProfileSection({ id, title, children, length = 0 }: { id: string; title: string; children: ReactNode; length?: number }) {
  const long = length > 1400;
  const [open, setOpen] = useState(!long);
  return (
    <Box component="section" id={id} aria-labelledby={`${id}-title`} ref={revealOnScroll} sx={{
      scrollMarginTop: 150,
      p: { xs: 2.5, md: 3.5 },
      bgcolor: "background.paper",
      border: "1px solid",
      borderColor: "divider",
      borderRadius: 3,
      boxShadow: "0 4px 16px rgba(16,42,67,.05)",
    }}>
      <Typography id={`${id}-title`} component="h2" variant="h5" sx={{ fontWeight: 850, display: "flex", alignItems: "center", gap: 1.25 }}>
        <Box aria-hidden sx={{ width: 6, height: 26, borderRadius: 3, bgcolor: "primary.main" }} />
        {title}
      </Typography>
      <Box id={`${id}-body`} sx={{
        position: "relative",
        mt: 1,
        overflow: "hidden",
        maxHeight: open ? "none" : 360,
        ...(open ? {} : { "&::after": { content: '""', position: "absolute", inset: "auto 0 0 0", height: 120, background: (theme) => `linear-gradient(transparent, ${theme.palette.background.paper})` } }),
      }}>
        {children}
      </Box>
      {long ? (
        <Button aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen((value) => !value)} sx={{ mt: 1.5, fontWeight: 800, textTransform: "none" }}>
          {open ? "Show less" : "Show more"}
        </Button>
      ) : null}
    </Box>
  );
}

function Timeline({ rows, primary, secondary, when }: { rows: Record<string, string>[]; primary: string[]; secondary: string[]; when: (row: Record<string, string>) => string }) {
  return (
    <Box component="ol" sx={{ listStyle: "none", m: 0, mt: 2, p: 0, position: "relative", "&::before": { content: '""', position: "absolute", left: 9, top: 6, bottom: 6, width: 2, bgcolor: "divider" } }}>
      {rows.map((row, index) => {
        const title = primary.map((key) => String(row[key] ?? "").trim()).filter(Boolean).join(", ");
        const detail = secondary.map((key) => String(row[key] ?? "").trim()).filter(Boolean).join(" · ");
        const date = when(row);
        return (
          <Box component="li" key={index} ref={revealOnScroll} sx={{
            position: "relative",
            pl: 4.5,
            pb: 2.25,
            "&::before": { content: '""', position: "absolute", left: 3, top: 6, width: 14, height: 14, borderRadius: "50%", bgcolor: "background.paper", border: "3px solid", borderColor: "primary.main", transition: "scale .25s ease" },
            "&:hover::before": { scale: "1.25" },
          }}>
            {date ? <Typography sx={{ fontSize: 13, fontWeight: 800, color: "primary.main", letterSpacing: ".04em" }}>{date}</Typography> : null}
            <Typography sx={{ fontWeight: 750 }}>{title}</Typography>
            {detail ? <Typography color="text.secondary" sx={{ fontSize: ".95rem" }}>{detail}</Typography> : null}
          </Box>
        );
      })}
    </Box>
  );
}

function filled(rows: Record<string, string>[] | undefined, fields: string[]) {
  return (rows ?? []).filter((row) => fields.some((field) => String(row[field] ?? "").trim()));
}

export function PublicWhoWhoProfile({ slug }: { slug: string }) {
  const site = usePublicSiteBranding();
  const [profile, setProfile] = useState<PublicWhoProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState("");
  usePublicBreadcrumbTitle(profile?.full_name ?? "Biography");

  useEffect(() => {
    if (!site.modules.whoswho || site.id == null) return;
    const controller = new AbortController();
    void fetch(`/api/v1/site-context/whoswho/profiles/${encodeURIComponent(slug)}/`, { ...publicFetchInit(), signal: controller.signal })
      .then(async (response) => {
        if (response.status === 404) throw new Error("This biography is not published.");
        if (!response.ok) throw new Error("This biography is temporarily unavailable.");
        const body = await response.json();
        if (!isProfile(body)) throw new Error("This biography could not be loaded safely.");
        setProfile(body);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "This biography is temporarily unavailable.");
      });
    return () => controller.abort();
  }, [site.id, site.modules.whoswho, slug]);

  const sections = useMemo(() => {
    if (!profile) return [];
    const list: { id: string; title: string; node: ReactNode; length?: number }[] = [];
    const text = (id: string, title: string, value?: string) => {
      if (value?.trim()) list.push({ id, title, node: <RichPlainText value={value} />, length: value.length });
    };
    text("biography", "Biography", profile.biography || profile.short_biography);
    if (profile.research_interests?.trim()) {
      list.push({
        id: "interests",
        title: "Research interests",
        node: (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1.5 }}>
            {profile.research_interests.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean).map((item) => (
              <Chip key={item} label={item} color="primary" variant="outlined" sx={{ fontWeight: 700 }} />
            ))}
          </Stack>
        ),
      });
    }
    text("achievements", "Achievements", profile.achievements);
    text("contributions", "Contributions", profile.contributions);
    text("memberships", "Memberships", profile.memberships);
    const education = filled(profile.education, ["qualification", "field_of_study", "institution"]);
    if (education.length) {
      list.push({ id: "education", title: "Education", node: <Timeline rows={education} primary={["qualification", "field_of_study"]} secondary={["institution", "country"]} when={(row) => row.end_year || row.year || ""} /> });
    }
    const career = filled(profile.career, ["position", "organization"]);
    if (career.length) {
      list.push({
        id: "career",
        title: "Career",
        node: <Timeline rows={career} primary={["position"]} secondary={["organization", "department"]}
          when={(row) => row.years || [row.start_date, row.end_date].filter(Boolean).join(" – ")} />,
      });
    }
    const publications = filled(profile.publications, ["title"]);
    if (publications.length) {
      list.push({ id: "publications", title: "Selected publications", node: <Timeline rows={publications} primary={["title"]} secondary={["authors", "publisher"]} when={(row) => row.year || ""} /> });
    }
    const awards = filled(profile.awards, ["title"]);
    if (awards.length) {
      list.push({ id: "awards", title: "Awards", node: <Timeline rows={awards} primary={["title"]} secondary={["organization"]} when={(row) => row.year || ""} /> });
    }
    return list;
  }, [profile]);

  // Highlight the section currently in view in the section navigation.
  useEffect(() => {
    if (!sections.length || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActiveSection(visible.target.id);
    }, { rootMargin: "-160px 0px -55% 0px" });
    for (const section of sections) {
      const node = document.getElementById(section.id);
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, [sections]);

  if (!site.modules.whoswho) return <Unavailable />;
  if (error) {
    return (
      <Box sx={{ maxWidth: 800, mx: "auto", px: 2, py: 6 }}>
        <Typography component="h1" variant="h4">Biography unavailable</Typography>
        <Typography sx={{ mt: 1 }}>{error}</Typography>
        <Button component={Link} href="/whoswho/directory" sx={{ mt: 2 }}>Back to the directory</Button>
      </Box>
    );
  }
  if (!profile) return <Typography sx={{ p: 4 }} role="status">Loading biography…</Typography>;
  const facts = [profile.category_label, profile.affiliation].filter(Boolean);
  return (
    <Box data-page-bleed="true" sx={MOTION}>
      <Box sx={{
        position: "relative",
        overflow: "hidden",
        color: "primary.contrastText",
        ...drift(16) }}>
        <Box aria-hidden sx={{ position: "absolute", right: -120, bottom: -160, width: 420, height: 420, borderRadius: "50%", border: "56px solid rgba(255,255,255,.06)", "@media (prefers-reduced-motion: no-preference)": { animation: "whoFloat 10s ease-in-out infinite" } }} />
        <Box sx={{ position: "relative", maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, pt: 3, pb: { xs: 5, md: 7 } }}>
          <Button component={Link} href="/whoswho/directory" sx={{ color: "rgba(255,255,255,.9)", textTransform: "none", fontWeight: 700, px: 0, ...rise(0), "&:hover": { color: "#fff", bgcolor: "transparent", textDecoration: "underline" } }}>
            ← Who's Who directory
          </Button>
          <Box sx={{ mt: 2, display: "flex", gap: { xs: 3, md: 5 }, alignItems: "center", flexWrap: "wrap" }}>
            <Box sx={{ "@media (prefers-reduced-motion: no-preference)": { animation: `whoPop .9s ${EASE} both` } }}>
              <RingPortrait profile={profile} size={176} light />
            </Box>
            <Box sx={{ minWidth: 0, flex: "1 1 420px" }}>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={rise(1)}>
                {facts.map((fact) => (
                  <Box key={fact} component="span" sx={{ px: 1.5, py: 0.5, borderRadius: 999, bgcolor: "rgba(255,255,255,.14)", border: "1px solid rgba(255,255,255,.25)", fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase" }}>{fact}</Box>
                ))}
              </Stack>
              <Typography component="h1" sx={{ mt: 1.5, fontWeight: 900, fontSize: { xs: "2.2rem", md: "3.2rem" }, lineHeight: 1.06, textWrap: "balance", ...rise(2) }}>{profile.full_name}</Typography>
              {profile.professional_title ? <Typography sx={{ mt: 1, fontSize: "1.15rem", fontWeight: 650, color: "rgba(255,255,255,.92)", ...rise(3) }}>{profile.professional_title}</Typography> : null}
              {profile.headline ? <Typography sx={{ mt: 1.5, maxWidth: 720, lineHeight: 1.7, color: "rgba(255,255,255,.85)", ...rise(4) }}>{profile.headline}</Typography> : null}
            </Box>
          </Box>
        </Box>
      </Box>

      {sections.length > 1 ? (
        <Box component="nav" aria-label="Biography sections" sx={{ position: "sticky", top: 76, zIndex: 5, bgcolor: "background.paper", borderBottom: "1px solid", borderColor: "divider", boxShadow: "0 6px 16px rgba(16,42,67,.06)" }}>
          <Box sx={{ maxWidth: 1180, mx: "auto", px: { xs: 1, md: 4 }, display: "flex", gap: 0.5, overflowX: "auto", scrollbarWidth: "none" }}>
            {sections.map((section) => {
              const current = activeSection === section.id;
              return (
                <Box key={section.id} component="a" href={`#${section.id}`} aria-current={current ? "location" : undefined} sx={{
                  position: "relative",
                  flex: "0 0 auto",
                  px: 1.75,
                  py: 1.6,
                  fontWeight: 750,
                  fontSize: 14,
                  color: current ? "primary.main" : "text.secondary",
                  textDecoration: "none",
                  "&::after": { content: '""', position: "absolute", left: 12, right: 12, bottom: 0, height: 3, borderRadius: 3, bgcolor: "primary.main", transform: current ? "scaleX(1)" : "scaleX(0)", transition: "transform .3s ease" },
                  "&:hover": { color: "primary.main" },
                  "&:hover::after": { transform: "scaleX(1)" },
                }}>
                  {section.title}
                </Box>
              );
            })}
          </Box>
        </Box>
      ) : null}

      <Box sx={{ maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, py: { xs: 4, md: 6 }, display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 300px" }, alignItems: "start" }}>
        <Stack spacing={3} sx={{ minWidth: 0 }}>
          {sections.map((section) => (
            <Fragment key={section.id}>
              <ProfileSection id={section.id} title={section.title} length={section.length}>{section.node}</ProfileSection>
            </Fragment>
          ))}
        </Stack>
        <Box component="aside" aria-label="At a glance" ref={revealOnScroll} sx={{ position: { lg: "sticky" }, top: { lg: 150 }, p: 3, borderRadius: 3, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", boxShadow: "0 4px 16px rgba(16,42,67,.05)" }}>
          <Typography component="h2" variant="h6" sx={{ fontWeight: 850 }}>At a glance</Typography>
          <Stack spacing={1.75} sx={{ mt: 2 }}>
            {([
              ["Category", profile.category_label],
              ["Title", profile.professional_title],
              ["Affiliation", profile.affiliation],
            ] as const).filter(([, value]) => value).map(([label, value]) => (
              <Box key={label}>
                <Typography sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: "text.secondary" }}>{label}</Typography>
                <Typography sx={{ fontWeight: 650 }}>{value}</Typography>
              </Box>
            ))}
          </Stack>
          <Stack spacing={1} sx={{ mt: 3 }}>
            <Button component={Link} href="/whoswho/directory" variant="contained" sx={ctaPrimary}>Back to the directory<ArrowIcon /></Button>
            <Button component={Link} href="/whoswho/apply" variant="outlined" sx={ctaSecondary}>Submit a biography</Button>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}

