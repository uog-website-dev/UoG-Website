"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { emptyStaffProfileInput } from "@uog/types";
import type { SiteStaffProfile, SiteStaffProfileInput, StaffProfileCategory } from "@uog/types";
import { FormErrorSummary, fieldErrorsFrom, useToast } from "@uog/ui";
import {
  createSiteStaffProfile,
  getSiteStaffProfile,
  previewSiteStaffProfile,
  staffProfileWorkflow,
  updateSiteStaffProfile,
} from "@/app/sites/staff-profile-actions";
import { staffAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteStaffDirectoryNav } from "@/sites/site-staff-directory-nav";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

const CATEGORIES: { value: StaffProfileCategory; label: string }[] = [
  { value: "FACULTY", label: "Faculty" },
  { value: "ACADEMIC_STAFF", label: "Academic staff" },
  { value: "ADMINISTRATIVE", label: "Administrative" },
  { value: "RESEARCH", label: "Research" },
  { value: "OTHER", label: "Other" },
];

export function SiteStaffProfileEditorPage({
  siteId,
  mode,
  profileId,
}: {
  siteId: number;
  mode: "create" | "edit" | "preview";
  profileId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const { site } = useSiteAdmin();
  const [values, setValues] = useState<SiteStaffProfileInput>(emptyStaffProfileInput);
  const [record, setRecord] = useState<SiteStaffProfile | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    if (mode === "create") {
      setValues(emptyStaffProfileInput());
      setRecord(null);
      setEtag(null);
      return;
    }
    if (!profileId) return;
    setBusy(true);
    void (mode === "preview" ? previewSiteStaffProfile(siteId, profileId) : getSiteStaffProfile(siteId, profileId))
      .then((result) => {
        if (!active) return;
        if (mode === "preview") {
          const loaded = unwrap(result as Awaited<ReturnType<typeof previewSiteStaffProfile>>);
          setRecord(loaded);
          setValues({
            institutional_identifier: loaded.institutional_identifier,
            full_name: loaded.full_name,
            display_name: loaded.display_name,
            slug: loaded.slug,
            category: loaded.category,
            professional_title: loaded.professional_title,
            steward_organization: loaded.steward_organization,
          });
        } else {
          const envelope = unwrap(result as Awaited<ReturnType<typeof getSiteStaffProfile>>);
          setRecord(envelope.data);
          setEtag(envelope.etag);
          setValues({
            institutional_identifier: envelope.data.institutional_identifier,
            full_name: envelope.data.full_name,
            display_name: envelope.data.display_name,
            slug: envelope.data.slug,
            category: envelope.data.category,
            professional_title: envelope.data.professional_title,
            steward_organization: envelope.data.steward_organization,
          });
        }
      })
      .catch((cause) => { if (active) setError(cause); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [siteId, mode, profileId]);

  const set = <K extends keyof SiteStaffProfileInput>(key: K, value: SiteStaffProfileInput[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const fields = fieldErrorsFrom(error);
  const readOnly = mode === "preview" || (record ? !record.can_edit_canonical : false);
  const warnings = record?.duplicate_warnings ?? [];

  async function save(publish = false) {
    setBusy(true);
    setError(null);
    try {
      if (mode === "create") {
        const created = unwrap(await createSiteStaffProfile(siteId, values));
        toast.success("Draft Staff profile saved.");
        if (publish) {
          const etagValue = created.etag ?? `"site-staff-profile-${siteId}-${created.data.id}-v${created.data.version}"`;
          const published = unwrap(await staffProfileWorkflow(siteId, created.data.id, "publish", etagValue));
          toast.success("Staff profile published.");
          router.push(`${staffAdminHref(siteId)}/${published.data.id}/edit`);
        } else {
          router.push(`${staffAdminHref(siteId)}/${created.data.id}/edit`);
        }
        return;
      }
      if (!profileId || !etag) return;
      const saved = unwrap(await updateSiteStaffProfile(siteId, profileId, etag, values));
      setRecord(saved.data);
      setEtag(saved.etag);
      setValues({
        institutional_identifier: saved.data.institutional_identifier,
        full_name: saved.data.full_name,
        display_name: saved.data.display_name,
        slug: saved.data.slug,
        category: saved.data.category,
        professional_title: saved.data.professional_title,
        steward_organization: saved.data.steward_organization,
      });
      toast.success("Draft Staff profile saved.");
      if (publish) {
        const published = unwrap(await staffProfileWorkflow(siteId, profileId, "publish", saved.etag ?? etag));
        setRecord(published.data);
        setEtag(published.etag);
        toast.success("Staff profile published.");
      }
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!profileId || !etag) return;
    setBusy(true);
    setError(null);
    const result = await staffProfileWorkflow(siteId, profileId, "archive", etag);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRecord(result.data.data);
    setEtag(result.data.etag);
    toast.success("Staff profile archived.");
  }

  return (
    <Stack spacing={3}>
      <SiteStaffDirectoryNav
        title={mode === "create" ? "Add New" : mode === "preview" ? "Preview" : "Edit Staff"}
        description={`Canonical professional profile for ${site.name}. This does not create a CMS login.`}
      />
      {error ? <FormErrorSummary error={error} /> : null}
      {warnings.map((warning) => (
        <Alert key={`${warning.code}-${warning.profile_id}`} severity="warning">
          {warning.message}
        </Alert>
      ))}
      {record && !record.can_edit_canonical ? (
        <Alert severity="info">
          This Site can view the profile but cannot edit canonical fields. Only the stewarding Site may change them.
        </Alert>
      ) : null}
      <Box component="section" aria-labelledby="staff-profile-form" sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 560 }}>
        <Typography id="staff-profile-form" variant="h6" component="h2">
          {record ? `${record.status} · v${record.version}` : "Draft"}
        </Typography>
        <TextField
          label="Full name"
          value={values.full_name ?? ""}
          onChange={(event) => set("full_name", event.target.value)}
          error={Boolean(fields.full_name)}
          helperText={fields.full_name?.[0] ?? "Legal or institutional full name"}
          disabled={busy || readOnly}
          required
          fullWidth
        />
        <TextField
          label="Display name"
          value={values.display_name ?? ""}
          onChange={(event) => set("display_name", event.target.value)}
          error={Boolean(fields.display_name)}
          helperText={fields.display_name?.[0] ?? "Public-facing name; defaults to full name"}
          disabled={busy || readOnly}
          fullWidth
        />
        <TextField
          label="URL slug"
          value={values.slug ?? ""}
          onChange={(event) => set("slug", event.target.value)}
          error={Boolean(fields.slug)}
          helperText={fields.slug?.[0] ?? "Stable public path segment; must be unique"}
          disabled={busy || readOnly}
          fullWidth
        />
        <TextField
          label="Institutional identifier"
          value={values.institutional_identifier ?? ""}
          onChange={(event) => set("institutional_identifier", event.target.value)}
          error={Boolean(fields.institutional_identifier)}
          helperText={fields.institutional_identifier?.[0] ?? "Optional authoritative ID; unique when set"}
          disabled={busy || readOnly}
          fullWidth
        />
        <TextField
          select
          label="Category"
          value={values.category ?? "OTHER"}
          onChange={(event) => set("category", event.target.value as StaffProfileCategory)}
          error={Boolean(fields.category)}
          helperText={fields.category?.[0]}
          disabled={busy || readOnly}
          fullWidth
        >
          {CATEGORIES.map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>
          ))}
        </TextField>
        <TextField
          label="Professional title"
          value={values.professional_title ?? ""}
          onChange={(event) => set("professional_title", event.target.value)}
          error={Boolean(fields.professional_title)}
          helperText={fields.professional_title?.[0]}
          disabled={busy || readOnly}
          fullWidth
        />
        {!readOnly ? (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <Button variant="contained" disabled={busy} onClick={() => void save(false)}>
              Save Draft
            </Button>
            <Button variant="outlined" disabled={busy} onClick={() => void save(true)}>
              Save and Publish
            </Button>
            {mode === "edit" && record?.status !== "ARCHIVED" ? (
              <Button color="warning" disabled={busy || !etag} onClick={() => void archive()}>
                Archive
              </Button>
            ) : null}
            {mode === "edit" && profileId ? (
              <Button component={Link} href={`${staffAdminHref(siteId)}/${profileId}/preview`} disabled={busy}>
                Preview
              </Button>
            ) : null}
          </Box>
        ) : mode === "preview" && profileId ? (
          <Button component={Link} href={`${staffAdminHref(siteId)}/${profileId}/edit`}>
            Back to Edit
          </Button>
        ) : null}
      </Box>
    </Stack>
  );
}
