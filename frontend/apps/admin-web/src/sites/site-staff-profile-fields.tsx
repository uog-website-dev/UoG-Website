"use client";

import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import dynamic from "next/dynamic";
import { useState } from "react";

import { defaultStaffContactVisibility } from "@uog/types";
import type {
  SiteStaffProfileInput,
  StaffAboutSection,
  StaffContactVisibility,
  StaffExternalLink,
  StaffProfileCategory,
} from "@uog/types";
import { SiteImageField } from "@/sites/site-image-field";
import { slugFromName } from "@/sites/site-staff-profile-steps";
import { STAFF_CATEGORY_LABELS, staffInitials, staffPhotoSrc } from "@/sites/staff-profile-utils";
import { StaffSocialLinksField } from "@/sites/staff-social-links-field";

const RichTextEditor = dynamic(
  () => import("@/sites/rich-text-editor").then((module) => module.RichTextEditor),
  { ssr: false },
);

const CATEGORIES = (Object.keys(STAFF_CATEGORY_LABELS) as StaffProfileCategory[]).map((value) => ({
  value,
  label: STAFF_CATEGORY_LABELS[value],
}));

export function StaffBasicFields({
  values,
  fields,
  disabled,
  autoSlug,
  onChange,
}: {
  values: SiteStaffProfileInput;
  fields: Record<string, string>;
  disabled?: boolean;
  autoSlug?: boolean;
  onChange: (next: SiteStaffProfileInput) => void;
}) {
  const [slugEdited, setSlugEdited] = useState(!autoSlug);

  function set<K extends keyof SiteStaffProfileInput>(key: K, value: SiteStaffProfileInput[K]) {
    onChange({ ...values, [key]: value });
  }

  function setFullName(value: string) {
    onChange({
      ...values,
      full_name: value,
      slug: autoSlug && !slugEdited ? slugFromName(values.display_name || value) : values.slug,
    });
  }

  function setDisplayName(value: string) {
    onChange({
      ...values,
      display_name: value,
      slug: autoSlug && !slugEdited ? slugFromName(value || values.full_name || "") : values.slug,
    });
  }

  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
      <TextField label="Full name" value={values.full_name ?? ""} onChange={(e) => setFullName(e.target.value)} error={Boolean(fields.full_name)} helperText={fields.full_name ?? "Legal name without titles."} required disabled={disabled} autoFocus={!disabled} />
      <TextField label="Display name" value={values.display_name ?? ""} onChange={(e) => setDisplayName(e.target.value)} error={Boolean(fields.display_name)} helperText={fields.display_name ?? "As shown publicly, e.g. Dr. Ada Lovelace."} disabled={disabled} />
      <TextField label="Job title" value={values.professional_title ?? ""} onChange={(e) => set("professional_title", e.target.value)} error={Boolean(fields.professional_title)} helperText={fields.professional_title ?? "e.g. Associate Professor of Computer Science."} required disabled={disabled} />
      <TextField select label="Category" value={values.category ?? "OTHER"} onChange={(e) => set("category", e.target.value as StaffProfileCategory)} disabled={disabled}>
        {CATEGORIES.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
      </TextField>
      <TextField
        label="Web address"
        value={values.slug ?? ""}
        onChange={(e) => { setSlugEdited(true); set("slug", e.target.value.toLowerCase()); }}
        error={Boolean(fields.slug)}
        helperText={fields.slug ?? `Profile page: /staff/${values.slug || "…"}`}
        disabled={disabled}
      />
      <TextField label="Staff ID" value={values.institutional_identifier ?? ""} onChange={(e) => set("institutional_identifier", e.target.value)} error={Boolean(fields.institutional_identifier)} helperText={fields.institutional_identifier ?? "Optional. Not shown publicly."} disabled={disabled} />
    </Box>
  );
}

