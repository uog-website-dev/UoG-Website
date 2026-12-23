"use client";

/**
 * Shared list-table pieces for the platform screens (Sites, Domains,
 * Organizations, Modules). They reuse the Site content table components so
 * every admin table shows titles, status, dates and row actions the same way.
 */
import Chip from "@mui/material/Chip";

export {
  ContentDate as DateCell,
  ContentRowActions as RowActions,
  ContentTitleCell as TitleCell,
  RowIconAction,
  RowMoreMenu,
} from "@/sites/content-list";
export type { RowMenuAction } from "@/sites/content-list";

export type StatusTone = "default" | "success" | "warning" | "error" | "info" | "primary";

/** Status chip: positive states are filled, everything else is outlined. */
export function StatusChip({ label, tone }: { label: string; tone: StatusTone }) {
  return (
    <Chip
      size="small"
      label={label}
      color={tone}
      variant={tone === "success" || tone === "primary" ? "filled" : "outlined"}
    />
  );
}

/** "IN_REVIEW" → "In review", for status and category codes shown as text. */
export function codeLabel(value: string | null | undefined): string {
  if (!value) return "";
  const words = value.replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
