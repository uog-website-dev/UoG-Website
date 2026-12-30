"use client";
/**
 * UoGPay home banner: a full-width slider in the style of the Events and
 * Who's Who heroes. Slides come from the live catalogue (featured services,
 * enabled payment methods) plus the receipt-verification promise; the search
 * box stays put while the copy rotates.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import Link from "next/link";
import { usePublicSiteBranding } from "@uog/ui";
import {
  ArrowIcon, MOTION, PointerLight, ScrollCue, SlideProgress, carouselControls, ctaOnDark, rise,
  useHeroPointer, usePrefersReducedMotion,
} from "@/public-motion";
import { formatMoney, type PayCategory, type PayMethod, type PayService } from "@/public-pay-shared";

const ROTATE_MS = 7000;

type Art = "pay" | "service" | "methods" | "verify";
export interface PayHeroSlide {
  key: string;
  overline: string;
  title: string;
  text: string;
  art: Art;
  actions: { href: string; label: string; primary?: boolean }[];
  service?: PayService;
  methods?: PayMethod[];
}

export function payHeroSlides(data: { categories: PayCategory[]; featured: PayService[]; methods: PayMethod[]; service_count: number } | null): PayHeroSlide[] {
  const slides: PayHeroSlide[] = [{
    key: "intro", art: "pay", overline: "UoGPay", title: "Pay university fees online",
    text: "Application, registration, transcript and other university fees in a few steps, with a receipt you can print or verify any time.",
    actions: [{ href: "/uogpay/services", label: data?.service_count ? `Browse ${data.service_count} services` : "Browse services", primary: true }],
  }];
  for (const service of data?.featured.slice(0, 3) ?? []) {
    slides.push({
      key: `service-${service.id}`, art: "service", service, overline: `Popular · ${service.category.name}`, title: service.name,
      text: service.summary || `Pay the ${service.name.toLowerCase()} online and get an official receipt.`,
      actions: [
        { href: `/uogpay/services/${service.slug}`, label: "Pay now", primary: true },
        { href: `/uogpay/services?category=${encodeURIComponent(service.category.slug)}`, label: `More ${service.category.name}` },
      ],
    });
  }
  if (data?.methods.length) {
    const names = data.methods.map((method) => method.display_name);
    slides.push({
      key: "methods", art: "methods", methods: data.methods, overline: "Ways to pay", title: "Pay the way that suits you",
      text: `${names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0]}. Your payment is confirmed only after the university checks it with the provider or bank.`,
      actions: [{ href: "/uogpay/services", label: "Start a payment", primary: true }, { href: "/uogpay/payments", label: "My payments" }],
    });
  }
  slides.push({
    key: "verify", art: "verify", overline: "Verifiable receipts", title: "Every receipt can be checked",
    text: "Scan the QR code on a UoGPay receipt, or type its verification code, to confirm it was issued by the university.",
    actions: [{ href: "/uogpay/verify", label: "Verify a receipt", primary: true }],
  });
  return slides;
}

/** Site banner photo, when the Site's title banner uses one. */
function bannerImage(site: ReturnType<typeof usePublicSiteBranding>): string | null {
  const style = site.banner?.shared;
  return style?.background_type === "image" && style.image_url ? style.image_url : null;
}

const glass = {
  bgcolor: "rgba(255,255,255,.12)", border: "1px solid rgba(255,255,255,.28)", borderRadius: 4,
  backdropFilter: "blur(10px)", boxShadow: "0 24px 60px rgba(0,0,0,.25)",
} as const;

function float(seconds: number, delay = 0) {
  return { "@media (prefers-reduced-motion: no-preference)": { animation: `whoFloat ${seconds}s ease-in-out ${delay}s infinite` } };
}

function Icon({ path, size = 40 }: { path: string; size?: number }) {
  return (
    <Box component="svg" aria-hidden viewBox="0 0 24 24" sx={{ width: size, height: size, flex: "0 0 auto" }}
      fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </Box>
  );
}

const ICONS = {
  receipt: "M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4",
  card: "M3 6h18v12H3zM3 10h18M7 15h3",
  phone: "M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2",
  bank: "M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5",
};