export function StaffContactFields({
  siteId,
  values,
  fields,
  disabled,
  canUpload,
  photoUrl,
  onChange,
}: {
  siteId: number;
  values: SiteStaffProfileInput;
  fields: Record<string, string>;
  disabled?: boolean;
  canUpload: boolean;
  photoUrl?: string | null;
  onChange: (next: SiteStaffProfileInput) => void;
}) {
  const [linkDraft, setLinkDraft] = useState<StaffExternalLink>({ label: "", url: "" });
  const visibility = values.contact_visibility ?? defaultStaffContactVisibility();
  const name = values.display_name || values.full_name || "Staff member";

  function set<K extends keyof SiteStaffProfileInput>(key: K, value: SiteStaffProfileInput[K]) {
    onChange({ ...values, [key]: value });
  }

  function setVisibility(key: keyof StaffContactVisibility, value: boolean) {
    onChange({
      ...values,
      contact_visibility: { ...visibility, [key]: value },
    });
  }

  return (
    <>
      <Box sx={{ display: "flex", gap: 2, alignItems: "center" }}>
        {photoUrl && visibility.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={staffPhotoSrc(photoUrl)}
            alt={values.photo_alt_text || name}
            width={72}
            height={72}
            style={{ objectFit: "cover", borderRadius: 8 }}
          />
        ) : (
          <Avatar sx={{ width: 64, height: 64, bgcolor: "action.selected", color: "text.primary", fontWeight: 700 }}>
            {staffInitials(name)}
          </Avatar>
        )}
        <Typography variant="body2" color="text.secondary">
          A clear, recent head-and-shoulders photo works best. Without one, visitors see these initials.
        </Typography>
      </Box>
      {!disabled ? (
        <SiteImageField
          siteId={siteId}
          label="Photograph"
          optional
          canUpload={canUpload}
          value={{ assetId: values.photo_asset ?? null, alt: values.photo_alt_text ?? "" }}
          onChange={(nextImage) => onChange({ ...values, photo_asset: nextImage.assetId, photo_alt_text: nextImage.alt })}
          helperText="Choose an image from the Media Library or upload a new one."
        />
      ) : null}
      <FormControlLabel control={<Switch checked={visibility.photo} onChange={(e) => setVisibility("photo", e.target.checked)} disabled={disabled} />} label="Show photograph publicly" />
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
        <Box sx={{ display: "grid" }}>
          <TextField label="Work email" type="email" value={values.institutional_email ?? ""} onChange={(e) => set("institutional_email", e.target.value)} error={Boolean(fields.institutional_email)} helperText={fields.institutional_email ?? "University address, e.g. name@uog.edu.et."} disabled={disabled} />
          <FormControlLabel control={<Switch checked={visibility.institutional_email} onChange={(e) => setVisibility("institutional_email", e.target.checked)} disabled={disabled} />} label="Show publicly" />
        </Box>
        <Box sx={{ display: "grid" }}>
          <TextField label="Office phone" type="tel" value={values.office_phone ?? ""} onChange={(e) => set("office_phone", e.target.value)} error={Boolean(fields.office_phone)} helperText={fields.office_phone ?? "Include the country code, e.g. +251 58 …"} disabled={disabled} />
          <FormControlLabel control={<Switch checked={visibility.office_phone} onChange={(e) => setVisibility("office_phone", e.target.checked)} disabled={disabled} />} label="Show publicly" />
        </Box>
        <Box sx={{ display: "grid" }}>
          <TextField label="Office location" value={values.office_location ?? ""} onChange={(e) => set("office_location", e.target.value)} helperText="Building and room, e.g. Maraki Campus, Block 3, Room 210." disabled={disabled} />
          <FormControlLabel control={<Switch checked={visibility.office_location} onChange={(e) => setVisibility("office_location", e.target.checked)} disabled={disabled} />} label="Show publicly" />
        </Box>
        <Box sx={{ display: "grid" }}>
          <TextField label="Personal website" value={values.professional_website ?? ""} onChange={(e) => set("professional_website", e.target.value)} error={Boolean(fields.professional_website)} helperText={fields.professional_website ?? "Optional. Starts with https://."} disabled={disabled} />
          <FormControlLabel control={<Switch checked={visibility.professional_website} onChange={(e) => setVisibility("professional_website", e.target.checked)} disabled={disabled} />} label="Show publicly" />
        </Box>
      </Box>
      <FormControlLabel control={<Switch checked={visibility.approved_external_links} onChange={(e) => setVisibility("approved_external_links", e.target.checked)} disabled={disabled} />} label="Show additional links publicly" />
      {(values.approved_external_links ?? []).map((link, index) => (
        <Box key={`${link.url}-${index}`} sx={{ display: "flex", gap: 1, alignItems: "center" }}>
          <Typography variant="body2" sx={{ flex: 1, overflowWrap: "anywhere" }}><strong>{link.label}</strong> · {link.url}</Typography>
          {!disabled ? (
            <Button size="small" onClick={() => set("approved_external_links", (values.approved_external_links ?? []).filter((_, i) => i !== index))}>
              Remove
            </Button>
          ) : null}
        </Box>
      ))}
      {!disabled ? (
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          <TextField size="small" label="Link label" value={linkDraft.label} onChange={(e) => setLinkDraft((prev) => ({ ...prev, label: e.target.value }))} />
          <TextField size="small" label="Link URL" value={linkDraft.url} onChange={(e) => setLinkDraft((prev) => ({ ...prev, url: e.target.value }))} sx={{ minWidth: 220 }} />
          <Button
            size="small"
            variant="outlined"
            disabled={!linkDraft.label.trim() || !linkDraft.url.trim()}
            onClick={() => {
              set("approved_external_links", [...(values.approved_external_links ?? []), { label: linkDraft.label.trim(), url: linkDraft.url.trim() }]);
              setLinkDraft({ label: "", url: "" });
            }}
          >
            Add link
          </Button>
        </Box>
      ) : null}
      <Typography variant="subtitle2" component="h3" sx={{ mt: 1 }}>Social media</Typography>
      <Typography variant="body2" color="text.secondary">Official or professional accounts only. Each platform can be added once.</Typography>
      <StaffSocialLinksField value={values.social_links ?? []} onChange={(nextLinks) => set("social_links", nextLinks)} disabled={disabled} error={fields.social_links} />
      <FormControlLabel control={<Switch checked={visibility.social_links ?? true} onChange={(e) => setVisibility("social_links", e.target.checked)} disabled={disabled} />} label="Show social media links publicly" />
    </>
  );
}

