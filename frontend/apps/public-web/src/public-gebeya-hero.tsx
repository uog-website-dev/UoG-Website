"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePublicSiteBranding } from "@uog/ui";
import {
  ArrowIcon, MOTION, PointerLight, ScrollCue, SlideProgress, carouselControls, ctaOnDark, rise,
  useHeroPointer, usePrefersReducedMotion,
} from "@/public-motion";

const ROTATE_MS = 7000;

export interface GebeyaHeroProduct {
  name: string;
  slug: string;
  summary: string;
  price: string;
  preview_image_url: string;
  kind_label: string;
  category: { name: string; slug: string };
}

interface Slide {
  key: string;
  overline: string;
  title: string;
  text: string;
  image: string;
  price?: string;
  actions: { href: string; label: string; primary?: boolean }[];
}

export function catalogueLabel(kind: string, category: string) {
  const left = kind.trim();
  const right = category.trim();
  if (!left) return right;
  if (!right) return left;
  const stem = (value: string) => value.toLowerCase().replace(/s$/, "");
  if (stem(left) === stem(right) || right.toLowerCase().includes(left.toLowerCase()) || left.toLowerCase().includes(right.toLowerCase())) return right;
  return `${left} · ${right}`;
}

function bannerImage(site: ReturnType<typeof usePublicSiteBranding>): string {
  const style = site.banner?.shared;
  return style?.background_type === "image" && style.image_url ? style.image_url : "";
}

function money(amount: string, currency: string) {
  const value = Number(amount);
  return Number.isFinite(value) ? `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${currency} ${amount}`;
}

export function gebeyaHeroSlides(store: string, tagline: string, currency: string, products: GebeyaHeroProduct[], fallbackImage: string): Slide[] {
  const slides: Slide[] = [{
    key: "intro",
    overline: store,
    title: "Campus products, ready to order",
    text: tagline || "Apparel, photographs, films and publications for students, staff and visitors.",
    image: products.find((product) => product.preview_image_url)?.preview_image_url || fallbackImage,
    actions: [
      { href: "/gebeya/products", label: "Browse the shop", primary: true },
      { href: "/gebeya/cart", label: "View cart" },
    ],
  }];
  for (const product of products.filter((row) => row.preview_image_url).slice(0, 4)) {
    slides.push({
      key: product.slug,
      overline: catalogueLabel(product.kind_label, product.category.name),
      title: product.name,
      text: product.summary || "Preview the product, then order and pay with UoGPay.",
      image: product.preview_image_url,
      price: money(product.price, currency),
      actions: [
        { href: `/gebeya/products/${product.slug}`, label: "View product", primary: true },
        { href: `/gebeya/products?category=${encodeURIComponent(product.category.slug)}`, label: product.category.name },
      ],
    });
  }
  return slides;
}

function SlideArrow({ previous = false }: { previous?: boolean }) {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={previous ? "M21 12H3m8-8-8 8 8 8" : "M3 12h18m-8-8 8 8-8 8"} />
    </svg>
  );
}

