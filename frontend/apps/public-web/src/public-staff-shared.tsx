"use client";

import Avatar from "@mui/material/Avatar";
import { alpha } from "@mui/material/styles";
import type { PublicStaffProfile } from "@uog/types";

/** Public wording for staff categories; unknown codes are shown in plain words. */
export const STAFF_CATEGORY_LABELS: Record<string, string> = {
  FACULTY: "Faculty",
  ACADEMIC_STAFF: "Academic staff",
  ADMINISTRATIVE: "Administrative staff",
  RESEARCH: "Research staff",
  OTHER: "Staff",
};

export function staffCategoryLabel(code: string | null | undefined): string {
  if (!code) return "";
  if (STAFF_CATEGORY_LABELS[code]) return STAFF_CATEGORY_LABELS[code];
  const words = code.replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const HONORIFICS = new Set([
  "mr", "mrs", "ms", "miss", "dr", "prof", "professor", "ato", "w/ro", "w/t", "eng", "engr", "sir", "rev",
  "assoc", "asst", "phd", "msc", "bsc",
]);

/** Initials from a person's name, ignoring titles such as "Dr." or "Prof.". */
export function staffInitials(name: string): string {
  const words = name
    .replace(/\(.*?\)/g, " ")
    .split(/[\s,]+/)
    .map((word) => word.trim())
    .filter(Boolean)
    .filter((word) => !HONORIFICS.has(word.toLowerCase().replace(/\.$/, "")));
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => word.charAt(0).toUpperCase()).join("") || "?";
}

export function primaryStaffAffiliation(profile: PublicStaffProfile) {
  const rows = profile.affiliations ?? [];
  return rows.find((row) => row.is_primary) ?? rows[0] ?? null;
}

/** Round photo, or initials on the site's primary colour when there is no public photo. */
export function StaffAvatar({
  name,
  src,
  alt,
  size = 72,
  decorative = false,
}: {
  name: string;
  src?: string | null;
  alt?: string | null;
  size?: number;
  decorative?: boolean;
}) {
  return (
    <Avatar
      src={src || undefined}
      alt={decorative ? "" : alt || name}
      aria-hidden={decorative || !src ? true : undefined}
      sx={(theme) => ({
        width: size,
        height: size,
        fontSize: size / 2.6,
        fontWeight: 600,
        bgcolor: alpha(theme.palette.primary.main, 0.12),
        color: "primary.main",
        border: 1,
        borderColor: "divider",
        "& img": { objectFit: "cover" },
      })}
    >
      {staffInitials(name)}
    </Avatar>
  );
}

/** "2020-01-15" → "Jan 2020"; a bare year stays a year. */
export function staffMonthYear(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const text = String(value);
  if (/^\d{4}$/.test(text)) return text;
  const date = new Date(`${text.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return text;
  return new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
