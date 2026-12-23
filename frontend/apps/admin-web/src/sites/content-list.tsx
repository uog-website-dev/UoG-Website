"use client";

/**
 * Shared building blocks for the Pages and Posts list tables, so both
 * screens show status, titles and row actions the same way.
 */
import { useId, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import Box from "@mui/material/Box";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Link from "next/link";

export type ContentStatus = "DRAFT" | "IN_REVIEW" | "APPROVED" | "PUBLISHED" | "UNPUBLISHED" | "ARCHIVED";

export const CONTENT_STATUSES: readonly ContentStatus[] = [
  "DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED", "UNPUBLISHED", "ARCHIVED",
];

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  DRAFT: "Draft",
  IN_REVIEW: "In review",
  APPROVED: "Approved",
  PUBLISHED: "Published",
  UNPUBLISHED: "Unpublished",
  ARCHIVED: "Archived",
};

const STATUS_COLORS: Record<ContentStatus, "default" | "success" | "warning" | "info"> = {
  DRAFT: "default",
  IN_REVIEW: "warning",
  APPROVED: "info",
  PUBLISHED: "success",
  UNPUBLISHED: "default",
  ARCHIVED: "default",
};

export function ContentStatusChip({ status }: { status: ContentStatus }) {
  return (
    <Chip
      size="small"
      label={CONTENT_STATUS_LABELS[status] ?? status}
      color={STATUS_COLORS[status] ?? "default"}
      variant={status === "PUBLISHED" || status === "IN_REVIEW" || status === "APPROVED" ? "filled" : "outlined"}
    />
  );
}

/** Compact date for table cells; the full date and time is in the tooltip. */
export function ContentDate({ value, empty = "—" }: { value: string | null | undefined; empty?: string }) {
  if (!value) return <Typography variant="body2" color="text.secondary" component="span">{empty}</Typography>;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return <>{value}</>;
  const full = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date);
  return (
    <Tooltip title={full}>
      <Box component="time" dateTime={date.toISOString()} sx={{ fontSize: "0.875rem" }}>
        {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date)}
      </Box>
    </Tooltip>
  );
}

/**
 * Title cell: the title (a link to the editor when editable) with an
 * optional secondary line for the path and badges.
 */
export function ContentTitleCell({
  title,
  href,
  secondary,
  badges,
}: {
  title: string;
  href?: string | null;
  secondary?: ReactNode;
  badges?: ReactNode;
}) {
  return (
    <Box sx={{ display: "grid", gap: 0.25, minWidth: 0, maxWidth: 420 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        {href ? (
          <Typography
            component={Link}
            href={href}
            tabIndex={-1}
            sx={{ fontWeight: 600, color: "text.primary", textDecoration: "none", "&:hover": { color: "primary.main", textDecoration: "underline" } }}
          >
            {title}
          </Typography>
        ) : (
          <Typography component="span" sx={{ fontWeight: 600 }}>{title}</Typography>
        )}
        {badges}
      </Box>
      {secondary ? (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
          {secondary}
        </Typography>
      ) : null}
    </Box>
  );
}

/**
 * Icon-only row action with a tooltip. The accessible name stays the full
 * action label (for example "Delete Admissions"), so keyboard and
 * screen-reader users hear exactly what the action does.
 */
export function RowIconAction({
  label,
  tooltip,
  icon,
  onClick,
  href,
  external = false,
  sameTab = false,
  disabled = false,
  color,
}: {
  label: string;
  tooltip: string;
  icon: ReactElement;
  onClick?: () => void;
  href?: string;
  /** Open in a new tab. Uses a plain anchor for URLs outside the console. */
  external?: boolean;
  /** Open a console link in the current tab instead of a new one. */
  sameTab?: boolean;
  disabled?: boolean;
  color?: "error";
}) {
  const common = { size: "small" as const, "aria-label": label, disabled, color, sx: { color: color ? undefined : "text.secondary" } };
  const button = href
    ? external
      ? <IconButton {...common} component="a" href={href} target="_blank" rel="noopener noreferrer">{icon}</IconButton>
      : sameTab
        ? <IconButton {...common} component={Link} href={href}>{icon}</IconButton>
        : <IconButton {...common} component={Link} href={href} target="_blank" rel="noopener noreferrer">{icon}</IconButton>
    : <IconButton {...common} onClick={onClick}>{icon}</IconButton>;
  // A disabled button does not fire pointer events, so wrap it for the tooltip.
  return <Tooltip title={tooltip}>{disabled ? <span>{button}</span> : button}</Tooltip>;
}

/** Row actions: text buttons for the main steps, icons for the rest. */
export function ContentRowActions({ title, primary, secondary }: { title: string; primary: ReactNode; secondary: ReactNode }) {
  return (
    <Box
      role="group"
      aria-label={`Actions for ${title}`}
      sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 0.5 }}
    >
      {primary}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, ml: 0.5, pl: 0.5, borderLeft: 1, borderColor: "divider" }}>
        {secondary}
      </Box>
    </Box>
  );
}

export interface RowMenuAction {
  key: string;
  label: string;
  icon: ReactElement;
  onClick: () => void;
  disabled?: boolean;
  color?: "error";
}

/** Overflow menu for the less frequent row actions. Renders nothing when empty. */
export function RowMoreMenu({ title, actions }: { title: string; actions: RowMenuAction[] }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const menuId = useId();
  if (actions.length === 0) return null;
  return (
    <>
      <Tooltip title="More actions">
        <IconButton
          size="small"
          aria-label={`More actions for ${title}`}
          aria-haspopup="menu"
          aria-controls={anchor ? menuId : undefined}
          aria-expanded={anchor ? "true" : undefined}
          onClick={(event) => setAnchor(event.currentTarget)}
          sx={{ color: "text.secondary" }}
        >
          <MoreVertIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu
        id={menuId}
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {actions.map((action) => (
          <MenuItem
            key={action.key}
            disabled={action.disabled}
            onClick={() => { setAnchor(null); action.onClick(); }}
            sx={action.color === "error" ? { color: "error.main" } : undefined}
          >
            <ListItemIcon sx={action.color === "error" ? { color: "error.main" } : undefined}>{action.icon}</ListItemIcon>
            <ListItemText>{action.label}</ListItemText>
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
