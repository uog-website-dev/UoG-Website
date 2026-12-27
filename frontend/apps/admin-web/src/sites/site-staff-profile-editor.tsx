"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { defaultStaffContactVisibility, emptyStaffProfileInput } from "@uog/types";
import type {
  SiteStaffProfile,
  SiteStaffProfileInput,
} from "@uog/types";
import { ConfirmDialog, FormErrorSummary, useToast } from "@uog/ui";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import {
  getSiteStaffProfile,
  previewSiteStaffProfile,
  staffProfileWorkflow,
  updateSiteStaffProfile,
} from "@/app/sites/staff-profile-actions";
import { StatusChip } from "@/admin/list-table";
import {
  STAFF_STATUS_LABELS,
} from "@/sites/staff-profile-utils";
import { staffAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteStaffAffiliationEditor } from "@/sites/site-staff-affiliation-editor";
import { SiteStaffCredentialEditor } from "@/sites/site-staff-credential-editor";
import { SiteStaffDirectoryNav } from "@/sites/site-staff-directory-nav";
import { SiteStaffLeadershipEditor } from "@/sites/site-staff-leadership-editor";
import {
  StaffAboutFields,
  StaffBasicFields,
  StaffContactFields,
  StaffResearchLinkFields,
} from "@/sites/site-staff-profile-fields";
import {
  StaffProfileStepActions,
  StaffProfileStepPanel,
  StaffProfileStepper,
} from "@/sites/site-staff-profile-stepper";
import {
  STAFF_PROFILE_FIELD_STEP,
  STAFF_PROFILE_STEPS,
  staffProfileFieldProblems,
} from "@/sites/site-staff-profile-steps";
import { SiteStaffResearchEditor } from "@/sites/site-staff-research-editor";
import { socialLinksHaveProblems } from "@/sites/staff-social-links-field";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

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
    social_links: data.social_links ?? [],
    contact_visibility: data.contact_visibility ?? defaultStaffContactVisibility(),
    biography: data.biography ?? "",
    teaching_interests: data.teaching_interests ?? "",
    responsibilities: data.responsibilities ?? "",
    about_sections: data.about_sections?.length
      ? data.about_sections
      : [
          ...(data.teaching_interests?.trim() ? [{ title: "Teaching interests", body: data.teaching_interests }] : []),
          ...(data.responsibilities?.trim() ? [{ title: "Responsibilities", body: data.responsibilities }] : []),
        ],
    orcid: data.orcid ?? "",
    google_scholar_url: data.google_scholar_url ?? "",
    research_url: data.research_url ?? "",
  };
}

