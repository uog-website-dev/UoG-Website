/**
 * The one page header used by every admin screen.
 *
 * Platform and Site screens share the same order and spacing: optional
 * breadcrumb, a single `h1` title (with an optional status chip beside it),
 * a short plain-language description, and the screen's main actions on the
 * right. Keeping it in one place stops headings drifting in size, weight and
 * level from screen to screen.
 *
 * No hooks, so server pages can render it directly.
 */
import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

import { Breadcrumb, type BreadcrumbItem } from "@/breadcrumb";

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Trail ending in the current screen. Omit inside Site screens: the Site frame already shows it. */
  breadcrumb?: BreadcrumbItem[];
  /** Status chips or similar, shown beside the title. */
  status?: ReactNode;
  /** Primary actions for the screen, aligned right on wide screens. */
  actions?: ReactNode;
  /** Section navigation (tabs or links) shown under the title. */
  children?: ReactNode;
  headingId?: string;
}

export function PageHeader({ title, description, breadcrumb, status, actions, children, headingId }: PageHeaderProps) {
  return (
    <Box component="header" sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Box>
      {breadcrumb ? <Breadcrumb items={breadcrumb} /> : null}
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 2,
        }}
      >
        <Box sx={{ minWidth: 0, flex: "1 1 320px" }}>
          <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.25 }}>
            <Typography id={headingId} variant="h4" component="h1" sx={{ overflowWrap: "anywhere" }}>
              {title}
            </Typography>
            {status}
          </Box>
          {description ? (
            <Typography color="text.secondary" sx={{ mt: 0.5, maxWidth: 760 }}>
              {description}
            </Typography>
          ) : null}
        </Box>
        {actions ? (
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>{actions}</Box>
        ) : null}
      </Box>
      </Box>
      {children}
    </Box>
  );
}

export interface PanelFrameProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /**
   * True when the panel is the whole screen (a Site section): the title
   * becomes the page `h1` above the card. False when it is embedded in
   * another screen: the title is an `h2` inside the card.
   */
  asPage?: boolean;
  /** `data-*` attributes for the card (used by performance probes). */
  dataAttributes?: Record<`data-${string}`, string>;
  children: ReactNode;
}

/** A content card with a consistent heading row, used as a page or embedded. */
export function PanelFrame({ title, description, actions, asPage = false, dataAttributes, children }: PanelFrameProps) {
  const card = (
    <Paper
      variant="outlined"
      {...(dataAttributes as object)}
      sx={{ borderRadius: 3, p: { xs: 2, sm: 3 }, display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}
    >
      {asPage ? null : (
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h5" component="h2">{title}</Typography>
            {description ? <Typography variant="body2" color="text.secondary">{description}</Typography> : null}
          </Box>
          {actions ? <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>{actions}</Box> : null}
        </Box>
      )}
      {children}
    </Paper>
  );
  if (!asPage) return card;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
      <PageHeader title={title} description={description} actions={actions} />
      {card}
    </Box>
  );
}
