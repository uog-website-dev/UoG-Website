"use client";

import AddIcon from "@mui/icons-material/Add";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import CancelOutlinedIcon from "@mui/icons-material/CancelOutlined";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import PublishOutlinedIcon from "@mui/icons-material/PublishOutlined";
import StarBorderIcon from "@mui/icons-material/StarBorder";
import StarIcon from "@mui/icons-material/Star";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { EventStatus, SiteEventRecord } from "@uog/types";
import type { ApiError } from "@uog/api-client";
import { ConfirmDialog, DataTable, FormErrorSummary, Pagination, SelectFilter, TextFilter, fieldErrorsFrom, useToast } from "@uog/ui";
import type { TableColumn } from "@uog/ui";
import { DateCell, RowActions, RowMoreMenu, StatusChip, TitleCell, codeLabel } from "@/admin/list-table";
import type { RowMenuAction, StatusTone } from "@/admin/list-table";
import { normalizeApiError } from "@/organizations/contract";
import { listSiteEventCategories } from "@/app/sites/event-actions";
import { eventWorkflow, listSiteEvents, updateSiteEvent } from "@/app/sites/event-record-actions";
import { createStarterEvent, listEventStarters } from "@/app/sites/event-manager-actions";
import type { EventStarter } from "@/app/sites/event-manager-actions";
import { useSiteQuery } from "@/data/query-cache";
import { useDebouncedValue } from "@/data/use-debounced-value";
import { eventAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteEventsNav } from "@/sites/site-events-nav";
import { SiteEventEditorPage } from "./site-event-editor";

const PAGE_SIZE = 20;

const STATUS_TEXT: Record<EventStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Draft", tone: "default" },
  PUBLISHED: { label: "Published", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "warning" },
  ARCHIVED: { label: "Archived", tone: "default" },
};

const LIFECYCLE_TEXT: Record<string, string> = {
  UPCOMING: "Upcoming",
  IN_PROGRESS: "Happening now",
  PAST: "Ended",
  UNKNOWN: "Dates not set",
};

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

function eventEtag(siteId: number, event: SiteEventRecord) {
  return `"site-event-${siteId}-${event.id}-v${event.version}"`;
}

export function registrationText(event: SiteEventRecord): string {
  if (!event.registration_required) return "Open attendance";
  const summary = event.registration_summary;
  const confirmed = summary?.confirmed ?? 0;
  const capacity = event.registration_capacity;
  const base = capacity ? `${confirmed} / ${capacity} registered` : `${confirmed} registered`;
  return summary?.waitlisted ? `${base} · ${summary.waitlisted} waitlisted` : base;
}

/** Use the user's own capability list: Site Administrators manage every Event. */
export function useIsEventsAdmin(): boolean {
  const { permissions } = useSiteAdmin();
  return permissions.includes("sites.update");
}

