"use client";

/**
 * Shared public directory chrome for Staff, Jobs, Documents, Events, and Academics.
 *
 * Supports list and card presentations with a muted professional look —
 * divider borders, soft hover, no colorful chrome or heavy shadows.
 */
import type { FormEvent, ReactNode, Ref } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Skeleton from "@mui/material/Skeleton";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";

import { Pagination } from "./pagination";
import { EmptyState } from "./async-states";

export type PublicDirectoryTab = {
  value: string;
  label: string;
  count?: number | null;
};

export type PublicDirectoryPresentation = "list" | "cards";

export function parsePublicDirectoryPresentation(
  value: string | null | undefined,
  fallback: PublicDirectoryPresentation = "cards",
): PublicDirectoryPresentation {
  if (value === "list" || value === "LIST") return "list";
  if (value === "cards" || value === "CARDS" || value === "card") return "cards";
  return fallback;
}

export function PublicDirectoryPage({
  title,
  description,
  headingRef,
  headingId,
  children,
  wide = false,
}: {
  title: string;
  description?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  headingId?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Box
      component="section"
      aria-labelledby={headingId}
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 2.5,
        width: "100%",
        maxWidth: wide ? 1120 : 960,
        mx: "auto",
      }}
    >
      <Box>
        <Box
          ref={headingRef}
          id={headingId}
          tabIndex={-1}
          component="h1"
          sx={{
            m: 0,
            fontWeight: 700,
            letterSpacing: "-0.02em",
            color: "text.primary",
            fontSize: { xs: "1.75rem", sm: "2rem" },
            lineHeight: 1.25,
            outline: "none",
          }}
        >
          {title}
        </Box>
        {description ? (
          <Typography color="text.secondary" sx={{ mt: 1, maxWidth: 640, lineHeight: 1.6 }}>
            {description}
          </Typography>
        ) : null}
      </Box>
      {children}
    </Box>
  );
}

export function PublicDirectoryTabs({
  value,
  tabs,
  onChange,
  ariaLabel,
}: {
  value: string;
  tabs: PublicDirectoryTab[];
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  return (
    <Tabs
      value={value}
      onChange={(_, next: string) => onChange(next)}
      aria-label={ariaLabel}
      textColor="inherit"
      indicatorColor="primary"
      variant="scrollable"
      allowScrollButtonsMobile
      sx={{
        minHeight: 44,
        borderBottom: 1,
        borderColor: "divider",
        "& .MuiTab-root": {
          minHeight: 44,
          textTransform: "none",
          fontWeight: 600,
          color: "text.secondary",
          "&.Mui-selected": { color: "text.primary" },
        },
      }}
    >
      {tabs.map((tab) => (
        <Tab
          key={tab.value}
          value={tab.value}
          label={
            typeof tab.count === "number"
              ? `${tab.label} (${tab.count})`
              : tab.label
          }
        />
      ))}
    </Tabs>
  );
}

export function PublicDirectorySearch({
  label,
  value,
  onChange,
  onSubmit,
  onClear,
  placeholder,
  clearEnabled = false,
  children,
  submitLabel = "Search",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClear?: () => void;
  placeholder?: string;
  clearEnabled?: boolean;
  children?: ReactNode;
  submitLabel?: string;
}) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <Box
      component="form"
      role="search"
      aria-label={label}
      onSubmit={handleSubmit}
      sx={{ display: "grid", gap: 1.5, py: 1.5, borderBottom: 1, borderColor: "divider" }}
    >
      {/* The keyword search keeps a full row so it never shrinks behind filters. */}
      <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: { xs: "wrap", sm: "nowrap" } }}>
        <TextField
          label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          size="small"
          fullWidth
          placeholder={placeholder}
          sx={{ flex: "1 1 260px" }}
        />
        <Box sx={{ display: "flex", gap: 1, flexShrink: 0 }}>
          <Button
            type="submit"
            variant="contained"
            color="inherit"
            disableElevation
            sx={{ bgcolor: "grey.900", color: "common.white", "&:hover": { bgcolor: "grey.800" }, minHeight: 40 }}
          >
            {submitLabel}
          </Button>
          {clearEnabled && onClear ? (
            <Button type="button" variant="text" color="inherit" onClick={onClear} sx={{ minHeight: 40 }}>
              Clear
            </Button>
          ) : null}
        </Box>
      </Box>
      {children ? (
        <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(auto-fill, minmax(180px, 1fr))" } }}>
          {children}
        </Box>
      ) : null}
    </Box>
  );
}

