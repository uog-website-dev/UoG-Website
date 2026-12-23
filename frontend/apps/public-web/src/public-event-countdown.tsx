"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";

/**
 * Current time, refreshed on an interval. `null` until mounted so server and
 * first client render match (no hydration mismatch from Date.now()).
 */
export function useNow(intervalMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function countdownParts(ms: number): CountdownParts {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/** Compact duration such as "3d 4h", "2h 15m" or "45m". */
export function shortDuration(ms: number): string {
  const { days, hours, minutes } = countdownParts(ms);
  if (days > 0) return hours ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${Math.max(1, minutes)}m`;
}

export type TimingPhase = "upcoming" | "live" | "ended" | "unknown";

export function timingPhase(startsAt: string | null | undefined, endsAt: string | null | undefined, now: number): TimingPhase {
  const start = startsAt ? Date.parse(startsAt) : NaN;
  const end = endsAt ? Date.parse(endsAt) : NaN;
  if (Number.isNaN(start)) return "unknown";
  if (now < start) return "upcoming";
  if (!Number.isNaN(end) && now >= end) return "ended";
  if (Number.isNaN(end)) return "ended";
  return "live";
}

const UNITS: Array<[keyof CountdownParts, string]> = [
  ["days", "Days"],
  ["hours", "Hours"],
  ["minutes", "Minutes"],
  ["seconds", "Seconds"],
];

/** Live countdown to an Event start; shows "Happening now" while it runs. */
export function EventCountdown({
  startsAt,
  endsAt,
  label = "Starts in",
  tone = "light",
}: {
  startsAt: string | null | undefined;
  endsAt: string | null | undefined;
  label?: string;
  tone?: "light" | "dark";
}) {
  const now = useNow(1000);
  if (now == null) return null;
  const phase = timingPhase(startsAt, endsAt, now);
  if (phase === "ended" || phase === "unknown") return null;
  const dark = tone === "dark";
  if (phase === "live") {
    return (
      <Box role="status" sx={{ display: "inline-flex", alignItems: "center", gap: 1 }}>
        <LiveDot />
        <Typography sx={{ fontWeight: 700, color: dark ? "#fff" : "success.dark" }}>
          Happening now · ends in {shortDuration(Date.parse(endsAt as string) - now)}
        </Typography>
      </Box>
    );
  }
  const parts = countdownParts(Date.parse(startsAt as string) - now);
  return (
    <Box
      role="timer"
      aria-label={`${label} ${parts.days} days ${parts.hours} hours ${parts.minutes} minutes`}
      sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}
    >
      <Typography
        variant="overline"
        sx={{ lineHeight: 1.2, fontWeight: 700, color: dark ? "rgba(255,255,255,.85)" : "text.secondary" }}
      >
        {label}
      </Typography>
      <Box
        aria-hidden
        sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 1, maxWidth: 360 }}
      >
        {UNITS.map(([key, unit]) => (
          <Box
            key={key}
            sx={{
              textAlign: "center",
              py: 1,
              borderRadius: 1.5,
              bgcolor: dark ? "rgba(10,29,49,.62)" : "action.hover",
              border: "1px solid",
              borderColor: dark ? "rgba(255,255,255,.25)" : "divider",
            }}
          >
            <Typography
              component="span"
              sx={{
                display: "block",
                fontSize: { xs: "1.35rem", sm: "1.6rem" },
                fontWeight: 800,
                lineHeight: 1.1,
                fontVariantNumeric: "tabular-nums",
                color: dark ? "#fff" : "text.primary",
              }}
            >
              {String(parts[key]).padStart(2, "0")}
            </Typography>
            <Typography
              component="span"
              sx={{ fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: ".04em", color: dark ? "rgba(255,255,255,.8)" : "text.secondary" }}
            >
              {unit}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

function LiveDot() {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        width: 10,
        height: 10,
        borderRadius: "50%",
        bgcolor: "error.main",
        flexShrink: 0,
        "@media (prefers-reduced-motion: no-preference)": {
          animation: "uog-live-pulse 1.6s ease-in-out infinite",
        },
        "@keyframes uog-live-pulse": {
          "0%, 100%": { opacity: 1 },
          "50%": { opacity: 0.35 },
        },
      }}
    />
  );
}

/** Per-session timing: "Starts in 2h 15m", "Live now · 25m left" or "Ended". */
export function SessionTimingChip({
  startsAt,
  endsAt,
  status,
}: {
  startsAt: string;
  endsAt: string;
  status?: string;
}) {
  const now = useNow(30_000);
  if (now == null || status === "CANCELLED") return null;
  const phase = timingPhase(startsAt, endsAt, now);
  if (phase === "unknown") return null;
  if (phase === "live") {
    return (
      <Chip
        size="small"
        color="error"
        icon={<Box component="span" sx={{ pl: 0.75, display: "inline-flex" }}><LiveDot /></Box>}
        label={`Live now · ${shortDuration(Date.parse(endsAt) - now)} left`}
        sx={{ fontWeight: 700, "& .MuiChip-icon": { color: "#fff" }, "& .MuiBox-root > span": { bgcolor: "#fff" } }}
      />
    );
  }
  if (phase === "ended") {
    return <Chip size="small" variant="outlined" label="Ended" />;
  }
  const remaining = Date.parse(startsAt) - now;
  return (
    <Chip
      size="small"
      color={remaining < 3_600_000 ? "warning" : "default"}
      variant={remaining < 3_600_000 ? "filled" : "outlined"}
      label={`Starts in ${shortDuration(remaining)}`}
    />
  );
}
