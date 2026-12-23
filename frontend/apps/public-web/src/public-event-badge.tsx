"use client";

import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import GlobalStyles from "@mui/material/GlobalStyles";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { publicFetchInit } from "@uog/ui";
import type { EventParticipantBadge } from "@uog/types";

export function categoryLabel(value: string): string {
  const text = (value || "").replace(/_/g, " ").trim().toLowerCase();
  return text ? text.replace(/\b\w/g, (char) => char.toUpperCase()) : "Participant";
}

export function badgeWhen(badge: EventParticipantBadge): string {
  if (!badge.event_starts_at) return "";
  const timeZone = badge.event_timezone || undefined;
  try {
    const start = new Date(badge.event_starts_at);
    const end = badge.event_ends_at ? new Date(badge.event_ends_at) : null;
    const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone });
    const startDay = day.format(start);
    const endDay = end ? day.format(end) : startDay;
    return startDay === endDay ? startDay : `${startDay} – ${endDay}`;
  } catch {
    return "";
  }
}

export function qrImageSrc(svg: string | undefined): string | null {
  if (!svg || !svg.trimStart().startsWith("<svg")) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => (
    { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[char] as string
  ));
}

/** Greedy word wrap for SVG text, limited to `maxLines` (last line ellipsized). */
export function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = (text || "").trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
    return kept;
  }
  return lines.map((line) => (line.length > maxChars ? `${line.slice(0, maxChars - 1)}…` : line));
}

/** Standalone badge SVG (used for the PNG download). Text is XML-escaped. */
export function badgeSvgDocument(badge: EventParticipantBadge, accent: string): string {
  const width = 600;
  const height = 860;
  const qr = qrImageSrc(badge.qr_svg);
  const title = wrapLines(badge.event_title, 30, 3);
  const name = wrapLines(badge.participant_name, 20, 2);
  const when = badgeWhen(badge);
  const lines: string[] = [];
  lines.push(`<rect width="${width}" height="${height}" rx="28" fill="#ffffff"/>`);
  lines.push(`<rect width="${width}" height="210" rx="28" fill="${escapeXml(accent)}"/>`);
  lines.push(`<rect y="182" width="${width}" height="28" fill="${escapeXml(accent)}"/>`);
  title.forEach((line, index) => {
    lines.push(`<text x="300" y="${70 + index * 40}" text-anchor="middle" font-size="32" font-weight="700" fill="#ffffff">${escapeXml(line)}</text>`);
  });
  name.forEach((line, index) => {
    lines.push(`<text x="300" y="${290 + index * 56}" text-anchor="middle" font-size="50" font-weight="800" fill="#111827">${escapeXml(line)}</text>`);
  });
  let y = 290 + name.length * 56;
  if (badge.organization) {
    lines.push(`<text x="300" y="${y}" text-anchor="middle" font-size="24" fill="#4b5563">${escapeXml(wrapLines(badge.organization, 40, 1)[0])}</text>`);
    y += 40;
  }
  lines.push(`<rect x="200" y="${y - 6}" width="200" height="44" rx="22" fill="${escapeXml(accent)}" fill-opacity="0.12"/>`);
  lines.push(`<text x="300" y="${y + 24}" text-anchor="middle" font-size="22" font-weight="700" fill="${escapeXml(accent)}">${escapeXml(categoryLabel(badge.display_category).toUpperCase())}</text>`);
  if (qr) lines.push(`<image href="${escapeXml(qr)}" x="170" y="${y + 60}" width="260" height="260"/>`);
  const footer = [when, badge.event_venue].filter(Boolean).join(" · ");
  if (footer) lines.push(`<text x="300" y="${y + 360}" text-anchor="middle" font-size="22" fill="#374151">${escapeXml(wrapLines(footer, 44, 1)[0])}</text>`);
  lines.push(`<text x="300" y="${height - 30}" text-anchor="middle" font-size="18" fill="#6b7280">Ref ${escapeXml(badge.reference)}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, Helvetica, sans-serif">${lines.join("")}</svg>`;
}

function fileSlug(value: string): string {
  return (value || "badge").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "badge";
}

async function downloadBadgePng(badge: EventParticipantBadge, accent: string): Promise<void> {
  const svg = badgeSvgDocument(badge, accent);
  const image = new Image();
  image.decoding = "async";
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("The badge image could not be prepared."));
  });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await loaded;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = 600 * scale;
  canvas.height = 860 * scale;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser can't create the badge image.");
  context.scale(scale, scale);
  context.drawImage(image, 0, 0, 600, 860);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The badge image could not be prepared.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileSlug(badge.event_title)}-${fileSlug(badge.participant_name)}-badge.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Printable on-screen badge with Print and Download actions. */
