"use client";

/**
 * Shared public directory chrome for Staff, Jobs, Documents, Events, and Academics.
 *
 * Keeps search, filter actions, view tabs, loading/empty/error, result rows, and
 * pagination consistent across module list pages without colorful chrome.
 */
import type { FormEvent, ReactNode, Ref } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Skeleton from "@mui/material/Skeleton";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";

import { Pagination } from "./pagination";
import { EmptyState } from "./async-states";

export type PublicDirectoryTab = {
  value: string;
  label: string;
  count?: number | null;
};

export function PublicDirectoryPage({
  title,
  description,
  headingRef,
  headingId,
  children,
}: {
  title: string;
  description?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  headingId?: string;
  children: ReactNode;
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
        maxWidth: 960,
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
      sx={{
        display: "grid",
        gap: 1.5,
        gridTemplateColumns: {
          xs: "1fr",
          md: children ? "minmax(0, 1.6fr) repeat(auto-fit, minmax(150px, 1fr))" : "minmax(0, 1fr) auto",
        },
        alignItems: "end",
        py: 1.5,
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      <TextField
        label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        size="small"
        fullWidth
        placeholder={placeholder}
      />
      {children}
      <Box
        sx={{
          display: "flex",
          gap: 1,
          flexWrap: "wrap",
          gridColumn: { xs: "1", md: children ? "1 / -1" : "auto" },
        }}
      >
        <Button type="submit" variant="contained" color="inherit" disableElevation sx={{ bgcolor: "grey.900", color: "common.white", "&:hover": { bgcolor: "grey.800" } }}>
          {submitLabel}
        </Button>
        {clearEnabled && onClear ? (
          <Button type="button" variant="text" color="inherit" onClick={onClear}>
            Clear
          </Button>
        ) : null}
      </Box>
    </Box>
  );
}

export function PublicDirectoryLoading({ label = "Loading…", rows = 4 }: { label?: string; rows?: number }) {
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

export function PublicDirectoryList({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Box
      component="ul"
      aria-label={label}
      sx={{ listStyle: "none", m: 0, p: 0, borderTop: 1, borderColor: "divider" }}
    >
      {children}
    </Box>
  );
}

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
    <Box
      component="li"
      sx={{
        py: 2,
        borderBottom: 1,
        borderColor: "divider",
        "&:hover": { bgcolor: "action.hover" },
      }}
    >
      {eyebrow ? (
        <Typography
          variant="overline"
          color="text.secondary"
          sx={{ letterSpacing: "0.08em", lineHeight: 1.4 }}
        >
          {eyebrow}
        </Typography>
      ) : null}
      <Typography component="h2" variant="h6" sx={{ fontWeight: 650, fontSize: "1.1rem", mt: 0.25 }}>
        <Link href={href} underline="hover" color="inherit">
          {title}
        </Link>
      </Typography>
      {description ? (
        <Typography color="text.secondary" sx={{ mt: 0.75, lineHeight: 1.6 }}>
          {description}
        </Typography>
      ) : null}
      {meta ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
          {meta}
        </Typography>
      ) : null}
    </Box>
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
