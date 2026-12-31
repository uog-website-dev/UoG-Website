"use client";

import PersonAddAltOutlinedIcon from "@mui/icons-material/PersonAddAltOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import type { SiteEventRecord } from "@uog/types";
import { DataTable, useToast } from "@uog/ui";
import type { TableColumn } from "@uog/ui";
import { RowActions, TitleCell } from "@/admin/list-table";
import {
  assignEventManager,
  listEventManagerDirectory,
  listEventManagers,
  removeEventManager,
} from "@/app/sites/event-manager-actions";
import type { EventManagerAssignmentRow, EventManagerDirectoryRow } from "@/app/sites/event-manager-actions";
import { listSiteEvents } from "@/app/sites/event-record-actions";
import { eventAdminHref, siteAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteEventsNav } from "@/sites/site-events-nav";

function NoManagersHelp({ siteId }: { siteId: number }) {
  return (
    <Alert
      severity="info"
      action={(
        <Button component={Link} href={siteAdminHref(siteId, "users")} color="inherit" size="small">
          Open Users
        </Button>
      )}
    >
      No one has the Event Manager role on this site yet. On the Users page, add a person (or create their account)
      and give them the <strong>Event Manager</strong> role. They can then be assigned to events here.
    </Alert>
  );
}

/** Per-Event manager assignment (Site Administrators only). */
export function SiteEventManagersPanel({ siteId, eventId }: { siteId: number; eventId: string }) {
  const toast = useToast();
  const [assigned, setAssigned] = useState<EventManagerAssignmentRow[] | null>(null);
  const [people, setPeople] = useState<EventManagerDirectoryRow[] | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [assignedResult, directoryResult] = await Promise.all([
      listEventManagers(siteId, eventId),
      listEventManagerDirectory(siteId),
    ]);
    if (!assignedResult.ok) {
      setError(assignedResult.error.message || "Event managers could not be loaded.");
      return;
    }
    if (!directoryResult.ok) {
      setError(directoryResult.error.message || "Event managers could not be loaded.");
      return;
    }
    setError("");
    setAssigned(assignedResult.data);
    setPeople(directoryResult.data);
  }, [siteId, eventId]);

  useEffect(() => { void load(); }, [load]);

  async function assign() {
    const userId = Number(choice);
    if (!userId) return;
    setBusy(true);
    const result = await assignEventManager(siteId, eventId, userId);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message || "The manager could not be assigned.");
      return;
    }
    setChoice("");
    toast.success(`${result.data.name} can now manage this event.`);
    await load();
  }

  async function remove(row: EventManagerAssignmentRow) {
    setBusy(true);
    const result = await removeEventManager(siteId, eventId, row.user_id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message || "The manager could not be removed.");
      return;
    }
    toast.success(`${row.name} no longer manages this event.`);
    await load();
  }

  const assignedIds = new Set((assigned ?? []).map((row) => row.user_id));
  const available = (people ?? []).filter((person) => !assignedIds.has(person.user_id));

  return (
    <Box component="section" aria-labelledby="event-managers-heading" sx={{ display: "flex", flexDirection: "column", gap: 1.5, maxWidth: 720 }}>
      <Box>
        <Typography id="event-managers-heading" variant="h6" component="h2">Event managers</Typography>
        <Typography variant="body2" color="text.secondary">
          Event managers can edit this event, its schedule, registrations, badges, check-in and gallery. They can&apos;t
          see other events or site settings.
        </Typography>
      </Box>
      {error ? <Alert severity="error" onClose={() => setError("")}>{error}</Alert> : null}
      {!assigned || !people ? (!error ? <Typography role="status">Loading event managers…</Typography> : null) : (
        <>
          {assigned.length === 0 ? (
            <Typography color="text.secondary">No managers are assigned. Only site administrators can manage this event.</Typography>
          ) : (
            <Box component="ul" aria-label="Assigned event managers" sx={{ m: 0, p: 0, listStyle: "none" }}>
              {assigned.map((row) => (
                <Box component="li" key={row.user_id} sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 1, borderBottom: 1, borderColor: "divider" }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600 }}>{row.name}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{row.email || row.username}</Typography>
                  </Box>
                  <Button size="small" color="error" disabled={busy} onClick={() => void remove(row)} aria-label={`Remove ${row.name} from this event`}>
                    Remove
                  </Button>
                </Box>
              ))}
            </Box>
          )}
          {people.length === 0 ? <NoManagersHelp siteId={siteId} /> : available.length > 0 ? (
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
              <TextField
                select
                size="small"
                label="Add an event manager"
                value={choice}
                onChange={(change) => setChoice(change.target.value)}
                sx={{ minWidth: 280 }}
                disabled={busy}
              >
                {available.map((person) => (
                  <MenuItem key={person.user_id} value={String(person.user_id)}>
                    {person.name}{person.email ? ` · ${person.email}` : ""}
                  </MenuItem>
                ))}
              </TextField>
              <Button variant="contained" disabled={busy || !choice} onClick={() => void assign()}>Assign</Button>
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary">Every event manager on this site is already assigned.</Typography>
          )}
        </>
      )}
    </Box>
  );
}