export function ParticipantBadgeCard({ badge, badgeCode }: { badge: EventParticipantBadge; badgeCode?: string }) {
  const theme = useTheme();
  const accent = theme.palette.primary.main;
  const qr = qrImageSrc(badge.qr_svg);
  const when = badgeWhen(badge);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    setError("");
    try {
      await downloadBadgePng(badge, accent);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The badge could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2, alignItems: { xs: "stretch", sm: "flex-start" } }}>
      <GlobalStyles
        styles={{
          "@media print": {
            "body *": { visibility: "hidden" },
            ".uog-print-badge, .uog-print-badge *": { visibility: "visible" },
            ".uog-print-badge": {
              position: "absolute",
              left: 0,
              top: 0,
              margin: "12mm",
              boxShadow: "none !important",
              printColorAdjust: "exact",
              WebkitPrintColorAdjust: "exact",
            },
          },
        }}
      />
      <Box
        className="uog-print-badge"
        data-testid="participant-badge"
        aria-label={`Event badge for ${badge.participant_name}`}
        role="group"
        sx={{
          width: { xs: "100%", sm: 320 },
          maxWidth: 360,
          mx: { xs: "auto", sm: 0 },
          borderRadius: 3,
          overflow: "hidden",
          bgcolor: "#fff",
          color: "#111827",
          border: "1px solid",
          borderColor: "divider",
          boxShadow: "0 12px 32px rgba(15, 23, 42, .12)",
          textAlign: "center",
        }}
      >
        <Box sx={{ bgcolor: accent, color: "#fff", px: 2.5, py: 2.25 }}>
          <Typography sx={{ fontWeight: 700, fontSize: "1.05rem", lineHeight: 1.3, overflowWrap: "anywhere" }}>
            {badge.event_title}
          </Typography>
        </Box>
        <Box sx={{ px: 2.5, pt: 2.5, pb: 2, display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
          <Typography component="p" sx={{ fontSize: "1.6rem", fontWeight: 800, lineHeight: 1.15, overflowWrap: "anywhere" }}>
            {badge.participant_name}
          </Typography>
          {badge.organization ? (
            <Typography sx={{ color: "#4b5563", overflowWrap: "anywhere" }}>{badge.organization}</Typography>
          ) : null}
          <Box
            component="span"
            sx={{
              px: 1.5,
              py: 0.4,
              borderRadius: 999,
              fontSize: "0.75rem",
              fontWeight: 700,
              letterSpacing: ".06em",
              color: accent,
              bgcolor: `color-mix(in srgb, ${accent} 12%, #fff)`,
            }}
          >
            {categoryLabel(badge.display_category).toUpperCase()}
          </Box>
          {qr ? (
            <Box
              component="img"
              src={qr}
              alt="Check-in QR code"
              sx={{ width: 184, height: 184, mt: 1, imageRendering: "pixelated" }}
            />
          ) : null}
          {[when, badge.event_venue].filter(Boolean).length ? (
            <Typography variant="body2" sx={{ color: "#374151" }}>
              {[when, badge.event_venue].filter(Boolean).join(" · ")}
            </Typography>
          ) : null}
          <Typography variant="caption" sx={{ color: "#6b7280" }}>Ref {badge.reference}</Typography>
        </Box>
      </Box>
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Button variant="contained" onClick={() => window.print()}>Print badge</Button>
        <Button variant="outlined" onClick={download} disabled={busy}>
          {busy ? "Preparing…" : "Download PNG"}
        </Button>
      </Box>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {badgeCode ? (
        <Alert severity="info" sx={{ maxWidth: 560 }}>
          Your badge code is <strong>{badgeCode}</strong>. Keep it with the email you registered with to
          find your badge again. Show the QR code at the entrance and at each session.
        </Alert>
      ) : null}
    </Box>
  );
}

/** Find a badge again with the registration email and badge code. */
export function BadgeLookupForm({ slug }: { slug: string }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [badge, setBadge] = useState<EventParticipantBadge | null>(null);

  async function submit(formEvent: React.FormEvent) {
    formEvent.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/site-context/events/${encodeURIComponent(slug)}/badge/`, {
        ...publicFetchInit(),
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const body = await response.json().catch(() => null);
      if (response.status === 429) throw new Error("Too many attempts. Wait a minute and try again.");
      if (!response.ok) {
        const message = body?.non_field_errors?.[0] || body?.detail || body?.email?.[0] || body?.code?.[0];
        throw new Error(typeof message === "string" ? message : "We couldn't find a badge for that email and code.");
      }
      if (!body || typeof body.participant_name !== "string" || "email" in body) {
        throw new Error("The badge could not be shown.");
      }
      setBadge(body as EventParticipantBadge);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "The badge could not be shown.");
    } finally {
      setBusy(false);
    }
  }

  if (badge) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <ParticipantBadgeCard badge={badge} />
        <Button sx={{ alignSelf: "flex-start" }} onClick={() => { setBadge(null); setCode(""); }}>
          Find another badge
        </Button>
      </Box>
    );
  }

  return (
    <Box
      component="form"
      onSubmit={submit}
      aria-label="Find your badge"
      sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 480 }}
    >
      <TextField
        label="Email you registered with"
        type="email"
        value={email}
        onChange={(change) => setEmail(change.target.value)}
        required
        disabled={busy}
        autoComplete="email"
      />
      <TextField
        label="Badge code"
        value={code}
        onChange={(change) => setCode(change.target.value.toUpperCase())}
        required
        disabled={busy}
        placeholder="ABCDE-12345"
        helperText="Shown after you registered."
        slotProps={{ htmlInput: { autoCapitalize: "characters", spellCheck: false, maxLength: 16 } }}
      />
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Button type="submit" variant="contained" disabled={busy} sx={{ alignSelf: "flex-start" }}>
        {busy ? "Looking up…" : "Show my badge"}
      </Button>
    </Box>
  );
}