export function SiteStaffProfileEditorPage({
  siteId,
  mode,
  profileId,
  initialProfile = null,
  initialEtag = null,
  initialError = null,
}: {
  siteId: number;
  mode: "edit" | "preview";
  profileId?: string;
  initialProfile?: SiteStaffProfile | null;
  initialEtag?: string | null;
  initialError?: unknown;
}) {
  const toast = useToast();
  const { permissions } = useSiteAdmin();
  const canUploadMedia = permissions.includes("content.media.upload");
  const [values, setValues] = useState<SiteStaffProfileInput>(() => initialProfile ? fromRecord(initialProfile) : emptyStaffProfileInput());
  const [record, setRecord] = useState<SiteStaffProfile | null>(initialProfile);
  const [etag, setEtag] = useState<string | null>(initialEtag);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(initialError);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<"archive" | "unpublish" | null>(null);
  const [active, setActive] = useState(0);
  const [visited, setVisited] = useState<Set<number>>(() => new Set([0]));
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let activeLoad = true;
    if (!profileId || initialProfile || initialError) return;
    setBusy(true);
    void (mode === "preview" ? previewSiteStaffProfile(siteId, profileId) : getSiteStaffProfile(siteId, profileId))
      .then((result) => {
        if (!activeLoad) return;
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
      .catch((cause) => { if (activeLoad) setError(cause); })
      .finally(() => { if (activeLoad) setBusy(false); });
    return () => { activeLoad = false; };
  }, [siteId, mode, profileId, initialProfile, initialError]);

  const fields = { ...staffFieldErrors(error), ...localErrors };
  const errorMessage = staffErrorMessage(error);
  const archived = record?.status === "ARCHIVED";
  const readOnly = mode === "preview" || archived || (record ? !record.can_edit_canonical : false);
  const warnings = record?.duplicate_warnings ?? [];
  const mediaSiteId = record?.home_site ?? siteId;
  const displayName = values.display_name || values.full_name || "Staff member";
  const step = STAFF_PROFILE_STEPS[active]!.key;

  function goTo(index: number) {
    setActive(index);
    setVisited((previous) => new Set(previous).add(index));
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  function validateCurrent() {
    const problems = staffProfileFieldProblems(values, socialLinksHaveProblems(values.social_links ?? []));
    const stepProblems = problems[step] ?? {};
    setLocalErrors(stepProblems);
    return Object.keys(stepProblems).length === 0;
  }

  async function save(publish = false) {
    const problems = staffProfileFieldProblems(values, socialLinksHaveProblems(values.social_links ?? []));
    const first = STAFF_PROFILE_STEPS.find((row) => problems[row.key] && Object.keys(problems[row.key]!).length > 0);
    if (first) {
      setLocalErrors(problems[first.key] ?? {});
      goTo(STAFF_PROFILE_STEPS.findIndex((row) => row.key === first.key));
      return;
    }
    const payload: SiteStaffProfileInput = {
      ...values,
      social_links: (values.social_links ?? [])
        .map((link) => ({ ...link, url: link.url.trim() }))
        .filter((link) => link.url),
    };
    setBusy(true);
    setError(null);
    setLocalErrors({});
    try {
      if (!profileId || !etag) return;
      const saved = unwrap(await updateSiteStaffProfile(siteId, profileId, etag, payload));
      setRecord(saved.data);
      setEtag(saved.etag);
      setValues(fromRecord(saved.data));
      if (!publish) toast.success(saved.data.status === "PUBLISHED" ? "Changes saved. The public profile is updated." : "Draft saved.");
      if (publish) {
        const published = unwrap(await staffProfileWorkflow(siteId, profileId, "publish", saved.etag ?? etag));
        setRecord(published.data);
        setEtag(published.etag);
        setValues(fromRecord(published.data));
        toast.success("Profile published.");
      }
    } catch (cause) {
      setError(cause);
      const firstField = Object.keys(staffFieldErrors(cause))[0];
      const target = firstField ? STAFF_PROFILE_FIELD_STEP[firstField] : undefined;
      if (target) goTo(STAFF_PROFILE_STEPS.findIndex((row) => row.key === target));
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
    setConfirming(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRecord(result.data.data);
    setEtag(result.data.etag);
    toast.success("Profile archived.");
  }

  async function unpublish() {
    if (!profileId || !etag) return;
    setBusy(true);
    setError(null);
    const result = await staffProfileWorkflow(siteId, profileId, "unpublish", etag);
    setBusy(false);
    setConfirming(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRecord(result.data.data);
    setEtag(result.data.etag);
    setValues(fromRecord(result.data.data));
    toast.success("Profile moved back to draft.");
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 1080 }}>
      <SiteStaffDirectoryNav
        title={record ? displayName : mode === "preview" ? "Preview" : "Edit profile"}
        description={mode === "preview" ? "Read-only view of this profile's details." : "Move through the same steps used when adding a profile. Related records save as you add them."}
        status={record ? (
          <StatusChip
            label={STAFF_STATUS_LABELS[record.status] ?? record.status}
            tone={record.status === "PUBLISHED" ? "success" : record.status === "ARCHIVED" ? "warning" : "default"}
          />
        ) : null}
      />
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      <FormErrorSummary errors={fields} />
      {warnings.map((warning) => (
        <Alert key={`${warning.code}-${warning.profile_id}`} severity="warning">
          {warning.message}
        </Alert>
      ))}
      {!record && !errorMessage ? <Typography color="text.secondary">Loading profile…</Typography> : null}
      {archived ? (
        <Alert severity="info">This profile is archived. It is kept for the record and can no longer be edited or published.</Alert>
      ) : record && !record.can_edit_canonical ? (
        <Alert severity="info">
          This profile is owned by another site. You can view it here, but only that site can change its main details.
        </Alert>
      ) : null}

      <StaffProfileStepper
        steps={STAFF_PROFILE_STEPS}
        active={active}
        visited={visited}
        busy={busy}
        onJump={(index) => {
          if (!readOnly && index > active && !validateCurrent()) return;
          setLocalErrors({});
          goTo(index);
        }}
      />

      {record ? (
        <>
      <StaffProfileStepPanel title="Basic details" headingRef={step === "basic" ? headingRef : undefined} hidden={step !== "basic"}>
        <StaffBasicFields values={values} fields={fields} disabled={busy || readOnly} onChange={setValues} />
      </StaffProfileStepPanel>

      {visited.has(1) ? (
      <StaffProfileStepPanel title="Photo and contact" headingRef={step === "contact" ? headingRef : undefined} hidden={step !== "contact"}>
        <StaffContactFields
          siteId={mediaSiteId}
          values={values}
          fields={fields}
          disabled={busy || readOnly}
          canUpload={canUploadMedia}
          photoUrl={record?.photo_url}
          onChange={setValues}
        />
      </StaffProfileStepPanel>
      ) : null}

      {profileId && visited.has(2) ? (
        <Box hidden={step !== "affiliation"} sx={{ display: step === "affiliation" ? "block" : "none" }}>
          {step === "affiliation" ? (
            <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none", mb: 1 }}>Affiliation</Typography>
          ) : null}
          <SiteStaffAffiliationEditor siteId={siteId} profileId={profileId} readOnly={mode === "preview" || archived} />
        </Box>
      ) : null}

      {profileId && visited.has(3) ? (
        <Box hidden={step !== "leadership"} sx={{ display: step === "leadership" ? "block" : "none" }}>
          {step === "leadership" ? (
            <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none", mb: 1 }}>Leadership</Typography>
          ) : null}
          <SiteStaffLeadershipEditor siteId={siteId} profileId={profileId} readOnly={mode === "preview" || archived} />
        </Box>
      ) : null}

      {visited.has(4) ? (
      <StaffProfileStepPanel title="About" headingRef={step === "about" ? headingRef : undefined} hidden={step !== "about"}>
        <StaffAboutFields values={values} fields={fields} disabled={busy || readOnly} readOnlyHtml={readOnly} onChange={setValues} />
      </StaffProfileStepPanel>
      ) : null}

      {profileId && visited.has(5) ? (
        <Box hidden={step !== "career"} sx={{ display: step === "career" ? "block" : "none" }}>
          {step === "career" ? (
            <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none", mb: 1 }}>Education and experience</Typography>
          ) : null}
          <SiteStaffCredentialEditor
            siteId={siteId}
            profileId={profileId}
            canEdit={Boolean(record?.can_edit_canonical)}
            readOnly={mode === "preview" || archived}
          />
        </Box>
      ) : null}

      {visited.has(6) ? (
      <Box hidden={step !== "research"} sx={{ display: step === "research" ? "grid" : "none", gap: 2 }}>
        {step === "research" ? (
          <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none" }}>Research</Typography>
        ) : null}
        <StaffProfileStepPanel title="Research profiles">
          <StaffResearchLinkFields
            values={values}
            fields={fields}
            disabled={busy || readOnly || !record?.can_edit_canonical}
            onChange={setValues}
          />
        </StaffProfileStepPanel>
        {profileId ? (
          <SiteStaffResearchEditor
            key={record?.id ?? "loading"}
            siteId={siteId}
            profileId={profileId}
            canEdit={Boolean(record?.can_edit_canonical)}
            initialKeywords={(record?.research_keywords ?? []).map((row) => row.label)}
            readOnly={mode === "preview" || archived}
          />
        ) : null}
      </Box>
      ) : null}
        </>
      ) : null}

      <StaffProfileStepActions>
        <Button onClick={() => { setLocalErrors({}); goTo(Math.max(active - 1, 0)); }} disabled={busy || active === 0}>Back</Button>
        <Box sx={{ flex: 1 }} />
        {!readOnly ? (
          record?.status === "PUBLISHED" ? (
            <Button variant="contained" disabled={busy} onClick={() => void save(false)}>Save changes</Button>
          ) : (
            <>
              <Button variant="outlined" disabled={busy} onClick={() => void save(false)}>Save draft</Button>
              <Button variant="contained" disabled={busy} onClick={() => void save(true)}>Save and publish</Button>
            </>
          )
        ) : null}
        {mode === "edit" && profileId ? (
          <Button component={Link} href={`${staffAdminHref(siteId)}/${profileId}/preview`} disabled={busy}>Preview</Button>
        ) : null}
        {mode === "preview" && profileId ? (
          <Button variant="outlined" component={Link} href={`${staffAdminHref(siteId)}/${profileId}/edit`}>Back to edit</Button>
        ) : null}
        {active < STAFF_PROFILE_STEPS.length - 1 ? (
          <Button
            variant={readOnly ? "contained" : "outlined"}
            disabled={busy}
            onClick={() => {
              if (!readOnly && !validateCurrent()) return;
              goTo(active + 1);
            }}
          >
            Continue
          </Button>
        ) : null}
        {mode === "edit" && record?.status === "PUBLISHED" ? (
          <Button disabled={busy || !etag} onClick={() => setConfirming("unpublish")}>Unpublish</Button>
        ) : null}
        {mode === "edit" && record ? (
          <Button color="error" disabled={busy || !etag} onClick={() => setConfirming("archive")}>Archive</Button>
        ) : null}
      </StaffProfileStepActions>
      <ConfirmDialog
        open={confirming !== null}
        title={confirming === "archive" ? "Archive this profile?" : "Unpublish this profile?"}
        description={confirming === "archive"
          ? "The profile is removed from the public directory and can no longer be edited or published. Its history is kept."
          : "The profile is removed from the public directory and returns to draft. You can publish it again later."}
        confirmLabel={confirming === "archive" ? "Archive profile" : "Unpublish"}
        confirmColor={confirming === "archive" ? "error" : "primary"}
        pending={busy}
        onConfirm={() => void (confirming === "archive" ? archive() : unpublish())}
        onCancel={() => { if (!busy) setConfirming(null); }}
      />
    </Stack>
  );
}