/** Decorative QR-style mark (not a scannable code). */
function QrMark() {
  const cells = [
    "1110111", "1010101", "1110111", "0001000", "1101011", "0110110", "1011101",
  ];
  return (
    <Box component="svg" aria-hidden viewBox="0 0 7 7" sx={{ width: 132, height: 132, display: "block" }} shapeRendering="crispEdges">
      {cells.flatMap((row, y) => [...row].map((on, x) => on === "1" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" /> : null))}
    </Box>
  );
}

function SlideArt({ slide }: { slide: PayHeroSlide }) {
  if (slide.art === "service" && slide.service) {
    const service = slide.service;
    return (
      <Box sx={{ position: "relative", width: 340, maxWidth: "100%" }}>
        <Box sx={{ ...glass, p: 3, display: "grid", gap: 1.25, ...float(7) }}>
          <Typography sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", opacity: .85 }}>{service.category.name}</Typography>
          <Typography sx={{ fontWeight: 800, fontSize: 20, lineHeight: 1.25 }}>{service.name}</Typography>
          <Box sx={{ height: "1px", bgcolor: "rgba(255,255,255,.25)", my: .5 }} />
          <Typography sx={{ fontSize: 13, opacity: .8 }}>Amount</Typography>
          <Typography sx={{ fontWeight: 900, fontSize: 34, letterSpacing: "-.01em" }}>{formatMoney(service.amount, service.currency)}</Typography>
          {service.office ? <Typography sx={{ fontSize: 13, opacity: .8 }}>{service.office}</Typography> : null}
        </Box>
        <Box sx={{ ...glass, position: "absolute", right: -18, bottom: -26, px: 2, py: 1.25, display: "flex", alignItems: "center", gap: 1, bgcolor: "rgba(19,97,46,.85)", ...float(6, .8) }}>
          <Icon path={ICONS.check} size={22} />
          <Typography sx={{ fontWeight: 800, fontSize: 14 }}>Official receipt</Typography>
        </Box>
      </Box>
    );
  }
  if (slide.art === "methods" && slide.methods) {
    return (
      <Box sx={{ display: "grid", gap: 1.5, width: 320, maxWidth: "100%" }}>
        {slide.methods.slice(0, 4).map((method, index) => (
          <Box key={method.id} sx={{ ...glass, px: 2.25, py: 1.75, display: "flex", alignItems: "center", gap: 1.75, ml: index % 2 ? 4 : 0, ...float(6 + index, index * .5) }}>
            <Icon path={method.flow === "ONLINE" ? ICONS.phone : ICONS.bank} size={30} />
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 800 }}>{method.display_name}</Typography>
              <Typography sx={{ fontSize: 13, opacity: .8 }}>{method.flow === "ONLINE" ? "Pay instantly" : "Transfer, then enter your reference"}</Typography>
            </Box>
          </Box>
        ))}
      </Box>
    );
  }
  if (slide.art === "verify") {
    return (
      <Box sx={{ position: "relative" }}>
        <Box sx={{ ...glass, p: 3, display: "grid", justifyItems: "center", gap: 1.5, bgcolor: "rgba(255,255,255,.94)", color: "#0f172a", ...float(8) }}>
          <QrMark />
          <Typography sx={{ fontFamily: "Consolas, 'Courier New', monospace", fontWeight: 800, letterSpacing: ".14em", fontSize: 15, color: "#475569" }}>XXXX-XXXX-XXXX</Typography>
        </Box>
        <Box sx={{ ...glass, position: "absolute", left: -34, top: -22, width: 64, height: 64, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "rgba(19,97,46,.9)", ...float(5, .6) }}>
          <Icon path={ICONS.shield} size={32} />
        </Box>
      </Box>
    );
  }
  return (
    <Box sx={{ position: "relative", width: 330, height: 300, maxWidth: "100%" }}>
      <Box sx={{ ...glass, position: "absolute", left: 0, top: 30, width: 230, p: 2.5, display: "grid", gap: 1.25, ...float(8) }}>
        <Icon path={ICONS.receipt} size={36} />
        {[90, 70, 80, 50].map((width, index) => <Box key={index} sx={{ height: 9, width: `${width}%`, borderRadius: 9, bgcolor: "rgba(255,255,255,.35)" }} />)}
      </Box>
      <Box sx={{ ...glass, position: "absolute", right: 0, top: 0, width: 150, p: 2, display: "grid", gap: 1, ...float(6, .7) }}>
        <Icon path={ICONS.card} size={32} />
        <Box sx={{ height: 8, width: "70%", borderRadius: 8, bgcolor: "rgba(255,255,255,.35)" }} />
      </Box>
      <Box sx={{ ...glass, position: "absolute", right: 24, bottom: 10, width: 160, p: 2, display: "flex", alignItems: "center", gap: 1.25, bgcolor: "rgba(19,97,46,.85)", ...float(7, 1.2) }}>
        <Icon path={ICONS.check} size={28} />
        <Typography sx={{ fontWeight: 800 }}>Paid</Typography>
      </Box>
    </Box>
  );
}

function SlideArrow({ previous = false }: { previous?: boolean }) {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={previous ? "M21 12H3m8-8-8 8 8 8" : "M3 12h18m-8-8 8 8-8 8"} />
    </svg>
  );
}

