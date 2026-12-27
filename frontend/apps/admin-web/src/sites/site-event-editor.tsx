"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { emptyEventInput } from "@uog/types";
import type { EventFormat, SiteEventInput, SiteEventRecord } from "@uog/types";
import type { ApiError } from "@uog/api-client";
import { FormErrorSummary, fieldErrorsFrom, useToast } from "@uog/ui";
import { normalizeApiError } from "@/organizations/contract";
import { listSiteEventCategories } from "@/app/sites/event-actions";
import {
  createSiteEvent,
  eventWorkflow,
  getSiteEvent,
  previewSiteEvent,
  updateSiteEvent,
} from "@/app/sites/event-record-actions";
import { getSiteEventSettings } from "@/app/sites/event-actions";
import { eventAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteImageField } from "@/sites/site-image-field";
import { SiteEventsNav } from "@/sites/site-events-nav";
import { SiteEventGallery } from "@/sites/site-event-gallery";
import { SiteEventPeople } from "@/sites/site-event-people";
import { SiteEventRegistrations } from "@/sites/site-event-registrations";
import { SiteEventResources } from "@/sites/site-event-resources";
import { SiteEventSchedule } from "@/sites/site-event-schedule";
import { SiteEventReports } from "@/sites/site-event-reports";
import { SiteEventUpdates } from "@/sites/site-event-updates";
import { SiteEventManagersPanel } from "@/sites/site-event-managers";
import { SiteEventSessionCheckIn } from "@/sites/site-event-session-checkin";

const SECTION_SX = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  p: { xs: 2, sm: 3 },
  border: 1,
  borderColor: "divider",
  borderRadius: 3,
  bgcolor: "background.paper",
  maxWidth: 960,
} as const;

