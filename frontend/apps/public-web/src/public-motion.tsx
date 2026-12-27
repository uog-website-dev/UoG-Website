"use client";

/**
 * Shared motion for public portal pages (Who's Who, Events).
 *
 * Every animation sits behind `prefers-reduced-motion: no-preference`, and
 * content is visible by default: reveal animations play only once an element
 * is marked as entered (see event-reveal.ts), so nothing stays hidden when
 * JavaScript, IntersectionObserver or motion is unavailable.
 */
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { Theme } from "@mui/material/styles";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";

export const EASE = "cubic-bezier(.22,1,.36,1)";

/** Keyframes and the scroll-reveal rule. Spread into a page root's `sx`. */
export const MOTION = {
  "@keyframes whoRise": { from: { opacity: 0, translate: "0 22px" }, to: { opacity: 1, translate: "0 0" } },
  "@keyframes whoFade": { from: { opacity: 0 }, to: { opacity: 1 } },
  "@keyframes whoZoom": { from: { scale: "1.14" }, to: { scale: "1" } },
  "@keyframes whoPop": { from: { opacity: 0, scale: ".82" }, to: { opacity: 1, scale: "1" } },
  "@keyframes whoSpin": { to: { rotate: "360deg" } },
  "@keyframes whoFloat": { "0%, 100%": { translate: "0 0" }, "50%": { translate: "0 -10px" } },
  "@keyframes whoProgress": { from: { transform: "scaleX(0)" }, to: { transform: "scaleX(1)" } },
  "@keyframes whoShine": { from: { left: "-60%" }, to: { left: "130%" } },
  "@keyframes whoDrift": { "0%, 100%": { backgroundPosition: "0% 50%" }, "50%": { backgroundPosition: "100% 50%" } },
  "@keyframes whoBounce": { "0%, 100%": { translate: "0 0" }, "50%": { translate: "0 6px" } },
  "@media (prefers-reduced-motion: no-preference)": {
    "& [data-event-entered]": {
      animation: `whoRise .7s ${EASE} var(--event-delay, 0ms) backwards`,
      "&:focus-within": { animation: "none" },
    },
  },
} as const;

/** Entrance animation for hero/header content, staggered by `step`. */
export function rise(step: number) {
  return {
    "@media (prefers-reduced-motion: no-preference)": {
      animation: `whoRise .8s ${EASE} ${120 + step * 90}ms backwards`,
    },
  };
}

/** Slowly drifting brand gradient for banners. */
export function drift(seconds: number) {
  return {
    background: (theme: Theme) =>
      `linear-gradient(120deg, ${theme.palette.primary.dark}, ${theme.palette.primary.main}, ${theme.palette.primary.dark})`,
    backgroundSize: "220% 220%",
    "@media (prefers-reduced-motion: no-preference)": { animation: `whoDrift ${seconds}s ease-in-out infinite` },
  };
}

/** Primary call to action: lifts, sweeps a highlight across, and nudges its arrow. */
export const ctaPrimary = {
  position: "relative",
  overflow: "hidden",
  px: 3,
  py: 1.25,
  minHeight: 44,
  borderRadius: 999,
  fontWeight: 800,
  textTransform: "none",
  fontSize: "1rem",
  boxShadow: "0 10px 26px rgba(0,0,0,.22)",
  "&::after": {
    content: '""',
    position: "absolute",
    top: 0,
    bottom: 0,
    left: "-60%",
    width: "40%",
    background: "linear-gradient(100deg, transparent, rgba(255,255,255,.55), transparent)",
    transform: "skewX(-20deg)",
    pointerEvents: "none",
  },
  "@media (prefers-reduced-motion: no-preference)": {
    transition: "transform .25s ease, box-shadow .25s ease, background-color .25s ease",
    "&:hover, &:focus-visible": { transform: "translateY(-3px)", boxShadow: "0 16px 32px rgba(0,0,0,.28)" },
    "&:hover::after, &:focus-visible::after": { animation: "whoShine .8s ease" },
    "&:hover [data-arrow], &:focus-visible [data-arrow]": { translate: "4px 0" },
  },
} as const;

export const ctaSecondary = {
  px: 3,
  py: 1.25,
  minHeight: 44,
  borderRadius: 999,
  fontWeight: 750,
  textTransform: "none",
  fontSize: "1rem",
  "@media (prefers-reduced-motion: no-preference)": {
    transition: "transform .25s ease, background-color .25s ease, color .25s ease",
    "&:hover, &:focus-visible": { transform: "translateY(-3px)" },
    "&:hover [data-arrow], &:focus-visible [data-arrow]": { translate: "4px 0" },
  },
} as const;

/** Light-on-dark variants used in heroes and banners. */
export const ctaOnDark = {
  primary: { ...ctaPrimary, bgcolor: "#fff", color: "primary.dark", "&:hover": { bgcolor: "#eef3f8" } },
  secondary: { ...ctaSecondary, color: "#fff", borderColor: "rgba(255,255,255,.7)", "&:hover": { borderColor: "#fff", bgcolor: "rgba(255,255,255,.12)" } },
} as const;

export function ArrowIcon() {
  return (
    <Box component="svg" data-arrow aria-hidden viewBox="0 0 24 24" sx={{ width: 18, height: 18, ml: 0.75, flex: "0 0 auto", transition: "translate .25s ease" }}
      fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Box>
  );
}

