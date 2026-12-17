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
import Avatar from "@mui/material/Avatar";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { defaultStaffContactVisibility, emptyStaffProfileInput } from "@uog/types";
import type {
  SiteStaffProfile,
  SiteStaffProfileInput,
  StaffContactVisibility,
  StaffExternalLink,
  StaffProfileCategory,
} from "@uog/types";
import { FormErrorSummary, useToast } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import {
  createSiteStaffProfile,
  getSiteStaffProfile,
  previewSiteStaffProfile,
  staffProfileWorkflow,
  updateSiteStaffProfile,
} from "@/app/sites/staff-profile-actions";
import { APP_BASE_PATH } from "@/base-path";
import { staffAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteImageField } from "@/sites/site-image-field";
import { SiteStaffAffiliationEditor } from "@/sites/site-staff-affiliation-editor";
import { SiteStaffCredentialEditor } from "@/sites/site-staff-credential-editor";
import { SiteStaffDirectoryNav } from "@/sites/site-staff-directory-nav";
import { SiteStaffLeadershipEditor } from "@/sites/site-staff-leadership-editor";
import { SiteStaffResearchEditor } from "@/sites/site-staff-research-editor";

const SharedRichTextEditor = dynamic(
  () => import("@/sites/rich-text-editor").then((module) => module.RichTextEditor),
  { ssr: false },
);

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

function fromRecord(data: SiteStaffProfile): SiteStaffProfileInput {
  return {
    institutional_identifier: data.institutional_identifier,
    full_name: data.full_name,
    display_name: data.display_name,
    slug: data.slug,
    category: data.category,
    professional_title: data.professional_title,
    steward_organization: data.steward_organization,
    photo_asset: data.photo_asset,
    photo_alt_text: data.photo_alt_text,
    institutional_email: data.institutional_email,
    office_phone: data.office_phone,
    office_location: data.office_location,
    professional_website: data.professional_website,
    approved_external_links: data.approved_external_links ?? [],
    contact_visibility: data.contact_visibility ?? defaultStaffContactVisibility(),
    biography: data.biography ?? "",
    teaching_interests: data.teaching_interests ?? "",
    responsibilities: data.responsibilities ?? "",
    orcid: data.orcid ?? "",
    google_scholar_url: data.google_scholar_url ?? "",
    research_url: data.research_url ?? "",
  };
}