export function staffAboutSections(values: Pick<SiteStaffProfileInput, "about_sections" | "teaching_interests" | "responsibilities">): StaffAboutSection[] {
  if (values.about_sections?.length) return values.about_sections;
  const sections: StaffAboutSection[] = [];
  if (values.teaching_interests?.trim()) sections.push({ title: "Teaching interests", body: values.teaching_interests });
  if (values.responsibilities?.trim()) sections.push({ title: "Responsibilities", body: values.responsibilities });
  return sections;
}

function withAboutSections(values: SiteStaffProfileInput, sections: StaffAboutSection[]): SiteStaffProfileInput {
  const named = (title: string) => sections.find((row) => row.title.trim().toLowerCase() === title)?.body ?? "";
  return {
    ...values,
    about_sections: sections,
    teaching_interests: named("teaching interests"),
    responsibilities: named("responsibilities"),
  };
}

export function StaffAboutFields({
  values,
  fields,
  disabled,
  readOnlyHtml,
  onChange,
}: {
  values: SiteStaffProfileInput;
  fields: Record<string, string>;
  disabled?: boolean;
  readOnlyHtml?: boolean;
  onChange: (next: SiteStaffProfileInput) => void;
}) {
  const sections = staffAboutSections(values);
  if (readOnlyHtml) {
    return (
      <>
        {values.biography ? <Box dangerouslySetInnerHTML={{ __html: values.biography }} /> : null}
        {sections.map((section, index) => (
          <Box key={`${section.title}-${index}`}>
            <Typography variant="subtitle1" component="h3">{section.title}</Typography>
            {section.body ? <Box dangerouslySetInnerHTML={{ __html: section.body }} /> : null}
          </Box>
        ))}
      </>
    );
  }
  function updateSection(index: number, patch: Partial<StaffAboutSection>) {
    onChange(withAboutSections(values, sections.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row))));
  }
  return (
    <>
      <RichTextEditor label="About" value={values.biography ?? ""} onChange={(html) => onChange({ ...values, biography: html })} onSave={() => undefined} disabled={disabled} error={fields.biography ?? ""} placeholder="Two or three short paragraphs: current role, background and main achievements." />
      {sections.map((section, index) => (
        <Box key={index} sx={{ display: "grid", gap: 1 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
            <TextField
              size="small"
              label="Section title"
              value={section.title}
              disabled={disabled}
              onChange={(event) => updateSection(index, { title: event.target.value })}
              placeholder="e.g. Grants and awards"
              sx={{ flex: 1 }}
            />
            <Button size="small" color="error" disabled={disabled} onClick={() => onChange(withAboutSections(values, sections.filter((_, rowIndex) => rowIndex !== index)))}>
              Remove
            </Button>
          </Box>
          <RichTextEditor
            label={section.title.trim() || `Section ${index + 1}`}
            value={section.body}
            onChange={(html) => updateSection(index, { body: html })}
            onSave={() => undefined}
            disabled={disabled}
            placeholder="Optional details for this section."
          />
        </Box>
      ))}
      {fields.about_sections ? <Typography variant="body2" color="error">{fields.about_sections}</Typography> : null}
      <Box>
        <Button
          size="small"
          variant="outlined"
          disabled={disabled || sections.length >= 12}
          onClick={() => onChange(withAboutSections(values, [...sections, { title: "", body: "" }]))}
        >
          Add section
        </Button>
      </Box>
      <Typography variant="caption" color="text.secondary">Add a titled section such as Grants and awards. Empty sections are not shown on the public profile.</Typography>
    </>
  );
}

export function StaffResearchLinkFields({
  values,
  fields,
  disabled,
  onChange,
}: {
  values: SiteStaffProfileInput;
  fields: Record<string, string>;
  disabled?: boolean;
  onChange: (next: SiteStaffProfileInput) => void;
}) {
  function set<K extends keyof SiteStaffProfileInput>(key: K, value: SiteStaffProfileInput[K]) {
    onChange({ ...values, [key]: value });
  }
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
      <TextField label="ORCID iD" value={values.orcid ?? ""} onChange={(e) => set("orcid", e.target.value)} error={Boolean(fields.orcid)} helperText={fields.orcid ?? "e.g. 0000-0002-1825-0097."} disabled={disabled} />
      <TextField label="Google Scholar" value={values.google_scholar_url ?? ""} onChange={(e) => set("google_scholar_url", e.target.value)} error={Boolean(fields.google_scholar_url)} helperText={fields.google_scholar_url ?? "Link to the Scholar profile page."} disabled={disabled} />
      <TextField label="Other research profile" value={values.research_url ?? ""} onChange={(e) => set("research_url", e.target.value)} error={Boolean(fields.research_url)} helperText={fields.research_url ?? "e.g. a university research page."} disabled={disabled} sx={{ gridColumn: { sm: "1 / -1" } }} />
    </Box>
  );
}