export function PublicPayHero({ slides, search, eyebrow }: { slides: PayHeroSlide[]; search: ReactNode; eyebrow: string }) {
  const theme = useTheme();
  const site = usePublicSiteBranding();
  const [index, setIndex] = useState(0);
  const [manualPause, setManualPause] = useState(false);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const pointer = useHeroPointer<HTMLElement>(reducedMotion);
  const paused = manualPause || hover || focused;
  const count = slides.length;
  const current = Math.min(index, count - 1);
  const image = bannerImage(site);
  const accent = theme.palette.primary.main;

  useEffect(() => {
    if (count < 2 || paused || reducedMotion) return;
    const id = window.setTimeout(() => setIndex((value) => (value + 1) % count), ROTATE_MS + 1500);
    return () => window.clearTimeout(id);
  }, [count, paused, reducedMotion, index]);

  const go = (next: number) => setIndex(((next % count) + count) % count);
  const controls = carouselControls((delta) => go(current + delta));
  const background = useMemo(() => image
    ? `linear-gradient(90deg, rgba(8,16,30,.92) 0%, rgba(8,16,30,.72) 48%, rgba(8,16,30,.64) 100%), url("${image.replace(/"/g, "%22")}")`
    : `radial-gradient(900px 420px at 85% 0%, rgba(255,206,84,.20), transparent 60%), repeating-radial-gradient(circle at 92% 110%, transparent 0 34px, rgba(255,255,255,.06) 35px 36px), linear-gradient(120deg, color-mix(in srgb, ${accent} 70%, #000), ${accent}, color-mix(in srgb, ${accent} 70%, #000))`,
  [image, accent]);

  return (
    <Box
      component="section"
      aria-roledescription="carousel"
      aria-label="UoGPay highlights"
      ref={pointer.ref}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); pointer.handlers.onPointerLeave(); }}
      onPointerMove={pointer.handlers.onPointerMove}
      {...controls}
      onFocus={() => setFocused(true)}
      onBlur={(blur) => { if (!blur.currentTarget.contains(blur.relatedTarget as Node)) setFocused(false); }}
      sx={{
        position: "relative", overflow: "hidden", isolation: "isolate", color: "#fff", bgcolor: accent, touchAction: "pan-y",
        minHeight: { xs: 620, md: "min(80vh, 660px)" }, display: "flex", flexDirection: "column", ...MOTION,
        "@media print": { display: "none" },
      }}
    >
      <Box aria-hidden sx={{
        position: "absolute", inset: 0, zIndex: -1, backgroundImage: background, backgroundSize: image ? "cover" : "220% 220%", backgroundPosition: "center",
        "@media (prefers-reduced-motion: no-preference)": image
          ? { "@keyframes payBannerZoom": { from: { transform: "scale(1)" }, to: { transform: "scale(1.06)" } }, animation: "payBannerZoom 18s ease-out alternate infinite" }
          : { animation: "whoDrift 18s ease-in-out infinite" },
      }} />
      <Box aria-hidden sx={{ position: "absolute", inset: 0, zIndex: -1 }}><PointerLight /></Box>
      <Box aria-hidden sx={{ position: "absolute", right: -120, top: -120, width: 420, height: 420, borderRadius: "50%", border: "48px solid rgba(255,255,255,.05)", zIndex: -1, ...float(10) }} />

      <Box sx={{ flex: 1, width: "100%", maxWidth: 1200, mx: "auto", px: { xs: 2, sm: 4 }, pt: { xs: 4, md: 7 }, pb: { xs: 4, md: 3 }, display: "grid", gridTemplateColumns: "minmax(0,1fr)", alignItems: "center" }}>
        <Typography component="p" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".16em", textTransform: "uppercase", opacity: .9, mb: 1, ...rise(0) }}>{eyebrow}</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)" }}>
          {slides.map((slide, position) => {
            const active = position === current;
            const enter = (step: number) => (active ? rise(step) : {});
            const Heading = active ? "h1" : "h2";
            return (
              <Box key={slide.key} role="group" aria-roledescription="slide" aria-label={`${position + 1} of ${count}: ${slide.title}`}
                aria-hidden={!active} inert={!active}
                sx={{
                  gridArea: "1 / 1", visibility: active ? "visible" : "hidden", display: "grid", alignItems: "center", gap: { xs: 4, md: 6 },
                  gridTemplateColumns: { xs: "minmax(0,1fr)", md: "minmax(0,1.15fr) minmax(0,.85fr)" },
                }}>
                <Box sx={{
                  minWidth: 0, display: "grid", gap: 2, alignContent: "start",
                  "@media (prefers-reduced-motion: no-preference)": { transform: "translate(calc(var(--mx, 0) * -10px), calc(var(--my, 0) * -6px))", transition: "transform .4s ease-out" },
                }}>
                  <Typography variant="overline" sx={{ fontWeight: 700, letterSpacing: ".12em", lineHeight: 1.4, color: "#ffce54", bgcolor: "#102a43", width: "fit-content", px: 1.25, py: .5, borderRadius: 1, ...enter(1) }}>{slide.overline}</Typography>
                  <Typography component={Heading} sx={{ fontSize: "clamp(2.1rem, 4.6vw, 3.8rem)", fontWeight: 800, lineHeight: 1.1, letterSpacing: "-.02em", textWrap: "balance", overflowWrap: "anywhere", ...enter(2) }}>
                    {slide.title}
                  </Typography>
                  <Typography sx={{ fontSize: { xs: 16, md: 18 }, color: "rgba(255,255,255,.88)", maxWidth: 600, ...enter(3) }}>{slide.text}</Typography>
                  <Box sx={{ display: "flex", gap: 1.25, flexWrap: "wrap", mt: .5, ...enter(4) }}>
                    {slide.actions.map((action) => (
                      <Button key={action.href + action.label} component={Link} href={action.href} variant={action.primary ? "contained" : "outlined"}
                        sx={action.primary ? { ...ctaOnDark.primary, color: accent } : ctaOnDark.secondary}>
                        {action.label}<ArrowIcon />
                      </Button>
                    ))}
                  </Box>
                </Box>
                <Box aria-hidden sx={{
                  display: { xs: "none", md: "grid" }, placeItems: "center", minHeight: 320,
                  ...(active ? { "@media (prefers-reduced-motion: no-preference)": { animation: "whoPop .8s cubic-bezier(.22,1,.36,1) .25s backwards" } } : {}),
                  "& > *": { "@media (prefers-reduced-motion: no-preference)": { transform: "translate(calc(var(--mx, 0) * 14px), calc(var(--my, 0) * 10px))", transition: "transform .4s ease-out" } },
                }}>
                  <SlideArt slide={slide} />
                </Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ mt: { xs: 3.5, md: 4 }, ...rise(5) }}>{search}</Box>
      </Box>

      <Box sx={{ position: "relative", width: "100%", maxWidth: 1200, mx: "auto", px: { xs: 2, sm: 4 }, pb: { xs: 3, md: 4 }, display: "flex", alignItems: "center", justifyContent: "flex-end", minHeight: 60 }}>
        {count > 1 ? (
          <Box sx={{
            display: "flex", alignItems: "center", bgcolor: "rgba(15,30,50,.72)", borderRadius: 999, boxShadow: "0 4px 16px #0003", p: { xs: .25, sm: .5 },
            "& button": { color: "#fff", "&:hover": { bgcolor: "rgba(255,255,255,.15)" }, "&:focus-visible": { outline: "2px solid #fff", outlineOffset: -3 } },
            "& .MuiIconButton-root": { width: 44, height: 44 },
          }}>
            {!reducedMotion ? (
              <IconButton aria-label={manualPause ? "Resume slideshow" : "Pause slideshow"} onClick={() => setManualPause((value) => !value)}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d={manualPause ? "M6 3v18l15-9Z" : "M5 4h5v16H5zM14 4h5v16h-5z"} /></svg>
              </IconButton>
            ) : null}
            <Box role="group" aria-label="Choose a slide" sx={{ display: "flex", alignItems: "center" }}>
              <IconButton aria-label="Previous slide" onClick={() => go(current - 1)}><SlideArrow previous /></IconButton>
              {slides.map((slide, position) => (
                <Box key={slide.key} component="button" type="button" aria-label={`Show ${slide.title}`} aria-current={position === current ? "true" : undefined} onClick={() => go(position)}
                  sx={{
                    width: { xs: 30, sm: 40 }, height: 44, p: 0, border: 0, borderRadius: 999, display: "grid", placeItems: "center", bgcolor: "transparent", cursor: "pointer",
                    "&::after": { content: '""', width: position === current ? { xs: 20, sm: 26 } : 10, height: 10, borderRadius: 999, bgcolor: position === current ? "#fff" : "rgba(255,255,255,.5)", transition: reducedMotion ? "none" : "width .2s ease" },
                  }} />
              ))}
              <IconButton aria-label="Next slide" onClick={() => go(current + 1)}><SlideArrow /></IconButton>
            </Box>
            <Box role="status" sx={{ position: "absolute", width: "1px", height: "1px", margin: "-1px", padding: 0, overflow: "hidden", clipPath: "inset(50%)" }}>
              {(paused || reducedMotion) ? `${current + 1} of ${count}: ${slides[current]?.title}` : ""}
            </Box>
          </Box>
        ) : null}
      </Box>
      {count > 1 && !reducedMotion ? (
        <SlideProgress slideKey={`${slides[current]?.key}-${current}`} paused={paused} durationMs={ROTATE_MS} onDone={() => go(current + 1)} />
      ) : null}
      <ScrollCue href="#pay-how" label="How it works" />
    </Box>
  );
}