/** Site-level directory: who the Event Managers are and which Events they run. */
export function SiteEventManagersPage() {
  const { site } = useSiteAdmin();
  const router = useRouter();
  const toast = useToast();
  const [people, setPeople] = useState<EventManagerDirectoryRow[] | null>(null);
  const [events, setEvents] = useState<SiteEventRecord[]>([]);
  const [error, setError] = useState("");
  const [assigning, setAssigning] = useState<EventManagerDirectoryRow | null>(null);
  const [eventChoice, setEventChoice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [directory, eventList] = await Promise.all([
      listEventManagerDirectory(site.id),
      listSiteEvents(site.id, { page_size: 100 }),
    ]);
    if (!directory.ok) {
      setError(directory.error.message || "Event managers could not be loaded.");
      return;
    }
    setError("");
    setPeople(directory.data);
    if (eventList.ok) setEvents(eventList.data.results.filter((event) => event.status !== "ARCHIVED"));
  }, [site.id]);

  useEffect(() => { void load(); }, [load]);

  async function assign() {
    if (!assigning || !eventChoice) return;
    setBusy(true);
    const result = await assignEventManager(site.id, eventChoice, assigning.user_id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message || "The event could not be assigned.");
      return;
    }
    toast.success(`${assigning.name} was assigned to the event.`);
    setAssigning(null);
    setEventChoice("");
    await load();
  }

  async function unassign(person: EventManagerDirectoryRow, eventId: string, title: string) {
    setBusy(true);
    const result = await removeEventManager(site.id, eventId, person.user_id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message || "The event could not be removed.");
      return;
    }
    toast.success(`${person.name} no longer manages ${title || "the event"}.`);
    await load();
  }

  const columns: TableColumn<EventManagerDirectoryRow>[] = [
    {
      field: "name",
      header: "Event manager",
      wrap: true,
      minWidth: 220,
      render: (person) => <TitleCell title={person.name} secondary={person.email || person.username} />,
    },
    {
      field: "events",
      header: "Assigned events",
      wrap: true,
      minWidth: 280,
      render: (person) => person.events.length ? (
        <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
          {person.events.map((event) => (
            <Chip
              key={event.id}
              size="small"
              label={event.title || "Untitled event"}
              onClick={() => router.push(`${eventAdminHref(site.id)}/${event.id}/edit`)}
              onDelete={busy ? undefined : () => void unassign(person, event.id, event.title)}
              aria-label={`${event.title || "Untitled event"}. Press Delete to unassign.`}
            />
          ))}
        </Box>
      ) : <Typography variant="body2" color="text.secondary">No events yet</Typography>,
    },
  ];

  const assignedToCurrent = new Set((assigning?.events ?? []).map((event) => event.id));
  const assignable = events.filter((event) => !assignedToCurrent.has(event.id));

  return (
    <Stack spacing={3}>
      <SiteEventsNav
        title="Event Managers"
        description="People who run specific events. They only see and manage the events you assign to them."
      />
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Button component={Link} href={siteAdminHref(site.id, "users")} variant="contained" startIcon={<PersonAddAltOutlinedIcon />}>
          Add an event manager
        </Button>
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 760 }}>
        To add someone, open Users, create their account or find them, and give them the <strong>Event Manager</strong> role.
        Then assign them to one or more events below or from the event&apos;s edit page.
      </Typography>
      {error ? <Alert severity="error" onClose={() => setError("")}>{error}</Alert> : null}
      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        <Box role="region" aria-label="Event managers table" tabIndex={0} sx={{ overflowX: "auto" }}>
          <DataTable<EventManagerDirectoryRow>
            caption="Event managers"
            columns={columns}
            rows={people ?? []}
            getRowKey={(person) => String(person.user_id)}
            loading={!people && !error}
            renderActions={(person) => (
              <RowActions
                title={person.name}
                primary={(
                  <Button size="small" variant="outlined" onClick={() => { setAssigning(person); setEventChoice(""); }} aria-label={`Assign an event to ${person.name}`}>
                    Assign event
                  </Button>
                )}
                secondary={null}
              />
            )}
            emptyState={<Box sx={{ p: 2 }}><NoManagersHelp siteId={site.id} /></Box>}
          />
        </Box>
      </Paper>

      <Dialog open={assigning !== null} onClose={busy ? undefined : () => setAssigning(null)} maxWidth="sm" fullWidth aria-labelledby="assign-event-title">
        <DialogTitle id="assign-event-title">Assign an event{assigning ? ` to ${assigning.name}` : ""}</DialogTitle>
        <DialogContent sx={{ display: "grid", gap: 2, pt: "8px !important" }}>
          {assignable.length === 0 ? (
            <Typography color="text.secondary">There are no other events to assign.</Typography>
          ) : (
            <TextField select label="Event" value={eventChoice} onChange={(change) => setEventChoice(change.target.value)} disabled={busy} fullWidth>
              {assignable.map((event) => (
                <MenuItem key={event.id} value={event.id}>
                  {event.title || "Untitled event"}
                  {event.starts_at ? ` · ${new Date(event.starts_at).toLocaleDateString()}` : ""}
                </MenuItem>
              ))}
            </TextField>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAssigning(null)} disabled={busy}>Cancel</Button>
          <Button variant="contained" onClick={() => void assign()} disabled={busy || !eventChoice}>Assign</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