export function PublicDirectoryViewToggle({
  value,
  onChange,
  label = "Result layout",
}: {
  value: PublicDirectoryPresentation;
  onChange: (value: PublicDirectoryPresentation) => void;
  label?: string;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: "flex-end",
        alignItems: "center",
        gap: 1,
      }}
    >
      <Typography variant="body2" color="text.secondary" sx={{ display: { xs: "none", sm: "block" } }}>
        View
      </Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={value}
        aria-label={label}
        onChange={(_, next: PublicDirectoryPresentation | null) => {
          if (next) onChange(next);
        }}
        sx={{
          bgcolor: "background.paper",
          border: 1,
          borderColor: "divider",
          "& .MuiToggleButton-root": {
            px: 1.5,
            py: 0.5,
            textTransform: "none",
            fontWeight: 600,
            color: "text.secondary",
            border: 0,
            "&.Mui-selected": {
              color: "text.primary",
              bgcolor: "action.selected",
            },
          },
        }}
      >
        <ToggleButton value="cards">Cards</ToggleButton>
        <ToggleButton value="list">List</ToggleButton>
      </ToggleButtonGroup>
    </Box>
  );
}

export function PublicDirectoryLoading({
  label = "Loading…",
  rows = 4,
  presentation = "cards",
}: {
  label?: string;
  rows?: number;
  presentation?: PublicDirectoryPresentation;
}) {
  if (presentation === "cards") {
    return (
      <Box aria-busy="true" sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Typography role="status" color="text.secondary" variant="body2">
          {label}
        </Typography>
        <Box
          sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 1fr))" },
          }}
        >
          {Array.from({ length: Math.max(rows, 3) }, (_, index) => (
            <Skeleton key={index} variant="rectangular" height={168} sx={{ borderRadius: 1.5 }} />
          ))}
        </Box>
      </Box>
    );
  }

  return (
    <Box aria-busy="true" sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Typography role="status" color="text.secondary" variant="body2">
        {label}
      </Typography>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} variant="rectangular" height={72} sx={{ borderRadius: 1 }} />
      ))}
    </Box>
  );
}

export function PublicDirectoryError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Alert
      severity="error"
      variant="outlined"
      action={
        onRetry ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    >
      {message}
    </Alert>
  );
}

export function PublicDirectoryEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return <EmptyState title={title} description={description} action={action} />;
}

export function PublicDirectoryResults({
  label,
  presentation = "cards",
  columns = 3,
  children,
}: {
  label: string;
  presentation?: PublicDirectoryPresentation;
  columns?: 2 | 3;
  children: ReactNode;
}) {
  const isCards = presentation === "cards";
  return (
    <Box
      component="ul"
      aria-label={label}
      data-presentation={presentation}
      sx={{
        listStyle: "none",
        m: 0,
        p: 0,
        display: "grid",
        gap: isCards ? 2 : 0,
        gridTemplateColumns: isCards
          ? {
              xs: "1fr",
              sm: "repeat(2, minmax(0, 1fr))",
              lg: columns === 2 ? "repeat(2, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
            }
          : "1fr",
        borderTop: isCards ? 0 : 1,
        borderColor: "divider",
      }}
    >
      {children}
    </Box>
  );
}

