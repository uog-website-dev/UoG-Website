"use client";

import {useEffect, useRef, type CSSProperties, type ReactNode} from "react";
import {Box, Typography} from "@mui/material";
import People from "@mui/icons-material/PeopleOutline";
import Science from "@mui/icons-material/ScienceOutlined";
import Building from "@mui/icons-material/AccountBalanceOutlined";
import Globe from "@mui/icons-material/Public";
import MusicNoteOutlined from "@mui/icons-material/MusicNoteOutlined";
import SportsSoccerOutlined from "@mui/icons-material/SportsSoccerOutlined";
import PaletteOutlined from "@mui/icons-material/PaletteOutlined";
import type {WidgetPropsMap} from "@uog/types";
import {icons} from "./utility-widgets";
import { safeWidgetHref } from "./site-navigation";

type Config = WidgetPropsMap["features"];
const symbols = {
  ...icons,
  people:People,
  research:Science,
  building:Building,
  globe:Globe,
  music:MusicNoteOutlined,
  sports:SportsSoccerOutlined,
  arts:PaletteOutlined,
};
const palettes = {
  light:["#f3f6fa","#102a43","#164b35"],
  mist:["#edf3f7","#102a43","#0A74FB"],
  forest:["#103b29","#ffffff","#f6d781"],
  navy:["#102a43","#ffffff","#f6d781"],
  gold:["#faedc8","#102a43","#103b29"],
  dark:["#192532","#ffffff","#ffffff"],
} as const;
const patterns = {
  none:"none",
  dots:"radial-gradient(currentColor 1px, transparent 1.5px)",
  diagonal:"repeating-linear-gradient(135deg,currentColor 0 1px,transparent 1px 12px)",
  grid:"linear-gradient(currentColor 1px,transparent 1px),linear-gradient(90deg,currentColor 1px,transparent 1px)",
};

/** Screen-reader-only final value — keeps assistive tech stable while digits animate. */
const srOnly: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
};

type Counter = {
  el: HTMLElement;
  raw: string;
  end: number;
  format: Intl.NumberFormat;
};

function parseCounters(section: HTMLElement): Counter[] {
  return Array.from(section.querySelectorAll<HTMLElement>("[data-count]")).map((el) => {
    const raw = el.dataset.count!;
    const digits = raw.split(".")[1]?.length ?? 0;
    const format = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: raw.includes(","),
    });
    return { el, raw, end: Number(raw.replaceAll(",", "")), format };
  });
}

// Server markup and assistive technology always receive the final, authored value.
function useCountUp({items, animate, duration_ms = 1400, easing = "ease-out", replay}: Config) {
  const root = useRef<HTMLDivElement>(null);
  const values = JSON.stringify(items.map((item) => [item.id, item.value]));
  useEffect(() => {
    const section = root.current;
    if (!section || !animate || typeof IntersectionObserver === "undefined") return;
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (motion?.matches) return;

    const counters = parseCounters(section);
    if (!counters.length) return;

    // Seed zeros before observe so the first paint never flashes the final value.
    counters.forEach(({ el, format }) => {
      el.textContent = format.format(0);
    });

    let frame = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      counters.forEach(({ el, raw }) => {
        el.textContent = raw;
      });
    };
    const reset = () => {
      cancelAnimationFrame(frame);
      counters.forEach(({ el, format }) => {
        el.textContent = format.format(0);
      });
    };

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) {
        // Replay mode: return to zero so the next entry counts up again.
        // Once mode: snap to the final value and stop observing.
        if (replay) reset();
        else finish();
        return;
      }
      if (!replay) observer.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - start) / duration_ms));
        if (t >= 1 || motion?.matches) {
          finish();
          return;
        }
        const k =
          easing === "linear" ? t : easing === "ease-in-out" ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 3;
        counters.forEach(({ el, end, format }) => {
          const text = format.format(end * k);
          if (el.textContent !== text) el.textContent = text;
        });
        frame = requestAnimationFrame(tick);
      };
      tick(start);
    });
    observer.observe(section);
    const stop = () => {
      observer.disconnect();
      finish();
    };
    motion?.addEventListener?.("change", stop);
    return () => {
      motion?.removeEventListener?.("change", stop);
      stop();
    };
  }, [values, animate, duration_ms, easing, replay]);
  return root;
}