const PAIR_SX = { display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" } } as const;

function SectionHeading({ id, title, description }: { id: string; title: string; description?: string }) {
  return (
    <Box>
      <Typography id={id} variant="h6" component="h2">{title}</Typography>
      {description ? <Typography variant="body2" color="text.secondary">{description}</Typography> : null}
    </Box>
  );
}

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

function toLocalInput(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function SiteEventEditorPage({
  siteId,
  mode,
  eventId,
}: {
  siteId: number;
  mode: "create" | "edit" | "preview";
  eventId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { permissions } = useSiteAdmin();
  const isAdmin = permissions.includes("sites.update");
  const [values, setValues] = useState<SiteEventInput>(emptyEventInput());
  const [record, setRecord] = useState<SiteEventRecord | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [categories, setCategories] = useState<{ id: string; name: string; is_active: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let active = true;
    setBusy(true);
    void Promise.all([
      listSiteEventCategories(siteId),
      // Site defaults only matter when creating; Event Managers can't read them.
      mode === "create" ? getSiteEventSettings(siteId) : null,
      mode !== "create" && eventId ? (mode === "preview" ? previewSiteEvent(siteId, eventId) : getSiteEvent(siteId, eventId)) : null,
    ]).then(([categoryResult, settingsResult, eventResult]) => {
      if (!active) return;
      setCategories(unwrap(categoryResult));
      const settings = settingsResult ? unwrap(settingsResult).data.settings as {
        timezone: string;
        registration_required_by_default: boolean;
        registration_default_capacity: number | null;
      } : null;
      if (eventResult) {
        const loaded = mode === "preview"
          ? unwrap(eventResult as Awaited<ReturnType<typeof previewSiteEvent>>)
          : unwrap(eventResult as Awaited<ReturnType<typeof getSiteEvent>>);
        if (mode === "preview") {
          setRecord(loaded as SiteEventRecord);
          setValues(loaded as SiteEventInput);
        } else {
          const envelope = loaded as { data: SiteEventRecord; etag: string | null };
          setRecord(envelope.data);
          setEtag(envelope.etag);
          setValues({
            title: envelope.data.title,
            slug: envelope.data.slug,
            summary: envelope.data.summary,
            description: envelope.data.description,
            category: envelope.data.category,
            organizer_name: envelope.data.organizer_name,
            organizer_email: envelope.data.organizer_email,
            organizer_phone: envelope.data.organizer_phone,
            starts_at: envelope.data.starts_at,
            ends_at: envelope.data.ends_at,
            timezone: envelope.data.timezone,
            venue: envelope.data.venue,
            format: envelope.data.format,
            online_url: envelope.data.online_url,
            banner_asset: envelope.data.banner_asset,
            registration_required: envelope.data.registration_required,
            registration_capacity: envelope.data.registration_capacity,
            registration_open: envelope.data.registration_open,
            registration_opens_at: envelope.data.registration_opens_at,
            registration_closes_at: envelope.data.registration_closes_at,
            waitlist_enabled: envelope.data.waitlist_enabled,
            registration_category: envelope.data.registration_category,
            registration_notice: envelope.data.registration_notice,
            is_featured: Boolean(envelope.data.is_featured),
          });
        }
      } else if (settings) {
        setValues((previous) => ({
          ...previous,
          timezone: settings.timezone,
          registration_required: settings.registration_required_by_default,
          registration_capacity: settings.registration_default_capacity,
          registration_open: true,
          waitlist_enabled: false,
        }));
      }
    }).catch((cause) => { if (active) setError(normalizeApiError(cause)); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [siteId, mode, eventId]);

  const set = <K extends keyof SiteEventInput>(key: K, value: SiteEventInput[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const fields = fieldErrorsFrom(error);
  const readOnly = mode === "preview";

  async function save(publish = false) {
    setBusy(true);
    setError(null);
    const payload: SiteEventInput = {
      ...values,
      starts_at: typeof values.starts_at === "string" && values.starts_at && !values.starts_at.includes("T")
        ? values.starts_at
        : values.starts_at,
      ends_at: values.ends_at,
    };
    const result = mode === "create"
      ? await createSiteEvent(siteId, payload)
      : await updateSiteEvent(siteId, eventId!, etag ?? "", payload);
    if (!result.ok) {
      setBusy(false);
      setError(normalizeApiError(result.error));
      return;
    }
    setRecord(result.data.data);
    setEtag(result.data.etag);
    if (publish) {
      const published = await eventWorkflow(siteId, result.data.data.id, "publish", result.data.etag ?? undefined);
      setBusy(false);
      if (!published.ok) {
        setError(normalizeApiError(published.error));
        return;
      }
      toast.success("Event published.");
      router.push(eventAdminHref(siteId));
      return;
    }
    setBusy(false);
    toast.success(mode === "create" ? "Draft saved." : "Event updated.");
    if (mode === "create") router.push(`${eventAdminHref(siteId)}/${result.data.data.id}/edit`);
  }

  return (
    <Stack spacing={3}>
      <SiteEventsNav
        title={mode === "create" ? "Add New Event" : mode === "preview" ? "Event Preview" : "Edit Event"}
      />
      {record?.status === "CANCELLED" ? (
        <Alert severity="warning">{record.cancellation_notice || "This Event has been cancelled."}</Alert>
      ) : null}
      {mode === "preview" ? (
        <Alert severity="info">Signed-in preview only — not shown on the public site.</Alert>
      ) : null}
      {error ? (
        Object.keys(fields).length > 0
          ? <FormErrorSummary errors={fields} />
          : <Alert severity="error">{error.message}</Alert>
      ) : null}
      <Box component="section" aria-labelledby="event-identity" sx={SECTION_SX}>
        <SectionHeading id="event-identity" title="Event details" description="Title, summary and description are required before publishing." />
        <TextField label="Title" value={values.title ?? ""} onChange={(e) => set("title", e.target.value)} disabled={busy || readOnly} error={Boolean(fields.title)} helperText={fields.title} fullWidth />
        <TextField label="Slug" value={values.slug ?? ""} onChange={(e) => set("slug", e.target.value)} disabled={busy || readOnly} error={Boolean(fields.slug)} helperText={fields.slug ?? "Leave blank to generate from the title."} fullWidth />
        <TextField label="Summary" value={values.summary ?? ""} onChange={(e) => set("summary", e.target.value)} disabled={busy || readOnly} error={Boolean(fields.summary)} helperText={fields.summary ?? "One or two sentences shown on event cards (max 500 characters)."} fullWidth multiline minRows={2} />
        <TextField label="Description" value={values.description ?? ""} onChange={(e) => set("description", e.target.value)} disabled={busy || readOnly} error={Boolean(fields.description)} helperText={fields.description ?? "Full details shown on the event page."} fullWidth multiline minRows={5} />
        <TextField select label="Category" value={values.category ?? ""} onChange={(e) => set("category", e.target.value || null)} disabled={busy || readOnly} fullWidth>
          <MenuItem value="">No category</MenuItem>
          {categories.filter((row) => row.is_active).map((row) => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}
        </TextField>
        {isAdmin ? (
          <FormControlLabel
            control={<Switch checked={Boolean(values.is_featured)} onChange={(e) => set("is_featured", e.target.checked)} disabled={busy || readOnly} />}
            label="Feature in the slider on the public events page"
          />
        ) : null}
      </Box>
      <Box component="section" aria-labelledby="event-timing" sx={SECTION_SX}>
        <SectionHeading id="event-timing" title="Date and time" />
        <TextField label="Timezone" value={values.timezone ?? ""} onChange={(e) => set("timezone", e.target.value)} disabled={busy || readOnly} error={Boolean(fields.timezone)} helperText={fields.timezone ?? "Start and end times are in this time zone, e.g. Africa/Addis_Ababa."} fullWidth />
        <Box sx={PAIR_SX}>
          <TextField label="Starts" type="datetime-local" InputLabelProps={{ shrink: true }} value={toLocalInput(values.starts_at)} onChange={(e) => set("starts_at", fromLocalInput(e.target.value))} disabled={busy || readOnly} error={Boolean(fields.starts_at)} helperText={fields.starts_at} fullWidth />
          <TextField label="Ends" type="datetime-local" InputLabelProps={{ shrink: true }} value={toLocalInput(values.ends_at)} onChange={(e) => set("ends_at", fromLocalInput(e.target.value))} disabled={busy || readOnly} error={Boolean(fields.ends_at)} helperText={fields.ends_at} fullWidth />
        </Box>
      </Box>
      <Box component="section" aria-labelledby="event-location" sx={SECTION_SX}>
        <SectionHeading id="event-location" title="Location and format" />
        <TextField select label="Format" value={values.format ?? "PHYSICAL"} onChange={(e) => set("format", e.target.value as EventFormat)} disabled={busy || readOnly} fullWidth>
          <MenuItem value="PHYSICAL">Physical</MenuItem>
          <MenuItem value="ONLINE">Online</MenuItem>
          <MenuItem value="HYBRID">Hybrid</MenuItem>
        </TextField>
        <Box sx={PAIR_SX}>
          <TextField label="Venue" value={values.venue ?? ""} onChange={(e) => set("venue", e.target.value)} disabled={busy || readOnly} error={Boolean(fields.venue)} helperText={fields.venue} fullWidth />
          <TextField label="Online URL" value={values.online_url ?? ""} onChange={(e) => set("online_url", e.target.value)} disabled={busy || readOnly} error={Boolean(fields.online_url)} helperText={fields.online_url ?? "Required for online and hybrid events."} fullWidth />
        </Box>
        <SiteImageField siteId={siteId} label="Banner image" optional canUpload={permissions.includes("content.media.upload")} editAltText={false} disabled={busy || readOnly}
          value={{ assetId: values.banner_asset ?? null, alt: values.title ?? "" }}
          onChange={(next) => set("banner_asset", next.assetId)}
          helperText={fields.banner_asset ?? "Shown at the top of the event page."} />
      </Box>
      <Box component="section" aria-labelledby="event-organizer" sx={SECTION_SX}>
        <SectionHeading id="event-organizer" title="Organizer and registration" />
        <TextField label="Organizer name" value={values.organizer_name ?? ""} onChange={(e) => set("organizer_name", e.target.value)} disabled={busy || readOnly} fullWidth />
        <Box sx={PAIR_SX}>
          <TextField label="Organizer email" value={values.organizer_email ?? ""} onChange={(e) => set("organizer_email", e.target.value)} disabled={busy || readOnly} fullWidth />
          <TextField label="Organizer phone" value={values.organizer_phone ?? ""} onChange={(e) => set("organizer_phone", e.target.value)} disabled={busy || readOnly} fullWidth />
        </Box>
        <FormControlLabel control={<Switch checked={Boolean(values.registration_required)} onChange={(e) => set("registration_required", e.target.checked)} disabled={busy || readOnly} />} label="Enable registration" />
        <FormControlLabel control={<Switch checked={values.registration_open !== false} onChange={(e) => set("registration_open", e.target.checked)} disabled={busy || readOnly || !values.registration_required} />} label="Registration open" />
        <FormControlLabel control={<Switch checked={Boolean(values.waitlist_enabled)} onChange={(e) => set("waitlist_enabled", e.target.checked)} disabled={busy || readOnly || !values.registration_required} />} label="Enable waitlist when full" />
        <TextField label="Registration capacity" type="number" value={values.registration_capacity ?? ""} onChange={(e) => set("registration_capacity", e.target.value === "" ? null : Number(e.target.value))} disabled={busy || readOnly || !values.registration_required} fullWidth inputProps={{ min: 1 }} helperText="Leave blank for unlimited seats." />
        <Box sx={PAIR_SX}>
          <TextField label="Registration opens" type="datetime-local" InputLabelProps={{ shrink: true }} value={toLocalInput(values.registration_opens_at ?? null)} onChange={(e) => set("registration_opens_at", fromLocalInput(e.target.value))} disabled={busy || readOnly || !values.registration_required} fullWidth />
          <TextField label="Registration closes" type="datetime-local" InputLabelProps={{ shrink: true }} value={toLocalInput(values.registration_closes_at ?? null)} onChange={(e) => set("registration_closes_at", fromLocalInput(e.target.value))} disabled={busy || readOnly || !values.registration_required} fullWidth />
        </Box>
        <TextField label="Registration category label" value={values.registration_category ?? ""} onChange={(e) => set("registration_category", e.target.value)} disabled={busy || readOnly || !values.registration_required} fullWidth helperText="Optional public label, e.g. General admission." />
        <TextField label="Registration notice" value={values.registration_notice ?? ""} onChange={(e) => set("registration_notice", e.target.value)} disabled={busy || readOnly || !values.registration_required} fullWidth multiline minRows={2} />
      </Box>
      {mode !== "create" && eventId ? (
        <>
          {values.registration_required ? (
            <SiteEventRegistrations siteId={siteId} eventId={eventId} />
          ) : null}
          <SiteEventPeople siteId={siteId} eventId={eventId} readOnly={readOnly} />
          <SiteEventSchedule
            siteId={siteId}
            eventId={eventId}
            eventEtag={etag}
            onEventEtagChange={setEtag}
            readOnly={readOnly}
          />
          <SiteEventResources siteId={siteId} eventId={eventId} readOnly={readOnly} />
          <SiteEventGallery siteId={siteId} eventId={eventId} readOnly={readOnly} />
          <SiteEventUpdates siteId={siteId} eventId={eventId} readOnly={readOnly} />
          <SiteEventSessionCheckIn siteId={siteId} eventId={eventId} readOnly={readOnly} />
          <SiteEventReports siteId={siteId} eventId={eventId} readOnly={readOnly} />
          {isAdmin && !readOnly ? <SiteEventManagersPanel siteId={siteId} eventId={eventId} /> : null}
        </>
      ) : (
        <Alert severity="info">Save the Event draft first to manage speakers, schedule, resources, gallery, updates, and reports.</Alert>
      )}
      {!readOnly ? (
        <Box sx={{ ...SECTION_SX, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 1, py: 1.5, position: "sticky", bottom: 0, zIndex: 2, boxShadow: 3 }}>
          <Button variant="contained" disabled={busy} onClick={() => void save(false)}>Save draft</Button>
          <Button variant="outlined" disabled={busy} onClick={() => void save(true)}>Save and publish</Button>
          <Button component={Link} href={eventAdminHref(siteId)} disabled={busy}>{isAdmin ? "Back to All Events" : "Back to My Events"}</Button>
        </Box>
      ) : (
        <Button component={Link} href={`${eventAdminHref(siteId)}/${eventId}/edit`}>Edit Event</Button>
      )}
    </Stack>
  );
}