export function SiteEventsList() {
  const { site } = useSiteAdmin();
  const isAdmin = useIsEventsAdmin();
  const router = useRouter();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [archiving, setArchiving] = useState<SiteEventRecord | null>(null);
  const [startersOpen, setStartersOpen] = useState(false);

  const categories = useSiteQuery(site.id, "event-categories", {}, async () =>
    unwrap(await listSiteEventCategories(site.id)),
  );
  const appliedSearch = useDebouncedValue(search);
  const listed = useSiteQuery(
    site.id,
    "events",
    { search: appliedSearch, status, category, page, refresh },
    async () =>
      unwrap(await listSiteEvents(site.id, {
        search: appliedSearch || undefined,
        status: status || undefined,
        category: category || undefined,
        page,
        page_size: PAGE_SIZE,
      })),
  );

  async function runAction(event: SiteEventRecord, action: "duplicate" | "archive" | "publish" | "cancel") {
    setBusyId(event.id);
    setError(null);
    const result = await eventWorkflow(
      site.id,
      event.id,
      action,
      action === "duplicate" ? undefined : eventEtag(site.id, event),
      action === "cancel" ? { notice: "This Event has been cancelled." } : {},
    );
    setBusyId(null);
    setArchiving(null);
    if (!result.ok) {
      setError(normalizeApiError(result.error));
      return;
    }
    if (action === "duplicate") {
      toast.success("Event duplicated as a draft.");
      router.push(`${eventAdminHref(site.id)}/${result.data.data.id}/edit`);
      return;
    }
    toast.success({ publish: "Event published.", cancel: "Event cancelled.", archive: "Event archived." }[action]);
    setRefresh((value) => value + 1);
  }

  async function toggleFeatured(event: SiteEventRecord) {
    setBusyId(event.id);
    setError(null);
    const next = !event.is_featured;
    const result = await updateSiteEvent(site.id, event.id, eventEtag(site.id, event), { is_featured: next });
    setBusyId(null);
    if (!result.ok) {
      setError(normalizeApiError(result.error));
      return;
    }
    toast.success(next ? "Added to the featured slider." : "Removed from the featured slider.");
    setRefresh((value) => value + 1);
  }

  const rows = listed.data?.results ?? [];
  const count = listed.data?.count ?? 0;
  const fields = fieldErrorsFrom(error);
  const filtered = Boolean(appliedSearch || status || category);
  const editHref = (event: SiteEventRecord) => `${eventAdminHref(site.id)}/${event.id}/edit`;

  const columns: TableColumn<SiteEventRecord>[] = [
    {
      field: "title",
      header: "Event",
      wrap: true,
      minWidth: 280,
      render: (event) => (
        <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <TitleCell
              title={event.title || "Untitled event"}
              href={editHref(event)}
              secondary={[event.venue, event.slug ? `/${event.slug}` : null].filter(Boolean).join(" · ")}
            />
          </Box>
          {event.is_featured ? (
            <Chip size="small" color="primary" icon={<StarIcon />} label="Featured" sx={{ flexShrink: 0 }} />
          ) : null}
        </Box>
      ),
    },
    {
      field: "starts_at",
      header: "Starts",
      render: (event) => (
        <Box sx={{ display: "grid", gap: 0.25 }}>
          <DateCell value={event.starts_at} empty="Not scheduled" />
          <Typography variant="caption" color="text.secondary">{LIFECYCLE_TEXT[event.lifecycle] ?? codeLabel(event.lifecycle)}</Typography>
        </Box>
      ),
    },
    {
      field: "category_name",
      header: "Category",
      wrap: true,
      minWidth: 120,
      render: (event) => event.category_name || "—",
    },
    {
      field: "registration_summary",
      header: "Registration",
      wrap: true,
      minWidth: 150,
      render: (event) => <Typography variant="body2">{registrationText(event)}</Typography>,
    },
    {
      field: "status",
      header: "Status",
      render: (event) => {
        const text = STATUS_TEXT[event.status] ?? { label: codeLabel(event.status), tone: "default" as const };
        return <StatusChip label={text.label} tone={text.tone} />;
      },
    },
  ];

  function renderActions(event: SiteEventRecord) {
    const busy = busyId === event.id;
    const title = event.title || "Untitled event";
    const menu: RowMenuAction[] = [
      { key: "preview", label: "Preview", icon: <VisibilityOutlinedIcon fontSize="small" />, onClick: () => router.push(`${eventAdminHref(site.id)}/${event.id}/preview`) },
    ];
    if (event.status === "DRAFT" || event.status === "CANCELLED") {
      menu.push({ key: "publish", label: "Publish", icon: <PublishOutlinedIcon fontSize="small" />, disabled: busy, onClick: () => void runAction(event, "publish") });
    }
    if (event.status === "PUBLISHED") {
      menu.push({ key: "cancel", label: "Cancel event", icon: <CancelOutlinedIcon fontSize="small" />, disabled: busy, onClick: () => void runAction(event, "cancel") });
    }
    if (isAdmin) {
      menu.push({
        key: "feature",
        label: event.is_featured ? "Remove from featured" : "Feature on events page",
        icon: event.is_featured ? <StarBorderIcon fontSize="small" /> : <StarIcon fontSize="small" />,
        disabled: busy,
        onClick: () => void toggleFeatured(event),
      });
      menu.push({ key: "duplicate", label: "Duplicate", icon: <ContentCopyIcon fontSize="small" />, disabled: busy, onClick: () => void runAction(event, "duplicate") });
      if (event.status !== "ARCHIVED") {
        menu.push({ key: "archive", label: "Archive", icon: <ArchiveOutlinedIcon fontSize="small" />, color: "error", disabled: busy, onClick: () => setArchiving(event) });
      }
    }
    return (
      <RowActions
        title={title}
        primary={<Button component={Link} href={editHref(event)} size="small" variant="outlined" aria-label={`Edit ${title}`}>Edit</Button>}
        secondary={<RowMoreMenu title={title} actions={menu} />}
      />
    );
  }

  return (
    <Stack spacing={3}>
      <SiteEventsNav
        title={isAdmin ? "All Events" : "My Events"}
        description={isAdmin ? undefined : "Events an administrator has assigned to you."}
      />
      {error ? (
        Object.keys(fields).length > 0
          ? <FormErrorSummary errors={fields} />
          : <Alert severity="error" onClose={() => setError(null)}>{error.message}</Alert>
      ) : null}
      {isAdmin ? (
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          <Button component={Link} href={eventAdminHref(site.id, "/new")} variant="contained" startIcon={<AddIcon />}>Add New Event</Button>
          <Button variant="outlined" startIcon={<AutoAwesomeOutlinedIcon />} onClick={() => setStartersOpen(true)}>Start from a template</Button>
        </Box>
      ) : null}

      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box
          role="search"
          aria-label="Event filters"
          sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr 1fr" }, p: { xs: 1.5, sm: 2.5 } }}
        >
          <TextFilter label="Search" placeholder="Title, summary or address" value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <SelectFilter
            label="Status"
            allLabel="All statuses"
            value={status}
            onChange={(value) => { setStatus(value); setPage(1); }}
            options={(Object.keys(STATUS_TEXT) as EventStatus[]).map((code) => ({ value: code, label: STATUS_TEXT[code].label }))}
          />
          <SelectFilter
            label="Category"
            allLabel="All categories"
            value={category}
            onChange={(value) => { setCategory(value); setPage(1); }}
            options={(categories.data ?? []).filter((row) => row.is_active).map((row) => ({ value: row.id, label: row.name }))}
          />
        </Box>
        <Box role="region" aria-label="Events table" tabIndex={0} sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<SiteEventRecord>
            caption={isAdmin ? "Events" : "My events"}
            columns={columns}
            rows={rows}
            getRowKey={(event) => event.id}
            renderActions={renderActions}
            loading={!listed.data && !listed.error}
            error={listed.error ? normalizeApiError(listed.error) : null}
            onRetry={() => setRefresh((value) => value + 1)}
            emptyState={(
              <Box sx={{ p: 3, display: "grid", gap: 1.5, justifyItems: "start" }}>
                <Typography role="status" color="text.secondary">
                  {filtered
                    ? "No events match these filters."
                    : isAdmin
                      ? "There are no events yet."
                      : "No events have been assigned to you yet. Ask a site administrator to assign you to an event."}
                </Typography>
                {!filtered && isAdmin ? (
                  <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                    <Button component={Link} href={eventAdminHref(site.id, "/new")} variant="contained" size="small">Add the first event</Button>
                    <Button size="small" variant="outlined" onClick={() => setStartersOpen(true)}>Start from a template</Button>
                  </Box>
                ) : null}
              </Box>
            )}
          />
        </Box>
        {count > 0 ? (
          <Box sx={{ borderTop: 1, borderColor: "divider", px: 1 }}>
            <Pagination page={page} count={count} pageSize={PAGE_SIZE} onPageChange={setPage} label="Event pagination" disabled={!listed.data} />
          </Box>
        ) : null}
      </Paper>

      <ConfirmDialog
        open={archiving !== null}
        title="Archive this event?"
        description="It is removed from the public events page and kept on record. Registrations and attendance stay available in reports."
        confirmLabel="Archive event"
        confirmColor="error"
        pending={busyId !== null}
        onConfirm={() => { if (archiving) void runAction(archiving, "archive"); }}
        onCancel={() => { if (busyId === null) setArchiving(null); }}
      >
        {archiving ? <Typography variant="body2"><strong>{archiving.title || "Untitled event"}</strong></Typography> : null}
      </ConfirmDialog>

      {isAdmin ? (
        <EventStarterDialog
          siteId={site.id}
          open={startersOpen}
          onClose={() => setStartersOpen(false)}
          onCreated={(event) => {
            setStartersOpen(false);
            toast.success("Starter event created as a draft. Review the details, then publish it.");
            router.push(`${eventAdminHref(site.id)}/${event.id}/edit`);
          }}
        />
      ) : null}
    </Stack>
  );
}