export function Statistics({
  config: c,
  width,
  background,
}: {
  config: Config;
  width: number;
  background?: ReactNode;
}) {
  const items = c.items.filter(item => item.enabled !== false);
  const root = useCountUp({ ...c, items });
  const [surface, ink, accent] = palettes[c.preset ?? "light"];
  const base = c.background_color ?? surface;
  const columns = c.columns ?? 4;
  const tablet = c.tablet_columns ?? Math.min(2, columns);
  const count = width < 768 ? c.mobile_columns ?? 1 : width < 1280 ? tablet : columns;
  const gap = c.spacing ?? 16;
  const horizontal = c.alignment === "horizontal";
  const numberSize = c.number_size ?? 52;
  return (
    <Box
      ref={root}
      data-statistics=""
      data-statistics-columns={count}
      sx={{
        position: "relative",
        isolation: "isolate",
        overflow: "hidden",
        borderRadius: (c.radius ?? 16) + "px",
        color: c.label_color ?? ink,
        bgcolor: base,
        padding: (c.padding ?? 24) + "px",
        backgroundImage: c.gradient_end
          ? "linear-gradient(120deg," + base + "," + c.gradient_end + ")"
          : undefined,
      }}
    >
      {background ? (
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            inset: 0,
            zIndex: -3,
            "& img": { width: "100%", height: "100%", objectFit: "cover" },
          }}
        >
          {background}
        </Box>
      ) : null}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          zIndex: -2,
          bgcolor: c.overlay_color ?? base,
          opacity:
            (c.overlay_opacity ?? (background ? 82 : c.overlay_color ? 50 : 0)) / 100,
        }}
      />
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          zIndex: -1,
          opacity: 0.075,
          backgroundImage: patterns[c.pattern ?? "none"],
          backgroundSize: "18px 18px",
        }}
      />
      <Box
        component="ul"
        sx={{
          listStyle: "none",
          p: 0,
          m: 0,
          display: "grid",
          gridTemplateColumns: "repeat(" + count + ",minmax(0,1fr))",
          gap: gap + "px",
        }}
      >
        {items.map((item, index) => {
          const Icon = item.icon && symbols[item.icon];
          const href = item.href && safeWidgetHref(item.href);
          const legacy = item.value === undefined;
          const value = item.value ?? item.title;
          const title = legacy ? item.text : item.title;
          const label = (item.prefix ?? "") + value + (item.suffix ?? "");
          const content = (
            <>
              {Icon ? <Icon aria-hidden sx={{ fontSize: 32, flexShrink: 0 }} /> : null}
              <Box sx={{ minWidth: 0 }}>
                <Box
                  sx={{
                    fontSize: "clamp(1.25rem, 23cqi, " + numberSize + "px)",
                    fontWeight: c.number_weight ?? 800,
                    lineHeight: 1.12,
                    letterSpacing: "-.025em",
                    fontVariantNumeric: "tabular-nums",
                    color: c.number_color ?? accent,
                  }}
                >
                  <span style={srOnly}>{label}</span>
                  <span aria-hidden>
                    {item.prefix}
                    <span key={value} data-count={item.value}>
                      {value}
                    </span>
                    {item.suffix}
                  </span>
                </Box>
                <Typography
                  component="span"
                  sx={{
                    display: "block",
                    fontWeight: 600,
                    mt: 1,
                    whiteSpace: "pre-line",
                    textDecoration: href ? "underline" : "none",
                    textUnderlineOffset: 4,
                  }}
                >
                  {title}
                </Typography>
                {!legacy && item.text ? (
                  <Typography
                    component="span"
                    variant="body2"
                    sx={{ display: "block", mt: 0.5, whiteSpace: "pre-line" }}
                  >
                    {item.text}
                  </Typography>
                ) : null}
              </Box>
            </>
          );
          return (
            <Box
              component="li"
              key={item.id}
              data-item-id={item.id}
              sx={{
                containerType: "inline-size",
                minWidth: 0,
                position: "relative",
                display: "grid",
                ...(c.dividers && index % count !== 0
                  ? {
                      "&::before": {
                        content: '""',
                        position: "absolute",
                        left: -gap / 2,
                        top: "10%",
                        height: "80%",
                        width: "1px",
                        background: "currentColor",
                        opacity: 0.3,
                      },
                    }
                  : {}),
                ...(c.dividers && index >= count
                  ? {
                      "&::after": {
                        content: '""',
                        position: "absolute",
                        top: -gap / 2,
                        height: "1px",
                        width: "100%",
                        background: "currentColor",
                        opacity: 0.3,
                      },
                    }
                  : {}),
              }}
            >
              <Box
                component={href ? "a" : "div"}
                {...(href ? { href, ...(item.new_tab ? { target: "_blank", rel: "noopener noreferrer" } : {}) } : {})}
                sx={{
                  display: "flex",
                  flexDirection: horizontal ? "row" : "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: horizontal ? "left" : "center",
                  gap: 1.5,
                  color: "inherit",
                  textDecoration: "none",
                  overflowWrap: "anywhere",
                  minWidth: 0,
                  p: 1.5,
                  "&:focus-visible": { outline: "3px solid currentColor", outlineOffset: -3 },
                  "@container (max-width: 170px)": {
                    flexDirection: "column",
                    textAlign: "center",
                    p: 0.5,
                  },
                }}
              >
                {content}
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