/** Animated "scroll down" hint for heroes. */
export function ScrollCue({ href, label }: { href: string; label: string }) {
  return (
    <Box
      component="a"
      href={href}
      sx={{ position: "absolute", left: { xs: 16, md: 32 }, bottom: 22, zIndex: 2, display: { xs: "none", sm: "inline-flex" }, alignItems: "center", gap: 1, color: "rgba(255,255,255,.85)", textDecoration: "none", fontWeight: 700, fontSize: 14, "&:hover": { color: "#fff" } }}
    >
      <Box component="svg" aria-hidden viewBox="0 0 24 24" sx={{ width: 20, height: 20, "@media (prefers-reduced-motion: no-preference)": { animation: "whoBounce 1.8s ease-in-out infinite" } }}
        fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9l6 6 6-6" />
      </Box>
      {label}
    </Box>
  );
}

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    setReduced(query.matches);
    const listener = (change: MediaQueryListEvent) => setReduced(change.matches);
    query.addEventListener?.("change", listener);
    return () => query.removeEventListener?.("change", listener);
  }, []);
  return reduced;
}

/**
 * Pointer-driven parallax for a hero. Writes --mx/--my (-0.5..0.5) on the
 * element without re-rendering; children read them in CSS.
 */
export function useHeroPointer<T extends HTMLElement>(reducedMotion: boolean): {
  ref: RefObject<T | null>;
  handlers: { onPointerMove: (event: ReactPointerEvent<T>) => void; onPointerLeave: () => void };
} {
  const ref = useRef<T | null>(null);
  return {
    ref,
    handlers: {
      onPointerMove: (event) => {
        if (event.pointerType !== "mouse" || reducedMotion || !ref.current) return;
        const box = ref.current.getBoundingClientRect();
        ref.current.style.setProperty("--mx", String((event.clientX - box.left) / box.width - 0.5));
        ref.current.style.setProperty("--my", String((event.clientY - box.top) / box.height - 0.5));
      },
      onPointerLeave: () => {
        ref.current?.style.setProperty("--mx", "0");
        ref.current?.style.setProperty("--my", "0");
      },
    },
  };
}

/** Soft light that follows the pointer (reads --mx/--my from an ancestor). */
export function PointerLight() {
  return (
    <Box
      aria-hidden
      sx={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 0,
        background: "radial-gradient(600px circle at calc(50% + var(--mx, 0) * 100%) calc(50% + var(--my, 0) * 100%), rgba(255,255,255,.10), transparent 60%)",
      }}
    />
  );
}

/** Touch swipe and arrow-key navigation for a carousel. */
export function carouselControls(go: (delta: number) => void) {
  let start: number | null = null;
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => { if (event.pointerType !== "mouse") start = event.clientX; },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      if (start == null) return;
      const distance = event.clientX - start;
      start = null;
      if (Math.abs(distance) > 50) go(distance < 0 ? 1 : -1);
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "ArrowRight") { event.preventDefault(); go(1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); go(-1); }
    },
  };
}

/**
 * Autoplay progress bar. It advances the slide when its animation ends, so the
 * bar and the slide always agree, and it freezes while `paused`.
 */
export function SlideProgress({ slideKey, paused, durationMs, onDone }: { slideKey: string; paused: boolean; durationMs: number; onDone: () => void }) {
  return (
    <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 4, bgcolor: "rgba(255,255,255,.15)", zIndex: 2 }} aria-hidden>
      <Box
        key={slideKey}
        onAnimationEnd={onDone}
        sx={{
          height: "100%",
          bgcolor: "#ffce54",
          transformOrigin: "left",
          transform: "scaleX(0)",
          animation: `whoProgress ${durationMs}ms linear forwards`,
          animationPlayState: paused ? "paused" : "running",
        }}
      />
    </Box>
  );
}

/** Counts up to `value` the first time it scrolls into view; shows the real value otherwise. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    setShown(value);
    const element = node.current;
    if (!element || value <= 0 || typeof IntersectionObserver === "undefined"
      || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / 1100);
        setShown(Math.round(value * (1 - (1 - progress) ** 3)));
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      setShown(0);
      frame = requestAnimationFrame(tick);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);
  return <span ref={node}>{shown}</span>;
}

/** Animated brand banner for portal sub-pages (directory, about, apply, track). */
export function PageBanner({ overline, title, children }: { overline: string; title: string; children?: ReactNode }) {
  return (
    <Box sx={{
      position: "relative",
      overflow: "hidden",
      color: "primary.contrastText",
      ...MOTION,
      ...drift(16),
      "@media print": { display: "none" } }}>
      <Box aria-hidden sx={{ position: "absolute", right: -80, top: -80, width: 320, height: 320, borderRadius: "50%", border: "40px solid rgba(255,255,255,.06)", "@media (prefers-reduced-motion: no-preference)": { animation: "whoFloat 9s ease-in-out infinite" } }} />
      <Box sx={{ position: "relative", maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, py: { xs: 6, md: 8 } }}>
        <Typography variant="overline" sx={{ fontWeight: 800, letterSpacing: ".16em", ...rise(0) }}>{overline}</Typography>
        <Typography component="h1" sx={{ fontWeight: 900, fontSize: { xs: "2.2rem", md: "3.2rem" }, lineHeight: 1.08, ...rise(1) }}>{title}</Typography>
        {children ? <Box sx={{ mt: 1.5, maxWidth: 720, color: "rgba(255,255,255,.88)", ...rise(2) }}>{children}</Box> : null}
      </Box>
    </Box>
  );
}