export function PublicGebeyaHero({ store, tagline, currency, products }: {
  store: string; tagline: string; currency: string; products: GebeyaHeroProduct[];
}) {
  const theme = useTheme();
  const site = usePublicSiteBranding();
  const router = useRouter();
  const fallback = bannerImage(site);
  const slides = useMemo(() => gebeyaHeroSlides(store, tagline, currency, products, fallback), [store, tagline, currency, products, fallback]);
  const [index, setIndex] = useState(0);
  const [manualPause, setManualPause] = useState(false);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [query, setQuery] = useState("");
  const reducedMotion = usePrefersReducedMotion();
  const pointer = useHeroPointer<HTMLElement>(reducedMotion);
  const paused = manualPause || hover || focused;
  const count = slides.length;
  const current = Math.min(index, Math.max(count - 1, 0));
  const accent = theme.palette.primary.main;

  useEffect(() => { setIndex(0); }, [count]);
  useEffect(() => {
    if (count < 2 || paused || reducedMotion) return;
    const id = window.setTimeout(() => setIndex((value) => (value + 1) % count), ROTATE_MS + 1500);
    return () => window.clearTimeout(id);
  }, [count, paused, reducedMotion, index]);

  const go = (next: number) => setIndex(((next % count) + count) % count);
  const controls = carouselControls((delta) => go(current + delta));

  function search(event: FormEvent) {
    event.preventDefault();
    const value = query.trim();
    router.push(value ? `/gebeya/products?q=${encodeURIComponent(value)}` : "/gebeya/products");
  }

  return (
    <Box
      component="section"
      aria-roledescription="carousel"
      aria-label="Shop highlights"
      ref={pointer.ref}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); pointer.handlers.onPointerLeave(); }}
      onPointerMove={pointer.handlers.onPointerMove}
      {...controls}
      onFocus={() => setFocused(true)}
      onBlur={(blur) => { if (!blur.currentTarget.contains(blur.relatedTarget as Node)) setFocused(false); }}
      sx={{
        position: "relative", overflow: "hidden", isolation: "isolate", color: "#fff", bgcolor: accent, touchAction: "pan-y",
        minHeight: { xs: 560, md: "min(78vh, 640px)" }, display: "flex", flexDirection: "column", ...MOTION,
      }}
    >
      {slides.map((slide, position) => (
        <Box key={slide.key} aria-hidden sx={{
          position: "absolute", inset: 0, zIndex: -1, opacity: position === current ? 1 : 0, transition: reducedMotion ? "none" : "opacity .6s ease",
          backgroundImage: slide.image
            ? `linear-gradient(90deg, rgba(8,16,30,.92) 0%, rgba(8,16,30,.7) 46%, rgba(8,16,30,.64) 100%), url("${slide.image.replace(/"/g, "%22")}")`
            : `radial-gradient(900px 420px at 85% 0%, rgba(255,206,84,.20), transparent 60%), linear-gradient(120deg, color-mix(in srgb, ${accent} 70%, #000), ${accent})`,
          backgroundSize: "cover", backgroundPosition: "center",
        }} />
      ))}
      <Box aria-hidden sx={{ position: "absolute", inset: 0, zIndex: -1 }}><PointerLight /></Box>

      <Box sx={{ flex: 1, width: "100%", maxWidth: 1280, mx: "auto", px: { xs: 2, sm: 4 }, pt: { xs: 4, md: 7 }, pb: { xs: 3, md: 2 }, display: "grid", alignItems: "center" }}>
        <Typography component="p" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".16em", textTransform: "uppercase", color: "#fff", opacity: .9, mb: 1, ...rise(0) }}>{site.displayName}</Typography>
        <Box sx={{ display: "grid" }}>
          {slides.map((slide, position) => {
            const active = position === current;
            const Heading = active ? "h1" : "h2";
            return (
              <Box key={slide.key} role="group" aria-roledescription="slide" aria-label={`${position + 1} of ${count}: ${slide.title}`}
                aria-hidden={!active} inert={!active}
                sx={{ gridArea: "1 / 1", visibility: active ? "visible" : "hidden", display: "grid", gap: { xs: 3, md: 5 }, alignItems: "center", gridTemplateColumns: { xs: "minmax(0,1fr)", md: "minmax(0,1.15fr) minmax(280px,.7fr)" } }}>
                <Box sx={{ minWidth: 0, display: "grid", gap: 2, color: "#fff" }}>
                  <Typography variant="overline" sx={{ fontWeight: 700, letterSpacing: ".12em", color: "#ffce54", bgcolor: "#102a43", width: "fit-content", px: 1.25, py: .5, borderRadius: 1, ...(active ? rise(1) : {}) }}>{slide.overline}</Typography>
                  <Typography component={Heading} sx={{ fontSize: "clamp(2.1rem, 4.6vw, 3.7rem)", fontWeight: 800, lineHeight: 1.08, letterSpacing: "-.02em", textWrap: "balance", color: "#fff", ...(active ? rise(2) : {}) }}>{slide.title}</Typography>
                  <Typography sx={{ fontSize: { xs: 16, md: 18 }, color: "rgba(255,255,255,.92)", maxWidth: 620, ...(active ? rise(3) : {}) }}>{slide.text}</Typography>
                  {slide.price ? <Typography sx={{ fontWeight: 800, fontSize: 22, color: "#fff" }}>{slide.price}</Typography> : null}
                  <Box sx={{ display: "flex", gap: 1.25, flexWrap: "wrap", ...(active ? rise(4) : {}) }}>
                    {slide.actions.map((action) => (
                      <Button key={action.href + action.label} component={Link} href={action.href} variant={action.primary ? "contained" : "outlined"}
                        sx={action.primary ? { ...ctaOnDark.primary, color: accent } : ctaOnDark.secondary}>
                        {action.label}{action.primary ? <ArrowIcon /> : null}
                      </Button>
                    ))}
                  </Box>
                </Box>
                {slide.image ? (
                  <Box aria-hidden sx={{ display: { xs: "none", md: "block" }, borderRadius: 4, overflow: "hidden", boxShadow: "0 24px 60px rgba(0,0,0,.35)", border: "1px solid rgba(255,255,255,.25)" }}>
                    <Box component="img" src={slide.image} alt="" sx={{ display: "block", width: "100%", height: 340, objectFit: "cover" }} />
                  </Box>
                ) : null}
              </Box>
            );
          })}
        </Box>
        <Box component="form" role="search" onSubmit={search} sx={{ mt: { xs: 3, md: 4 }, display: "flex", gap: 1, bgcolor: "background.paper", borderRadius: 2.5, p: .75, boxShadow: "0 8px 24px rgba(0,0,0,.12)", maxWidth: 640 }}>
          <TextField value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search shirts, photographs, handbooks…"
            inputProps={{ "aria-label": "Search shop products" }} size="small" fullWidth sx={{ minWidth: 0, "& fieldset": { border: 0 },
          "& input::placeholder": { color: "#45596c", opacity: 1 },
          "&:focus-within": { outline: "2px solid", outlineColor: "primary.dark", borderRadius: 1 } }} />
          <Button type="submit" variant="contained" color="primary" sx={{ flexShrink: 0, whiteSpace: "nowrap", px: { xs: 1.75, sm: 3 }, fontWeight: 800 }}>Search</Button>
        </Box>
      </Box>

      <Box sx={{ position: "relative", width: "100%", maxWidth: 1280, mx: "auto", px: { xs: 2, sm: 4 }, pb: { xs: 3, md: 4 }, display: "flex", justifyContent: "flex-end", minHeight: 60 }}>
        {count > 1 ? (
          <Box sx={{ display: "flex", alignItems: "center", bgcolor: "rgba(15,30,50,.72)", borderRadius: 999, p: { xs: .25, sm: .5 }, "& button": { color: "#fff" }, "& .MuiIconButton-root": { width: 44, height: 44 } }}>
            {!reducedMotion ? (
              <IconButton aria-label={manualPause ? "Resume slideshow" : "Pause slideshow"} onClick={() => setManualPause((value) => !value)}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d={manualPause ? "M6 3v18l15-9Z" : "M5 4h5v16H5zM14 4h5v16h-5z"} /></svg>
              </IconButton>
            ) : null}
            <IconButton aria-label="Previous slide" onClick={() => go(current - 1)}><SlideArrow previous /></IconButton>
            {slides.map((slide, position) => (
              <Box key={slide.key} component="button" type="button" aria-label={`Show ${slide.title}`} aria-current={position === current ? "true" : undefined} onClick={() => go(position)}
                sx={{ width: { xs: 28, sm: 36 }, height: 44, p: 0, border: 0, bgcolor: "transparent", cursor: "pointer", display: "grid", placeItems: "center",
                  "&::after": { content: '""', width: position === current ? 22 : 10, height: 10, borderRadius: 999, bgcolor: position === current ? "#fff" : "rgba(255,255,255,.5)" } }} />
            ))}
            <IconButton aria-label="Next slide" onClick={() => go(current + 1)}><SlideArrow /></IconButton>
          </Box>
        ) : null}
      </Box>
      {count > 1 && !reducedMotion ? <SlideProgress slideKey={`${slides[current]?.key}-${current}`} paused={paused} durationMs={ROTATE_MS} onDone={() => go(current + 1)} /> : null}
      <ScrollCue href="#shop-catalogue" label="Browse products" />
    </Box>
  );
}