/** @deprecated Prefer PublicDirectoryResults */
export function PublicDirectoryList({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <PublicDirectoryResults label={label} presentation="list">
      {children}
    </PublicDirectoryResults>
  );
}

export function PublicDirectoryItem({
  href,
  eyebrow,
  title,
  description,
  meta,
  media,
  actions,
  presentation = "cards",
  "data-testid": dataTestId,
}: {
  href?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  meta?: ReactNode;
  media?: ReactNode;
  actions?: ReactNode;
  presentation?: PublicDirectoryPresentation;
  "data-testid"?: string;
}) {
  const isCards = presentation === "cards";
  const titleNode = href ? (
    <Link href={href} underline="hover" color="inherit">
      {title}
    </Link>
  ) : (
    title
  );

  return (
    <Box
      component="li"
      data-testid={dataTestId}
      sx={
        isCards
          ? {
              display: "flex",
              flexDirection: "column",
              gap: 1.25,
              minWidth: 0,
              height: "100%",
              p: 2.25,
              border: 1,
              borderColor: "divider",
              borderRadius: 1.5,
              bgcolor: "background.paper",
              transition: "border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease",
              "&:hover": {
                borderColor: "text.disabled",
                boxShadow: "0 8px 24px rgba(15, 23, 42, 0.06)",
                transform: "translateY(-1px)",
              },
            }
          : {
              display: "flex",
              gap: 2,
              alignItems: "flex-start",
              py: 2,
              borderBottom: 1,
              borderColor: "divider",
              minWidth: 0,
              "&:hover": { bgcolor: "action.hover" },
            }
      }
    >
      {media ? (
        <Box
          sx={{
            flexShrink: 0,
            width: isCards ? "100%" : 64,
            display: "flex",
            justifyContent: isCards ? "flex-start" : "center",
            mb: isCards ? 0.25 : 0,
          }}
        >
          {media}
        </Box>
      ) : null}

      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 0.75, flex: 1 }}>
        {eyebrow ? (
          <Typography
            variant="overline"
            color="text.secondary"
            sx={{ letterSpacing: "0.08em", lineHeight: 1.4 }}
          >
            {eyebrow}
          </Typography>
        ) : null}
        <Typography
          component="h2"
          variant="h6"
          sx={{
            fontWeight: 650,
            fontSize: isCards ? "1.05rem" : "1.1rem",
            lineHeight: 1.35,
            m: 0,
            overflowWrap: "anywhere",
          }}
        >
          {titleNode}
        </Typography>
        {description ? (
          <Typography
            color="text.secondary"
            sx={{
              lineHeight: 1.6,
              display: "-webkit-box",
              WebkitLineClamp: isCards ? 3 : 4,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {description}
          </Typography>
        ) : null}
        {meta ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: isCards ? "auto" : 0 }}>
            {meta}
          </Typography>
        ) : null}
        {actions ? (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, mt: 0.5 }}>{actions}</Box>
        ) : null}
      </Box>
    </Box>
  );
}

/** @deprecated Prefer PublicDirectoryItem */
export function PublicDirectoryRow({
  href,
  eyebrow,
  title,
  description,
  meta,
}: {
  href: string;
  eyebrow?: string;
  title: string;
  description?: string;
  meta?: ReactNode;
}) {
  return (
    <PublicDirectoryItem
      href={href}
      eyebrow={eyebrow}
      title={title}
      description={description}
      meta={meta}
      presentation="list"
    />
  );
}

export function PublicDirectoryPagination({
  page,
  count,
  pageSize,
  onPageChange,
  label,
  disabled,
}: {
  page: number;
  count: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  label?: string;
  disabled?: boolean;
}) {
  if (count <= 0) return null;
  return (
    <Box sx={{ borderTop: 1, borderColor: "divider", mt: 1 }}>
      <Pagination
        page={page}
        count={count}
        pageSize={pageSize}
        onPageChange={onPageChange}
        label={label}
        disabled={disabled}
      />
    </Box>
  );
}
