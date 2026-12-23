"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { defaultStaffContactVisibility, emptyStaffProfileInput } from "@uog/types";
import type {
  Organization,
  SiteStaffProfileInput,
  StaffAffiliationInput,
  StaffExperience,
  StaffLeadershipInput,
  StaffQualification,
} from "@uog/types";
import { useToast } from "@uog/ui";
import { getOrganizationTree } from "@/app/organizations/actions";
import { createStaffAffiliation } from "@/app/sites/staff-affiliation-actions";
import { createStaffExperience, createStaffQualification } from "@/app/sites/staff-credential-actions";
import { createStaffLeadership } from "@/app/sites/staff-leadership-actions";
import {
  createSiteStaffProfile,
  getSiteStaffProfile,
  staffProfileWorkflow,
} from "@/app/sites/staff-profile-actions";
import { createStaffProfilePublication, replaceStaffResearchKeywords } from "@/app/sites/staff-research-actions";
import { staffAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteStaffAffiliationEditor, STAFF_AFFILIATION_TYPES } from "@/sites/site-staff-affiliation-editor";
import { SiteStaffCredentialEditor } from "@/sites/site-staff-credential-editor";
import { SiteStaffDirectoryNav } from "@/sites/site-staff-directory-nav";
import { SiteStaffLeadershipEditor, STAFF_LEADERSHIP_ROLES } from "@/sites/site-staff-leadership-editor";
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
  STAFF_PROFILE_ADD_STEPS,
  STAFF_PROFILE_FIELD_STEP,
  staffProfileFieldProblems,
  type StaffProfileAddStepKey,
} from "@/sites/site-staff-profile-steps";
import { SiteStaffResearchEditor, type StaffPublicationDraft } from "@/sites/site-staff-research-editor";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";
import { STAFF_CATEGORY_LABELS } from "@/sites/staff-profile-utils";
import { socialLinksHaveProblems, socialPlatformLabel } from "@/sites/staff-social-links-field";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

function plainText(html: string | undefined): string {
  return (html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function ReviewRow({ label, value }: { label: string; value: ReactNode }) {
  const empty = value === null || value === undefined || value === "";
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "200px 1fr" }, gap: { xs: 0, sm: 2 }, py: 0.75 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2" component="div" sx={{ overflowWrap: "anywhere", color: empty ? "text.disabled" : "text.primary" }}>
        {empty ? "Not provided" : value}
      </Typography>
    </Box>
  );
}

function ReviewCard({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gap: 0.5, pb: 1.5, borderBottom: 1, borderColor: "divider" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.5 }}>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700 }}>{title}</Typography>
        <Button size="small" onClick={onEdit} aria-label={`Change ${title.toLowerCase()}`}>Change</Button>
      </Box>
      {children}
    </Box>
  );
}

const PENDING_MESSAGE: Partial<Record<StaffProfileAddStepKey, string>> = {
  affiliation: "Add this affiliation, or clear the organization, before continuing.",
  leadership: "Add this leadership assignment, or clear the organization, before continuing.",
  career: "Add the unfinished education or experience entry, or clear it, before continuing.",
  research: "Add the unfinished keyword or publication, or clear it, before continuing.",
};

/**
 * Step-by-step form for adding a Staff profile. Core details and related
 * records are collected together, then saved when the draft is created.
 */
