"use client";

import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { STAFF_SOCIAL_PLATFORMS } from "@uog/types";
import type { StaffSocialLink, StaffSocialPlatform } from "@uog/types";

const platformByValue = new Map(STAFF_SOCIAL_PLATFORMS.map((row) => [row.value, row]));

function hostMatches(url: string, platform: StaffSocialPlatform): boolean {
  const allowed: Record<StaffSocialPlatform, string[]> = {
    LINKEDIN: ["linkedin.com"],
    X: ["x.com", "twitter.com"],
    FACEBOOK: ["facebook.com", "fb.com"],
    INSTAGRAM: ["instagram.com"],
    YOUTUBE: ["youtube.com", "youtu.be"],
    TELEGRAM: ["t.me", "telegram.me"],
    TIKTOK: ["tiktok.com"],
    GITHUB: ["github.com"],
    RESEARCHGATE: ["researchgate.net"],
    ACADEMIA: ["academia.edu"],
  };
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return parsed.protocol === "https:" && allowed[platform].some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

/** Quick check shown while typing; the API applies the same rule on save. */
export function socialLinkProblem(link: StaffSocialLink): string | null {
  if (!link.url.trim()) return null;
  const platform = platformByValue.get(link.platform);
  if (!platform) return "Choose a platform.";
  return hostMatches(link.url.trim(), link.platform) ? null : `Use an https:// address on ${platform.host}.`;
}

export function socialLinksHaveProblems(links: StaffSocialLink[]): boolean {
  return links.some((link) => socialLinkProblem(link) !== null);
}

export function socialPlatformLabel(platform: StaffSocialPlatform): string {
  return platformByValue.get(platform)?.label ?? platform;
}

export function StaffSocialLinksField({
  value,
  onChange,
  disabled = false,
  error,
}: {
  value: StaffSocialLink[];
  onChange: (next: StaffSocialLink[]) => void;
  disabled?: boolean;
  error?: string;
}) {
  const used = new Set(value.map((row) => row.platform));
  const nextPlatform = STAFF_SOCIAL_PLATFORMS.find((row) => !used.has(row.value))?.value;

  const update = (index: number, patch: Partial<StaffSocialLink>) =>
    onChange(value.map((row, position) => (position === index ? { ...row, ...patch } : row)));

  return (
    <Box sx={{ display: "grid", gap: 1.5 }}>
      {value.length === 0 ? (
        <Typography variant="body2" color="text.secondary">No social media links yet.</Typography>
      ) : null}
      {value.map((link, index) => {
        const platform = platformByValue.get(link.platform);
        const problem = socialLinkProblem(link);
        return (
          <Box
            key={`${link.platform}-${index}`}
            sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", sm: "200px 1fr auto" }, alignItems: "start" }}
          >
            <TextField
              select
              size="small"
              label="Platform"
              value={link.platform}
              onChange={(event) => update(index, { platform: event.target.value as StaffSocialPlatform })}
              disabled={disabled}
            >
              {STAFF_SOCIAL_PLATFORMS.map((row) => (
                <MenuItem key={row.value} value={row.value} disabled={row.value !== link.platform && used.has(row.value)}>
                  {row.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              label={`${platform?.label ?? "Profile"} link`}
              placeholder={platform?.example}
              value={link.url}
              onChange={(event) => update(index, { url: event.target.value })}
              error={Boolean(problem)}
              helperText={problem ?? " "}
              disabled={disabled}
              inputProps={{ inputMode: "url" }}
            />
            <Tooltip title="Remove link">
              <span>
                <IconButton
                  aria-label={`Remove ${platform?.label ?? "social"} link`}
                  onClick={() => onChange(value.filter((_, position) => position !== index))}
                  disabled={disabled}
                  sx={{ mt: 0.25 }}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        );
      })}
      {error ? <Typography variant="body2" color="error" role="alert">{error}</Typography> : null}
      {nextPlatform ? (
        <Box>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddIcon />}
            disabled={disabled}
            onClick={() => onChange([...value, { platform: nextPlatform, url: "" }])}
          >
            Add social link
          </Button>
        </Box>
      ) : null}
    </Box>
  );
}