function StaffFallbackAvatar({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
  return (
    <Avatar aria-label={`Fallback avatar for ${name || "staff member"}`} sx={{ width: 96, height: 96, bgcolor: "grey.400" }}>
      {initials}
    </Avatar>
  );
}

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
  const { site, permissions } = useSiteAdmin();
  const canUploadMedia = permissions.includes("content.media.upload");
  const [values, setValues] = useState<SiteStaffProfileInput>(emptyStaffProfileInput);
  const [record, setRecord] = useState<SiteStaffProfile | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState<StaffExternalLink>({ label: "", url: "" });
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
          setValues(fromRecord(loaded));
        } else {
          const envelope = unwrap(result as Awaited<ReturnType<typeof getSiteStaffProfile>>);
          setRecord(envelope.data);
          setEtag(envelope.etag);
          setValues(fromRecord(envelope.data));
        }
      })
      .catch((cause) => { if (active) setError(cause); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [siteId, mode, profileId]);

  const set = <K extends keyof SiteStaffProfileInput>(key: K, value: SiteStaffProfileInput[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const setVisibility = (key: keyof StaffContactVisibility, value: boolean) =>
    setValues((previous) => ({
      ...previous,
      contact_visibility: {
        ...(previous.contact_visibility ?? defaultStaffContactVisibility()),
        [key]: value,
      },
    }));
  const fields = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);
  const readOnly = mode === "preview" || (record ? !record.can_edit_canonical : false);
  const warnings = record?.duplicate_warnings ?? [];
  const mediaSiteId = record?.home_site ?? siteId;
  const displayName = values.display_name || values.full_name || "Staff member";
  const visibility = values.contact_visibility ?? defaultStaffContactVisibility();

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
      setValues(fromRecord(saved.data));
      toast.success("Draft Staff profile saved.");
      if (publish) {
        const published = unwrap(await staffProfileWorkflow(siteId, profileId, "publish", saved.etag ?? etag));
        setRecord(published.data);
        setEtag(published.etag);
        setValues(fromRecord(published.data));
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

  async function unpublish() {
    if (!profileId || !etag) return;
    setBusy(true);
    setError(null);
    const result = await staffProfileWorkflow(siteId, profileId, "unpublish", etag);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRecord(result.data.data);
    setEtag(result.data.etag);
    setValues(fromRecord(result.data.data));
    toast.success("Staff profile moved back to draft.");
  }

  return (
    <Stack spacing={3}>
      <SiteStaffDirectoryNav
        title={mode === "create" ? "Add New" : mode === "preview" ? "Preview" : "Edit Staff"}
      />
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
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

      <Box sx={{ display: "flex", gap: 2, alignItems: "center" }}>
        {record?.photo_url && visibility.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`${APP_BASE_PATH}${record.photo_url}`}
            alt={values.photo_alt_text || displayName}
            width={96}
            height={96}
            style={{ objectFit: "cover", borderRadius: 8 }}
          />
        ) : (
          <StaffFallbackAvatar name={displayName} />
        )}
        <Typography color="text.secondary">
          {record?.photo_url ? "Current photograph preview" : "Fallback avatar when no public photo is set"}
        </Typography>
      </Box>

      <Box component="section" aria-labelledby="staff-profile-form" sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 560 }}>
        <Typography id="staff-profile-form" variant="h6" component="h2">
          {record ? `${record.status} · v${record.version}` : "Draft"}
        </Typography>
        <TextField label="Full name" value={values.full_name ?? ""} onChange={(e) => set("full_name", e.target.value)} error={Boolean(fields.full_name)} helperText={fields.full_name} disabled={busy || readOnly} required fullWidth />
        <TextField label="Display name" value={values.display_name ?? ""} onChange={(e) => set("display_name", e.target.value)} error={Boolean(fields.display_name)} helperText={fields.display_name} disabled={busy || readOnly} fullWidth />
        <TextField label="URL slug" value={values.slug ?? ""} onChange={(e) => set("slug", e.target.value)} error={Boolean(fields.slug)} helperText={fields.slug} disabled={busy || readOnly} fullWidth />
        <TextField label="Institutional identifier" value={values.institutional_identifier ?? ""} onChange={(e) => set("institutional_identifier", e.target.value)} error={Boolean(fields.institutional_identifier)} helperText={fields.institutional_identifier} disabled={busy || readOnly} fullWidth />
        <TextField select label="Category" value={values.category ?? "OTHER"} onChange={(e) => set("category", e.target.value as StaffProfileCategory)} error={Boolean(fields.category)} disabled={busy || readOnly} fullWidth>
          {CATEGORIES.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
        </TextField>
        <TextField label="Professional title" value={values.professional_title ?? ""} onChange={(e) => set("professional_title", e.target.value)} error={Boolean(fields.professional_title)} disabled={busy || readOnly} fullWidth />
      </Box>

      <Box component="section" aria-labelledby="staff-photo-form" sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 560 }}>
        <Typography id="staff-photo-form" variant="h6" component="h2">Photograph</Typography>
        {!readOnly ? (
          <SiteImageField
            siteId={mediaSiteId}
            label="Staff photograph"
            optional
            canUpload={canUploadMedia}
            value={{ assetId: values.photo_asset ?? null, alt: values.photo_alt_text ?? "" }}
            onChange={(next) => {
              set("photo_asset", next.assetId);
              set("photo_alt_text", next.alt);
            }}
            disabled={busy}
            helperText="Pick a ready image from this Site’s Media Library or upload a new one. Removing the photo keeps the library asset."
          />
        ) : null}
        <FormControlLabel
          control={<Switch checked={visibility.photo} onChange={(e) => setVisibility("photo", e.target.checked)} disabled={busy || readOnly} />}
          label="Show photograph publicly"
        />
      </Box>

      {mode !== "create" && profileId ? (
        <SiteStaffAffiliationEditor siteId={siteId} profileId={profileId} readOnly={mode === "preview"} />
      ) : mode === "create" ? (
        <Alert severity="info">Save the draft profile first, then add Organization affiliations on the edit page.</Alert>
      ) : null}

      {mode !== "create" && profileId ? (
        <SiteStaffLeadershipEditor siteId={siteId} profileId={profileId} readOnly={mode === "preview"} />
      ) : null}

      <Box component="section" aria-labelledby="staff-biography-form" sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 720 }}>
        <Typography id="staff-biography-form" variant="h6" component="h2">Biography and background</Typography>
        {!readOnly ? (
          <>
            <SharedRichTextEditor
              label="Biography"
              value={values.biography ?? ""}
              onChange={(html) => set("biography", html)}
              onSave={() => undefined}
              disabled={busy || readOnly}
              error={fields.biography ?? ""}
              placeholder="Professional biography…"
            />
            <SharedRichTextEditor
              label="Teaching interests"
              value={values.teaching_interests ?? ""}
              onChange={(html) => set("teaching_interests", html)}
              onSave={() => undefined}
              disabled={busy || readOnly}
              error={fields.teaching_interests ?? ""}
              placeholder="Optional teaching interests…"
            />
            <SharedRichTextEditor
              label="Responsibilities"
              value={values.responsibilities ?? ""}
              onChange={(html) => set("responsibilities", html)}
              onSave={() => undefined}
              disabled={busy || readOnly}
              error={fields.responsibilities ?? ""}
              placeholder="Optional responsibilities…"
            />
            <Typography variant="caption" color="text.secondary">
              HTML is sanitized on save. Empty sections are omitted from the public profile.
            </Typography>
          </>
        ) : (
          <>
            {values.biography ? <Box dangerouslySetInnerHTML={{ __html: values.biography }} /> : null}
            {values.teaching_interests ? <Box dangerouslySetInnerHTML={{ __html: values.teaching_interests }} /> : null}
            {values.responsibilities ? <Box dangerouslySetInnerHTML={{ __html: values.responsibilities }} /> : null}
          </>
        )}
      </Box>

      {mode !== "create" && profileId ? (
        <SiteStaffCredentialEditor
          siteId={siteId}
          profileId={profileId}
          canEdit={Boolean(record?.can_edit_canonical)}
          readOnly={mode === "preview"}
        />
      ) : null}

      <Box component="section" aria-labelledby="staff-research-links-form" sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 560 }}>
        <Typography id="staff-research-links-form" variant="h6" component="h2">Research identifiers</Typography>
        <TextField
          label="ORCID iD"
          value={values.orcid ?? ""}
          onChange={(e) => set("orcid", e.target.value)}
          error={Boolean(fields.orcid)}
          helperText={fields.orcid ?? "0000-0000-0000-0000 or https://orcid.org/…"}
          disabled={busy || readOnly || (mode !== "create" && !record?.can_edit_canonical)}
          fullWidth
        />
        <TextField
          label="Google Scholar URL"
          value={values.google_scholar_url ?? ""}
          onChange={(e) => set("google_scholar_url", e.target.value)}
          error={Boolean(fields.google_scholar_url)}
          helperText={fields.google_scholar_url ?? "https://scholar.google.com/…"}
          disabled={busy || readOnly || (mode !== "create" && !record?.can_edit_canonical)}
          fullWidth
        />
        <TextField
          label="Professional research URL"
          value={values.research_url ?? ""}
          onChange={(e) => set("research_url", e.target.value)}
          error={Boolean(fields.research_url)}
          helperText={fields.research_url ?? "http(s) only"}
          disabled={busy || readOnly || (mode !== "create" && !record?.can_edit_canonical)}
          fullWidth
        />
      </Box>

      {mode !== "create" && profileId ? (
        <SiteStaffResearchEditor
          siteId={siteId}
          profileId={profileId}
          canEdit={Boolean(record?.can_edit_canonical)}
          initialKeywords={(record?.research_keywords ?? []).map((row) => row.label)}
          readOnly={mode === "preview"}
        />
      ) : null}

      <Box component="section" aria-labelledby="staff-contact-form" sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 560 }}>
        <Typography id="staff-contact-form" variant="h6" component="h2">Professional contacts</Typography>
        <TextField label="Institutional email" value={values.institutional_email ?? ""} onChange={(e) => set("institutional_email", e.target.value)} error={Boolean(fields.institutional_email)} helperText={fields.institutional_email} disabled={busy || readOnly} fullWidth />
        <FormControlLabel control={<Switch checked={visibility.institutional_email} onChange={(e) => setVisibility("institutional_email", e.target.checked)} disabled={busy || readOnly} />} label="Show email publicly" />
        <TextField label="Office phone" value={values.office_phone ?? ""} onChange={(e) => set("office_phone", e.target.value)} disabled={busy || readOnly} fullWidth />
        <FormControlLabel control={<Switch checked={visibility.office_phone} onChange={(e) => setVisibility("office_phone", e.target.checked)} disabled={busy || readOnly} />} label="Show phone publicly" />
        <TextField label="Office location" value={values.office_location ?? ""} onChange={(e) => set("office_location", e.target.value)} disabled={busy || readOnly} fullWidth />
        <FormControlLabel control={<Switch checked={visibility.office_location} onChange={(e) => setVisibility("office_location", e.target.checked)} disabled={busy || readOnly} />} label="Show location publicly" />
        <TextField label="Professional website" value={values.professional_website ?? ""} onChange={(e) => set("professional_website", e.target.value)} error={Boolean(fields.professional_website)} helperText={fields.professional_website ?? "http(s) only"} disabled={busy || readOnly} fullWidth />
        <FormControlLabel control={<Switch checked={visibility.professional_website} onChange={(e) => setVisibility("professional_website", e.target.checked)} disabled={busy || readOnly} />} label="Show website publicly" />
        <FormControlLabel control={<Switch checked={visibility.approved_external_links} onChange={(e) => setVisibility("approved_external_links", e.target.checked)} disabled={busy || readOnly} />} label="Show approved links publicly" />
        {(values.approved_external_links ?? []).map((link, index) => (
          <Box key={`${link.url}-${index}`} sx={{ display: "flex", gap: 1, alignItems: "center" }}>
            <Typography sx={{ flex: 1 }}>{link.label}: {link.url}</Typography>
            {!readOnly ? (
              <Button size="small" onClick={() => set("approved_external_links", (values.approved_external_links ?? []).filter((_, i) => i !== index))} disabled={busy}>
                Remove
              </Button>
            ) : null}
          </Box>
        ))}
        {!readOnly ? (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <TextField size="small" label="Link label" value={linkDraft.label} onChange={(e) => setLinkDraft((prev) => ({ ...prev, label: e.target.value }))} disabled={busy} />
            <TextField size="small" label="Link URL" value={linkDraft.url} onChange={(e) => setLinkDraft((prev) => ({ ...prev, url: e.target.value }))} disabled={busy} sx={{ minWidth: 220 }} />
            <Button
              size="small"
              variant="outlined"
              disabled={busy || !linkDraft.label.trim() || !linkDraft.url.trim()}
              onClick={() => {
                set("approved_external_links", [...(values.approved_external_links ?? []), { label: linkDraft.label.trim(), url: linkDraft.url.trim() }]);
                setLinkDraft({ label: "", url: "" });
              }}
            >
              Add link
            </Button>
          </Box>
        ) : null}
      </Box>

      {!readOnly ? (
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          <Button variant="contained" disabled={busy} onClick={() => void save(false)}>Save Draft</Button>
          <Button variant="outlined" disabled={busy} onClick={() => void save(true)}>Save and Publish</Button>
          {mode === "edit" && record?.status === "PUBLISHED" ? (
            <Button disabled={busy || !etag} onClick={() => void unpublish()}>Unpublish</Button>
          ) : null}
          {mode === "edit" && record?.status !== "ARCHIVED" ? (
            <Button color="warning" disabled={busy || !etag} onClick={() => void archive()}>Archive</Button>
          ) : null}
          {mode === "edit" && profileId ? (
            <Button component={Link} href={`${staffAdminHref(siteId)}/${profileId}/preview`} disabled={busy}>Preview</Button>
          ) : null}
        </Box>
      ) : mode === "preview" && profileId ? (
        <Button component={Link} href={`${staffAdminHref(siteId)}/${profileId}/edit`}>Back to Edit</Button>
      ) : null}
    </Stack>
  );
}