export function SiteStaffProfileWizard({ siteId }: { siteId: number }) {
  const router = useRouter();
  const toast = useToast();
  const { permissions } = useSiteAdmin();
  const canUploadMedia = permissions.includes("content.media.upload");
  const [active, setActive] = useState(0);
  const [visited, setVisited] = useState<Set<number>>(() => new Set([0]));
  const [values, setValues] = useState<SiteStaffProfileInput>(emptyStaffProfileInput);
  const [affiliations, setAffiliations] = useState<StaffAffiliationInput[]>([]);
  const [leadership, setLeadership] = useState<StaffLeadershipInput[]>([]);
  const [qualifications, setQualifications] = useState<StaffQualification[]>([]);
  const [experiences, setExperiences] = useState<StaffExperience[]>([]);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [publications, setPublications] = useState<StaffPublicationDraft[]>([]);
  const [pending, setPending] = useState<Partial<Record<StaffProfileAddStepKey, boolean>>>({});
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const needsOrganizations = visited.has(2) || STAFF_PROFILE_ADD_STEPS[active]?.key === "review";
  useEffect(() => {
    if (!needsOrganizations) return;
    let cancelled = false;
    void getOrganizationTree()
      .then((tree) => { if (!cancelled) setOrgs(unwrap(tree).results); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [needsOrganizations]);

  const serverFields = staffFieldErrors(error);
  const fields = { ...serverFields, ...localErrors };
  const visibility = values.contact_visibility ?? defaultStaffContactVisibility();
  const step = STAFF_PROFILE_ADD_STEPS[active]!.key;
  const publicAffiliation = affiliations.some((row) => row.organization && (row.visibility ?? "PUBLIC") === "PUBLIC");

  function markPending(key: StaffProfileAddStepKey, value: boolean) {
    setPending((previous) => (previous[key] === value ? previous : { ...previous, [key]: value }));
  }

  function validate(key: StaffProfileAddStepKey): Record<string, string> {
    if (key === "review") return {};
    const problems = staffProfileFieldProblems(values, socialLinksHaveProblems(values.social_links ?? []));
    const stepProblems = { ...(problems[key as keyof typeof problems] ?? {}) };
    if (pending[key] && PENDING_MESSAGE[key]) stepProblems.pending = PENDING_MESSAGE[key]!;
    return stepProblems;
  }

  function goTo(index: number) {
    setActive(index);
    setVisited((previous) => new Set(previous).add(index));
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  function next() {
    const problems = validate(step);
    setLocalErrors(problems);
    if (Object.keys(problems).length > 0) return;
    goTo(Math.min(active + 1, STAFF_PROFILE_ADD_STEPS.length - 1));
  }

  function back() {
    setLocalErrors({});
    goTo(Math.max(active - 1, 0));
  }

  function jumpTo(index: number) {
    for (let position = 0; position < index; position += 1) {
      const problems = validate(STAFF_PROFILE_ADD_STEPS[position]!.key);
      if (Object.keys(problems).length > 0) {
        setLocalErrors(problems);
        goTo(position);
        return;
      }
    }
    setLocalErrors({});
    goTo(index);
  }

  async function finish(publish: boolean) {
    for (let position = 0; position < STAFF_PROFILE_ADD_STEPS.length - 1; position += 1) {
      const problems = validate(STAFF_PROFILE_ADD_STEPS[position]!.key);
      if (Object.keys(problems).length > 0) {
        setLocalErrors(problems);
        goTo(position);
        return;
      }
    }
    if (publish && !publicAffiliation) {
      setLocalErrors({ organization: "Add a public affiliation. A profile needs one before it can be published." });
      goTo(STAFF_PROFILE_ADD_STEPS.findIndex((row) => row.key === "affiliation"));
      return;
    }
    const payload: SiteStaffProfileInput = {
      ...values,
      full_name: values.full_name?.trim(),
      display_name: values.display_name?.trim(),
      professional_title: values.professional_title?.trim(),
      institutional_email: values.institutional_email?.trim(),
      social_links: (values.social_links ?? []).map((link) => ({ ...link, url: link.url.trim() })).filter((link) => link.url),
    };
    setBusy(true);
    setError(null);
    setLocalErrors({});
    let createdId: string | null = null;
    try {
      const created = unwrap(await createSiteStaffProfile(siteId, payload));
      createdId = created.data.id;
      for (const affiliation of affiliations) {
        if (affiliation.organization) unwrap(await createStaffAffiliation(siteId, created.data.id, affiliation));
      }
      for (const assignment of leadership) {
        if (assignment.organization) unwrap(await createStaffLeadership(siteId, created.data.id, assignment));
      }
      for (const qualification of qualifications) {
        unwrap(await createStaffQualification(siteId, created.data.id, {
          degree: qualification.degree,
          field: qualification.field,
          institution: qualification.institution,
          year_completed: qualification.year_completed,
          verification_note: qualification.verification_note,
          sort_order: qualification.sort_order,
        }));
      }
      for (const experience of experiences) {
        unwrap(await createStaffExperience(siteId, created.data.id, {
          employer: experience.employer,
          role_title: experience.role_title,
          starts_on: experience.starts_on,
          ends_on: experience.ends_on,
          sort_order: experience.sort_order,
        }));
      }
      if (keywords.length > 0) unwrap(await replaceStaffResearchKeywords(siteId, created.data.id, keywords));
      for (const publication of publications) {
        const { id: _id, ...payloadPublication } = publication;
        unwrap(await createStaffProfilePublication(siteId, created.data.id, payloadPublication));
      }
      if (publish) {
        const fresh = unwrap(await getSiteStaffProfile(siteId, created.data.id));
        unwrap(await staffProfileWorkflow(siteId, created.data.id, "publish", fresh.etag ?? ""));
        toast.success("Profile published.");
      } else {
        toast.success("Draft saved.");
      }
      router.push(`${staffAdminHref(siteId)}/${created.data.id}/edit`);
    } catch (cause) {
      if (createdId) {
        toast.error(`The draft was saved, but: ${staffErrorMessage(cause) ?? "a later step failed"}. Finish it on the edit page.`);
        router.push(`${staffAdminHref(siteId)}/${createdId}/edit`);
        return;
      }
      setError(cause);
      const firstField = Object.keys(staffFieldErrors(cause))[0];
      const target = firstField ? STAFF_PROFILE_FIELD_STEP[firstField] : undefined;
      if (target) goTo(STAFF_PROFILE_ADD_STEPS.findIndex((row) => row.key === target));
    } finally {
      setBusy(false);
    }
  }

  const errorMessage = Object.keys(serverFields).length > 0
    ? "Some details need attention. Check the highlighted fields."
    : staffErrorMessage(error) ?? localErrors.pending ?? localErrors.organization ?? null;
  const stepIndex = useMemo(
    () => Object.fromEntries(STAFF_PROFILE_ADD_STEPS.map((row, index) => [row.key, index])),
    [],
  );

  return (
    <Stack spacing={3} sx={{ maxWidth: 1080 }}>
      <SiteStaffDirectoryNav
        title="Add staff profile"
        description="Complete each step with the same details used when editing a profile, then review and save."
      />

      <StaffProfileStepper steps={STAFF_PROFILE_ADD_STEPS} active={active} visited={visited} busy={busy} onJump={jumpTo} />

      {errorMessage ? <Alert severity="error" onClose={() => { setError(null); setLocalErrors({}); }}>{errorMessage}</Alert> : null}

      <StaffProfileStepPanel title="Basic details" headingRef={step === "basic" ? headingRef : undefined} hidden={step !== "basic"}>
        <StaffBasicFields values={values} fields={fields} autoSlug onChange={setValues} />
      </StaffProfileStepPanel>

      {visited.has(1) ? (
      <StaffProfileStepPanel title="Photo and contact" headingRef={step === "contact" ? headingRef : undefined} hidden={step !== "contact"}>
        <StaffContactFields siteId={siteId} values={values} fields={fields} canUpload={canUploadMedia} onChange={setValues} />
      </StaffProfileStepPanel>
      ) : null}

      {visited.has(2) ? (
      <Box hidden={step !== "affiliation"} sx={{ display: step === "affiliation" ? "block" : "none" }}>
        {step === "affiliation" ? (
          <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none", mb: 1 }}>Affiliation</Typography>
        ) : null}
        <SiteStaffAffiliationEditor
          siteId={siteId}
          drafts={affiliations}
          onDraftsChange={setAffiliations}
          onPendingChange={(value) => markPending("affiliation", value)}
        />
      </Box>
      ) : null}

      {visited.has(3) ? (
      <Box hidden={step !== "leadership"} sx={{ display: step === "leadership" ? "block" : "none" }}>
        {step === "leadership" ? (
          <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none", mb: 1 }}>Leadership</Typography>
        ) : null}
        <SiteStaffLeadershipEditor
          siteId={siteId}
          drafts={leadership}
          onDraftsChange={setLeadership}
          onPendingChange={(value) => markPending("leadership", value)}
        />
      </Box>
      ) : null}

      {visited.has(4) ? (
      <StaffProfileStepPanel title="About" headingRef={step === "about" ? headingRef : undefined} hidden={step !== "about"}>
        <StaffAboutFields values={values} fields={fields} onChange={setValues} />
      </StaffProfileStepPanel>
      ) : null}

      {visited.has(5) ? (
      <Box hidden={step !== "career"} sx={{ display: step === "career" ? "block" : "none" }}>
        {step === "career" ? (
          <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none", mb: 1 }}>Education and experience</Typography>
        ) : null}
        <SiteStaffCredentialEditor
          siteId={siteId}
          canEdit
          draftQualifications={qualifications}
          draftExperiences={experiences}
          onDraftQualificationsChange={setQualifications}
          onDraftExperiencesChange={setExperiences}
          onPendingChange={(value) => markPending("career", value)}
        />
      </Box>
      ) : null}

      {visited.has(6) ? (
      <Box hidden={step !== "research"} sx={{ display: step === "research" ? "grid" : "none", gap: 2 }}>
        {step === "research" ? (
          <Typography ref={headingRef} tabIndex={-1} variant="h6" component="h2" sx={{ outline: "none" }}>Research</Typography>
        ) : null}
        <StaffProfileStepPanel title="Research profiles">
          <StaffResearchLinkFields values={values} fields={fields} onChange={setValues} />
        </StaffProfileStepPanel>
        <SiteStaffResearchEditor
          siteId={siteId}
          canEdit
          draftKeywords={keywords}
          draftPublications={publications}
          onDraftKeywordsChange={setKeywords}
          onDraftPublicationsChange={setPublications}
          onPendingChange={(value) => markPending("research", value)}
        />
      </Box>
      ) : null}

      <StaffProfileStepPanel title="Review" headingRef={step === "review" ? headingRef : undefined} hidden={step !== "review"}>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Check the details below. Publishing makes the profile visible in the public staff directory straight away.
          </Typography>
          <ReviewCard title="Basic details" onEdit={() => goTo(stepIndex.basic!)}>
            <ReviewRow label="Full name" value={values.full_name} />
            <ReviewRow label="Display name" value={values.display_name} />
            <ReviewRow label="Job title" value={values.professional_title} />
            <ReviewRow label="Category" value={STAFF_CATEGORY_LABELS[values.category ?? "OTHER"]} />
            <ReviewRow label="Web address" value={values.slug ? `/staff/${values.slug}` : "Created from the name"} />
            <ReviewRow label="Staff ID" value={values.institutional_identifier} />
          </ReviewCard>
          <ReviewCard title="Photo and contact" onEdit={() => goTo(stepIndex.contact!)}>
            <ReviewRow label="Photograph" value={values.photo_asset ? `Selected${visibility.photo ? "" : " (hidden)"}` : ""} />
            <ReviewRow label="Work email" value={values.institutional_email ? `${values.institutional_email}${visibility.institutional_email ? "" : " (hidden)"}` : ""} />
            <ReviewRow label="Office phone" value={values.office_phone ? `${values.office_phone}${visibility.office_phone ? "" : " (hidden)"}` : ""} />
            <ReviewRow label="Office location" value={values.office_location ? `${values.office_location}${visibility.office_location ? "" : " (hidden)"}` : ""} />
            <ReviewRow label="Personal website" value={values.professional_website} />
            <ReviewRow label="Additional links" value={(values.approved_external_links ?? []).map((link) => link.label).join(", ")} />
            <ReviewRow
              label="Social media"
              value={(values.social_links ?? []).filter((link) => link.url.trim()).map((link) => socialPlatformLabel(link.platform)).join(", ")}
            />
          </ReviewCard>
          <ReviewCard title="Affiliation" onEdit={() => goTo(stepIndex.affiliation!)}>
            {affiliations.length === 0 ? <ReviewRow label="Organization" value="" /> : affiliations.map((row, index) => (
              <ReviewRow
                key={`${row.organization}-${index}`}
                label={row.is_primary ? "Primary" : "Affiliation"}
                value={[
                  orgs.find((org) => org.id === row.organization)?.name,
                  STAFF_AFFILIATION_TYPES.find((item) => item.value === row.affiliation_type)?.label,
                  row.position,
                  row.rank,
                  (row.visibility ?? "PUBLIC") === "PUBLIC" ? "Public" : "Hidden",
                ].filter(Boolean).join(" · ")}
              />
            ))}
          </ReviewCard>
          <ReviewCard title="Leadership" onEdit={() => goTo(stepIndex.leadership!)}>
            {leadership.length === 0 ? <ReviewRow label="Assignments" value="" /> : leadership.map((row, index) => (
              <ReviewRow
                key={`${row.organization}-${index}`}
                label={row.role_title || STAFF_LEADERSHIP_ROLES.find((item) => item.value === row.role)?.label || "Role"}
                value={row.is_public === false ? "Hidden" : "Public"}
              />
            ))}
          </ReviewCard>
          <ReviewCard title="About" onEdit={() => goTo(stepIndex.about!)}>
            <ReviewRow label="About" value={plainText(values.biography).slice(0, 220) + (plainText(values.biography).length > 220 ? "…" : "")} />
            {(values.about_sections ?? []).filter((row) => row.title.trim() || plainText(row.body)).map((row, index) => (
              <ReviewRow key={`${row.title}-${index}`} label={row.title.trim() || "Untitled section"} value={plainText(row.body)} />
            ))}
          </ReviewCard>
          <ReviewCard title="Education" onEdit={() => goTo(stepIndex.career!)}>
            <ReviewRow label="Qualifications" value={qualifications.map((row) => row.degree).filter(Boolean).join(", ")} />
            <ReviewRow label="Experience" value={experiences.map((row) => row.role_title || row.employer).filter(Boolean).join(", ")} />
          </ReviewCard>
          <ReviewCard title="Research" onEdit={() => goTo(stepIndex.research!)}>
            <ReviewRow label="ORCID iD" value={values.orcid} />
            <ReviewRow label="Google Scholar" value={values.google_scholar_url} />
            <ReviewRow label="Other research profile" value={values.research_url} />
            <ReviewRow label="Keywords" value={keywords.join(", ")} />
            <ReviewRow label="Publications" value={publications.map((row) => row.title).filter(Boolean).join(", ")} />
          </ReviewCard>
          {!publicAffiliation ? (
            <Alert severity="info">Without a public affiliation the profile can be saved as a draft, but not published.</Alert>
          ) : null}
        </Stack>
      </StaffProfileStepPanel>

      <StaffProfileStepActions>
        <Button onClick={back} disabled={busy || active === 0}>Back</Button>
        <Box sx={{ flex: 1 }} />
        {step === "review" ? (
          <>
            <Button variant="outlined" disabled={busy} onClick={() => void finish(false)}>Save as draft</Button>
            <Button variant="contained" disabled={busy} onClick={() => void finish(true)}>Save and publish</Button>
          </>
        ) : (
          <>
            {active >= 1 ? (
              <Button disabled={busy} onClick={() => jumpTo(STAFF_PROFILE_ADD_STEPS.length - 1)}>Skip to review</Button>
            ) : null}
            <Button variant="contained" disabled={busy} onClick={next}>Continue</Button>
          </>
        )}
      </StaffProfileStepActions>
    </Stack>
  );
}

export { slugFromName } from "@/sites/site-staff-profile-steps";