function EventStarterDialog({
  siteId,
  open,
  onClose,
  onCreated,
}: {
  siteId: number;
  open: boolean;
  onClose: () => void;
  onCreated: (event: SiteEventRecord) => void;
}) {
  const [starters, setStarters] = useState<EventStarter[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setLoadError("");
    const result = await listEventStarters(siteId);
    if (!result.ok) {
      setLoadError(result.error.message || "Templates could not be loaded.");
      return;
    }
    setStarters(result.data);
  }

  async function create(key: string) {
    setBusyKey(key);
    setError("");
    const result = await createStarterEvent(siteId, key);
    setBusyKey(null);
    if (!result.ok) {
      setError(result.error.message || "The event could not be created.");
      return;
    }
    onCreated(result.data);
  }

  return (
    <Dialog
      open={open}
      onClose={busyKey ? undefined : onClose}
      maxWidth="md"
      fullWidth
      aria-labelledby="event-starter-title"
      TransitionProps={{ onEnter: () => { if (!starters) void load(); } }}
    >
      <DialogTitle id="event-starter-title">Start from a template</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2 }}>
        <Typography color="text.secondary">
          Creates a draft event with a ready-made schedule and registration settings. Change the title, dates, rooms
          and speakers, then publish it.
        </Typography>
        {loadError ? <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void load()}>Retry</Button>}>{loadError}</Alert> : null}
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!starters && !loadError ? <Typography role="status">Loading templates…</Typography> : null}
        {starters ? (
          <Box
            component="ul"
            aria-label="Event templates"
            sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" } }}
          >
            {starters.map((starter) => (
              <Paper component="li" key={starter.key} variant="outlined" sx={{ p: 2, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1 }}>
                <Typography component="h3" sx={{ fontWeight: 700 }}>{starter.label}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>{starter.description}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {starter.days === 1 ? "1 day" : `${starter.days} days`} · {starter.sessions} sessions
                </Typography>
                <Button
                  variant="contained"
                  size="small"
                  disabled={busyKey !== null}
                  onClick={() => void create(starter.key)}
                  aria-label={`Use the ${starter.label} template`}
                >
                  {busyKey === starter.key ? "Creating…" : "Use this template"}
                </Button>
              </Paper>
            ))}
          </Box>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busyKey !== null}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

export function SiteEventsNew() {
  const { site } = useSiteAdmin();
  return <SiteEventEditorPage siteId={site.id} mode="create" />;
}

export { SiteEventEditorPage };
