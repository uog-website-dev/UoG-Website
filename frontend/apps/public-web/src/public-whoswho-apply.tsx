"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";
import { WhoApplicationSheet, printWhoApplication, type WhoApplicationRecord } from "@/public-whoswho-sheet";
import { PageBanner } from "@/public-motion";

const STEPS = [
  { label: "Personal details", hint: "Name, title, and directory category" },
  { label: "Contact and affiliation", hint: "How the university can reach you" },
  { label: "Education", hint: "Qualifications and institutions" },
  { label: "Career", hint: "Positions and responsibilities" },
  { label: "Biography", hint: "Public biography and research" },
  { label: "Achievements", hint: "Publications, awards, and contributions" },
  { label: "Documents", hint: "Supporting files before review" },
  { label: "Review", hint: "Check, print, and submit" },
] as const;

const CATEGORIES = [
  ["academic", "Distinguished academic"],
  ["alumni", "Distinguished alumni"],
  ["leadership", "University leadership"],
  ["staff", "Current or former staff"],
  ["researcher", "Distinguished researcher"],
  ["partner", "Institutional partner"],
  ["community", "Community contributor"],
  ["other", "Other distinguished individual"],
] as const;
const GENDERS = ["Male", "Female"] as const;
const DOCUMENT_TYPES = [
  ["cv", "Curriculum vitae"],
  ["certificate", "Certificate"],
  ["award", "Award evidence"],
  ["publication", "Publication"],
  ["other", "Other supporting document"],
] as const;
const MAX_ROWS = 20;
const MAX_DOCUMENTS = 8;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const ALLOWED_UPLOADS = [".pdf", ".docx", ".jpg", ".jpeg", ".png"];

type EducationRow = { qualification: string; field_of_study: string; institution: string; country: string; start_year: string; end_year: string; description: string };
type CareerRow = { position: string; organization: string; department: string; location: string; start_date: string; end_date: string; responsibilities: string };
type PublicationRow = { title: string; publication_type: string; authors: string; publisher: string; year: string; doi: string; url: string; description: string };
type AwardRow = { title: string; organization: string; year: string; description: string };
type PendingFile = { document_type: string; file: File };

interface ApplicationValues {
  first_name: string;
  middle_name: string;
  last_name: string;
  full_name: string;
  professional_title: string;
  gender: string;
  nationality: string;
  date_of_birth: string;
  category: string;
  headline: string;
  applicant_email: string;
  applicant_phone: string;
  alternate_phone: string;
  country: string;
  city: string;
  organization: string;
  affiliation: string;
  college: string;
  faculty: string;
  department: string;
  former_position: string;
  current_position: string;
  short_biography: string;
  biography: string;
  education: EducationRow[];
  career: CareerRow[];
  publications: PublicationRow[];
  awards: AwardRow[];
  achievements: string;
  contributions: string;
  memberships: string;
  research_interests: string;
  personal_statement: string;
  consent_to_publish: boolean;
  website: string;
}

const EMPTY_EDUCATION: EducationRow = { qualification: "", field_of_study: "", institution: "", country: "", start_year: "", end_year: "", description: "" };
const EMPTY_CAREER: CareerRow = { position: "", organization: "", department: "", location: "", start_date: "", end_date: "", responsibilities: "" };
const EMPTY_PUBLICATION: PublicationRow = { title: "", publication_type: "", authors: "", publisher: "", year: "", doi: "", url: "", description: "" };
const EMPTY_AWARD: AwardRow = { title: "", organization: "", year: "", description: "" };

const EMPTY: ApplicationValues = {
  first_name: "", middle_name: "", last_name: "", full_name: "", professional_title: "", gender: "", nationality: "", date_of_birth: "",
  category: "other", headline: "", applicant_email: "", applicant_phone: "", alternate_phone: "", country: "", city: "", organization: "",
  affiliation: "", college: "", faculty: "", department: "", former_position: "", current_position: "", short_biography: "", biography: "",
  education: [{ ...EMPTY_EDUCATION }], career: [{ ...EMPTY_CAREER }], publications: [{ ...EMPTY_PUBLICATION }], awards: [{ ...EMPTY_AWARD }],
  achievements: "", contributions: "", memberships: "", research_interests: "", personal_statement: "", consent_to_publish: false, website: "",
};

const PANEL_SX = {
  p: 0,
  bgcolor: "transparent",
} as const;

// MUI multiline fields autosize on every render. With several repeating rows that
// measurement can re-enter the controlled onChange path and drop keystrokes.
const FIXED_TEXTAREA = { inputComponent: "textarea" } as const;
type RepeatKey = "education" | "career" | "publications" | "awards";

function fieldError(body: unknown): string {
  if (!body || typeof body !== "object") return "The application could not be saved.";
  const record = body as Record<string, unknown>;
  for (const value of Object.values(record)) {
    if (typeof value === "string") return value;
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  }
  return "The application could not be saved.";
}

function displayName(values: ApplicationValues): string {
  return values.full_name.trim() || [values.first_name, values.middle_name, values.last_name].filter(Boolean).join(" ");
}

function documentLabel(value: string) {
  return DOCUMENT_TYPES.find(([key]) => key === value)?.[1] ?? value;
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function FieldGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box>
      <Typography component="h3" variant="subtitle2" sx={{ mb: 1.5, fontWeight: 750, color: "primary.main" }}>{title}</Typography>
      <Stack spacing={2}>{children}</Stack>
    </Box>
  );
}

function EntryCard({
  title,
  onRemove,
  children,
}: {
  title: string;
  onRemove?: () => void;
  children: ReactNode;
}) {
  return (
    <Box sx={{ py: 1, bgcolor: "transparent" }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 2 }}>
        <Typography fontWeight={750}>{title}</Typography>
        {onRemove ? <Button type="button" size="small" color="inherit" onClick={onRemove}>Remove</Button> : null}
      </Stack>
      <Stack spacing={2}>{children}</Stack>
    </Box>
  );
}

function StepRail({
  step,
  visited,
  busy,
  onJump,
}: {
  step: number;
  visited: number;
  busy: boolean;
  onJump: (index: number) => void;
}) {
  return (
    <Box component="nav" aria-label="Application steps" sx={{ ...PANEL_SX, position: { md: "sticky" }, top: { md: 88 } }}>
      <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 800, letterSpacing: "0.12em" }}>Application progress</Typography>
      <Typography sx={{ mt: 0.5, mb: 2, fontWeight: 750 }}>Step {step + 1} of {STEPS.length}</Typography>
      <LinearProgress aria-label="Application progress" aria-valuetext={`Step ${step+1} of ${STEPS.length}`} variant="determinate" value={((step + 1) / STEPS.length) * 100} sx={{ mb: 2, height: 6, borderRadius: 99 }} />
      <Stack spacing={0.25}>
        {STEPS.map((item, index) => {
          const current = index === step;
          const complete = index < step || (index <= visited && index !== step);
          const reachable = index <= visited;
          return (
            <Button
              key={item.label}
              type="button"
              onClick={() => onJump(index)}
              disabled={busy || !reachable}
              aria-current={current ? "step" : undefined}
              sx={{
                justifyContent: "flex-start",
                alignItems: "flex-start",
                gap: 1.25,
                px: 1.25,
                py: 1,
                textAlign: "left",
                textTransform: "none",
                borderRadius: 1,
                color: current ? "primary.main" : "text.primary",
                bgcolor: "transparent",
                "&:hover": { bgcolor: "transparent" },
                "&.Mui-disabled": { color: "text.disabled" },
              }}
            >
              <Box
                aria-hidden
                sx={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                  fontSize: 13,
                  fontWeight: 800,
                  border: "1px solid",
                  borderColor: current || complete ? "primary.main" : "divider",
                  bgcolor: "transparent",
                  color: current || complete ? "primary.main" : "text.secondary",
                }}
              >
                {complete && !current ? "✓" : index + 1}
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: current ? 800 : 650, lineHeight: 1.3, color: "inherit" }}>{item.label}</Typography>
                <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>
                  {item.hint}
                </Typography>
              </Box>
            </Button>
          );
        })}
      </Stack>
    </Box>
  );
}

export function PublicWhoWhoApply() {
  const site = usePublicSiteBranding();
  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState(0);
  const [values, setValues] = useState<ApplicationValues>(EMPTY);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [documentType, setDocumentType] = useState("cv");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ reference: string; token: string; record: WhoApplicationRecord } | null>(null);
  const [submitted, setSubmitted] = useState<WhoApplicationRecord | null>(null);
  usePublicBreadcrumbTitle("Submit a biography");

  const stepHeading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (submitted) window.scrollTo({ top: 0 });
    else if (previousStep.current !== step) {
      stepHeading.current?.focus({ preventScroll: true });
      stepHeading.current?.scrollIntoView?.({ block: "start" });
    }
    previousStep.current = step;
  }, [step, submitted]);

  if (!site.modules.whoswho) {
    return (
      <Box sx={{ maxWidth: 960, mx: "auto", px: 2, py: 6 }}>
        <Typography component="h1" variant="h4">Who's Who is not available</Typography>
        <Typography sx={{ mt: 1 }}>This Site has not published a Who's Who directory.</Typography>
      </Box>
    );
  }

  function set<K extends keyof ApplicationValues>(key: K, value: ApplicationValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function patchRow<K extends RepeatKey>(key: K, index: number, patch: Partial<ApplicationValues[K][number]>) {
    setValues((current) => ({
      ...current,
      [key]: current[key].map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row),
    }));
  }

  function addRow<K extends RepeatKey>(key: K, row: ApplicationValues[K][number]) {
    setValues((current) => current[key].length >= MAX_ROWS ? current : ({ ...current, [key]: [...current[key], row] }));
  }

  function removeRow<K extends RepeatKey>(key: K, index: number) {
    setValues((current) => current[key].length < 2 ? current : ({
      ...current,
      [key]: current[key].filter((_, rowIndex) => rowIndex !== index),
    }));
  }

  function validate(current: number): string | null {
    if (current === 0 && !displayName(values)) return "Enter the applicant's name.";
    if (current === 1 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.applicant_email.trim())) return "Enter a valid email address.";
    if (current === 4 && (!values.short_biography.trim() || !values.biography.trim())) return "Add both a short biography and a full biography.";
    if (current === 7 && !values.consent_to_publish) return "Consent to publish the approved biography is required.";
    return null;
  }

  function payload() {
    return {
      ...values,
      full_name: displayName(values),
      date_of_birth: values.date_of_birth || null,
      reference_number: draft?.reference ?? "",
      access_token: draft?.token ?? "",
    };
  }

  async function saveDraft(): Promise<{ reference: string; token: string; record: WhoApplicationRecord }> {
    const response = await fetch("/api/v1/site-context/whoswho/applications/draft/", {
      ...publicFetchInit(),
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload()),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(fieldError(body));
    if (!body?.reference_number || !body?.access_token) throw new Error("The application number could not be assigned.");
    const reference = String(body.reference_number);
    const token = String(body.access_token);
    // Keep the application number and token as soon as the server assigns
    // them: if an upload below fails, the retry updates this draft instead of
    // creating a new one.
    let saved = { reference, token, record: body as WhoApplicationRecord };
    setDraft(saved);
    for (const item of files) {
      const form = new FormData();
      form.set("reference_number", reference);
      form.set("applicant_email", values.applicant_email);
      form.set("access_token", token);
      form.set("document_type", item.document_type);
      form.set("file", item.file);
      const uploaded = await fetch("/api/v1/site-context/whoswho/applications/documents/", {
        ...publicFetchInit(),
        method: "POST",
        body: form,
      });
      const uploadBody = await uploaded.json().catch(() => null);
      if (!uploaded.ok) throw new Error(`${item.file.name}: ${fieldError(uploadBody)}`);
      // Drop each file from the queue once stored, so a retry sends only the rest.
      const document = uploadBody && typeof uploadBody === "object"
        ? uploadBody as NonNullable<WhoApplicationRecord["documents"]>[number]
        : { original_filename: item.file.name, document_type: item.document_type, document_type_label: documentLabel(item.document_type) };
      saved = { ...saved, record: { ...saved.record, documents: [...(saved.record.documents ?? []), document] } };
      setDraft(saved);
      setFiles((current) => current.filter((row) => row !== item));
    }
    return saved;
  }

  async function go(next: number) {
    if (next === step || next < 0 || next >= STEPS.length) return;
    if (next > step) {
      for (let index = step; index < next; index += 1) {
        const problem = validate(index);
        if (problem) {
          setError(problem);
          setStep(index);
          return;
        }
      }
    }
    if (next === 7) {
      setBusy(true);
      setError(null);
      try {
        const saved = await saveDraft();
        setDraft(saved);
        setStep(7);
        setVisited((current) => Math.max(current, 7));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The application could not be saved.");
      } finally {
        setBusy(false);
      }
      return;
    }
    setError(null);
    setStep(next);
    setVisited((current) => Math.max(current, next));
  }

  async function submit() {
    const problem = validate(7) ?? validate(0) ?? validate(1) ?? validate(4);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = draft && !files.length ? draft : await saveDraft();
      const response = await fetch("/api/v1/site-context/whoswho/applications/submit/", {
        ...publicFetchInit(),
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ ...payload(), reference_number: saved.reference, access_token: saved.token, consent_to_publish: true }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(fieldError(body));
      setSubmitted({
        ...saved.record,
        ...values,
        full_name: displayName(values),
        reference_number: saved.reference,
        status: String(body.status ?? "IN_REVIEW"),
        status_label: String(body.status_label ?? "In review"),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The application could not be submitted.");
    } finally {
      setBusy(false);
    }
  }

  function addFile(file: File | undefined) {
    if (!file) return;
    const attached = (draft?.record.documents?.length ?? 0) + files.length;
    if (attached >= MAX_DOCUMENTS) {
      setError("This application already has the maximum number of documents.");
      return;
    }
    const suffix = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!ALLOWED_UPLOADS.includes(suffix)) {
      setError("Upload a PDF, DOCX, JPEG, or PNG file.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("Each document must be 3 MB or smaller.");
      return;
    }
    setError(null);
    setFiles((current) => [...current, { document_type: documentType, file }]);
  }

  if (submitted) {
    return (
      <Box data-page-bleed="true">
        <PageBanner overline="Who's Who" title="Application received">
          <Typography>Keep the application number to track review, approval, and publication.</Typography>
        </PageBanner>
        <Box sx={{ maxWidth: 860, mx: "auto", px: 2, py: 4 }}>
          <Alert severity="success" sx={{ mb: 2 }}>
            Application number <strong>{submitted.reference_number}</strong>
          </Alert>
          <WhoApplicationSheet record={submitted} />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 3 }} className="whoswho-print-hide">
            <Button variant="contained" onClick={() => printWhoApplication()}>Print application</Button>
            <Button component={Link} href="/whoswho/track" variant="outlined">Track status</Button>
          </Stack>
        </Box>
      </Box>
    );
  }

  const reviewRecord: WhoApplicationRecord = {
    ...(draft?.record ?? {}),
    ...values,
    full_name: displayName(values),
    reference_number: draft?.reference ?? "",
    status: "DRAFT",
    status_label: "Ready for review",
    category_label: CATEGORIES.find(([value]) => value === values.category)?.[1],
    documents: draft?.record.documents ?? files.map((item) => ({ original_filename: item.file.name, document_type: item.document_type, document_type_label: documentLabel(item.document_type) })),
  };
  const attachedCount = (draft?.record.documents?.length ?? 0) + files.length;

  return (
    <Box data-page-bleed="true">
      <PageBanner overline="Who's Who" title="Submit a biography">
        <Typography>
          Complete each step. Supporting documents are attached before review, and the application number is assigned when you open the review.
        </Typography>
      </PageBanner>

      <Box sx={{ maxWidth: 1180, mx: "auto", px: { xs: 2, md: 4 }, pt: { xs: 3, md: 4 }, pb: { xs: 10, md: 6 }, display: "grid", gap: 3, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "280px minmax(0, 1fr)" }, alignItems: "start" }}>
        <StepRail step={step} visited={visited} busy={busy} onJump={(index) => void go(index)} />

        <Box sx={PANEL_SX}>
          <Typography variant="overline" color="primary" sx={{ fontWeight: 800, letterSpacing: "0.1em" }}>Step {step + 1}</Typography>
          <Typography component="h2" ref={stepHeading} tabIndex={-1} variant="h5" sx={{ fontWeight: 800, mt: 0.25, scrollMarginTop: 112 }}>{STEPS[step]?.label}</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.75, mb: 2.5 }}>
            {STEPS[step]?.hint}.{step === 0 || step === 1 || step === 4 || step === 7 ? " Complete the required fields before you continue." : " You can add as much detail as you have."}
          </Typography>
          {error ? <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert> : null}

          <Stack spacing={3} component="form" onSubmit={(event) => { event.preventDefault(); if (step === STEPS.length - 1) void submit(); else void go(step + 1); }}>
            {step === 0 ? (
              <>
                <FieldGroup title="Name">
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                    <TextField label="First name" value={values.first_name} onChange={(event) => set("first_name", event.target.value)} fullWidth />
                    <TextField label="Middle name" value={values.middle_name} onChange={(event) => set("middle_name", event.target.value)} fullWidth />
                    <TextField label="Last name" value={values.last_name} onChange={(event) => set("last_name", event.target.value)} fullWidth />
                  </Stack>
                  <TextField label="Full display name" value={values.full_name} onChange={(event) => set("full_name", event.target.value)} helperText="Leave blank to use the names above." />
                </FieldGroup>
                <FieldGroup title="Directory profile">
                  <TextField label="Professional title" value={values.professional_title} onChange={(event) => set("professional_title", event.target.value)} />
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                    <TextField select label="Gender" value={values.gender} onChange={(event) => set("gender", event.target.value)} fullWidth>
                      {GENDERS.map((label) => <MenuItem key={label} value={label}>{label}</MenuItem>)}
                    </TextField>
                    <TextField label="Nationality" value={values.nationality} onChange={(event) => set("nationality", event.target.value)} fullWidth />
                  </Stack>
                  <TextField label="Date of birth" type="date" value={values.date_of_birth} onChange={(event) => set("date_of_birth", event.target.value)} InputLabelProps={{ shrink: true }} sx={{ maxWidth: { sm: 280 } }} />
                  <TextField select label="Category" value={values.category} onChange={(event) => set("category", event.target.value)}>
                    {CATEGORIES.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                  </TextField>
                  <TextField label="Headline" value={values.headline} onChange={(event) => set("headline", event.target.value)} helperText="A short line that can appear with the published biography." />
                </FieldGroup>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <FieldGroup title="Contact">
                  <TextField label="Email" type="email" value={values.applicant_email} onChange={(event) => set("applicant_email", event.target.value)} required helperText="Used to track this application." />
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                    <TextField label="Telephone" type="tel" value={values.applicant_phone} onChange={(event) => set("applicant_phone", event.target.value)} fullWidth />
                    <TextField label="Alternative telephone" type="tel" value={values.alternate_phone} onChange={(event) => set("alternate_phone", event.target.value)} fullWidth />
                  </Stack>
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                    <TextField label="Country" value={values.country} onChange={(event) => set("country", event.target.value)} fullWidth />
                    <TextField label="City" value={values.city} onChange={(event) => set("city", event.target.value)} fullWidth />
                  </Stack>
                </FieldGroup>
                <FieldGroup title="Affiliation">
                  <TextField label="Current organization" value={values.organization} onChange={(event) => set("organization", event.target.value)} />
                  <TextField label="University affiliation" value={values.affiliation} onChange={(event) => set("affiliation", event.target.value)} />
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                    <TextField label="College" value={values.college} onChange={(event) => set("college", event.target.value)} fullWidth />
                    <TextField label="Faculty or school" value={values.faculty} onChange={(event) => set("faculty", event.target.value)} fullWidth />
                    <TextField label="Department" value={values.department} onChange={(event) => set("department", event.target.value)} fullWidth />
                  </Stack>
                  <TextField label="Former university position" value={values.former_position} onChange={(event) => set("former_position", event.target.value)} />
                  <TextField label="Current institutional position" value={values.current_position} onChange={(event) => set("current_position", event.target.value)} />
                </FieldGroup>
                <TextField label="Website" value={values.website} onChange={(event) => set("website", event.target.value)} autoComplete="off" sx={{ display: "none" }} inputProps={{ tabIndex: -1 }} />
              </>
            ) : null}

            {step === 2 ? (
              <>
                {values.education.map((row, index) => (
                  <EntryCard
                    key={`education-${index}`}
                    title={`Education ${index + 1}`}
                    onRemove={values.education.length > 1 ? () => removeRow("education", index) : undefined}
                  >
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="Qualification" value={row.qualification} onChange={(event) => patchRow("education", index, { qualification: event.target.value })} fullWidth />
                      <TextField label="Field of study" value={row.field_of_study} onChange={(event) => patchRow("education", index, { field_of_study: event.target.value })} fullWidth />
                    </Stack>
                    <TextField label="Institution" value={row.institution} onChange={(event) => patchRow("education", index, { institution: event.target.value })} />
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="Country" value={row.country} onChange={(event) => patchRow("education", index, { country: event.target.value })} fullWidth />
                      <TextField label="Start year" value={row.start_year} onChange={(event) => patchRow("education", index, { start_year: event.target.value })} fullWidth />
                      <TextField label="Completion year" value={row.end_year} onChange={(event) => patchRow("education", index, { end_year: event.target.value })} fullWidth />
                    </Stack>
                    <TextField label="Additional description" value={row.description} onChange={(event) => patchRow("education", index, { description: event.target.value })} multiline rows={2} slotProps={{ input: FIXED_TEXTAREA }} />
                  </EntryCard>
                ))}
                <Button type="button" variant="outlined" disabled={values.education.length >= MAX_ROWS} onClick={() => addRow("education", { ...EMPTY_EDUCATION })} sx={{ alignSelf: "flex-start" }}>
                  Add education
                </Button>
              </>
            ) : null}

            {step === 3 ? (
              <>
                {values.career.map((row, index) => (
                  <EntryCard
                    key={`career-${index}`}
                    title={`Career ${index + 1}`}
                    onRemove={values.career.length > 1 ? () => removeRow("career", index) : undefined}
                  >
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="Position" value={row.position} onChange={(event) => patchRow("career", index, { position: event.target.value })} fullWidth />
                      <TextField label="Organization" value={row.organization} onChange={(event) => patchRow("career", index, { organization: event.target.value })} fullWidth />
                    </Stack>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="Department" value={row.department} onChange={(event) => patchRow("career", index, { department: event.target.value })} fullWidth />
                      <TextField label="Location" value={row.location} onChange={(event) => patchRow("career", index, { location: event.target.value })} fullWidth />
                    </Stack>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="Start date" value={row.start_date} onChange={(event) => patchRow("career", index, { start_date: event.target.value })} fullWidth helperText="For example, 2018 or March 2018." />
                      <TextField label="End date" value={row.end_date} onChange={(event) => patchRow("career", index, { end_date: event.target.value })} fullWidth helperText="Leave blank if this position is current." />
                    </Stack>
                    <TextField label="Responsibilities" value={row.responsibilities} onChange={(event) => patchRow("career", index, { responsibilities: event.target.value })} multiline rows={3} slotProps={{ input: FIXED_TEXTAREA }} />
                  </EntryCard>
                ))}
                <Button type="button" variant="outlined" disabled={values.career.length >= MAX_ROWS} onClick={() => addRow("career", { ...EMPTY_CAREER })} sx={{ alignSelf: "flex-start" }}>
                  Add career entry
                </Button>
              </>
            ) : null}

            {step === 4 ? (
              <FieldGroup title="Public biography">
                <TextField label="Short biography" value={values.short_biography} onChange={(event) => set("short_biography", event.target.value)} multiline rows={3} required helperText="A concise summary for directory cards." slotProps={{ input: FIXED_TEXTAREA }} />
                <TextField label="Biography" value={values.biography} onChange={(event) => set("biography", event.target.value)} multiline rows={8} required helperText="The full biography considered for publication." slotProps={{ input: FIXED_TEXTAREA }} />
                <TextField label="Research interests" value={values.research_interests} onChange={(event) => set("research_interests", event.target.value)} multiline rows={3} slotProps={{ input: FIXED_TEXTAREA }} />
                <TextField label="Personal statement" value={values.personal_statement} onChange={(event) => set("personal_statement", event.target.value)} multiline rows={4} slotProps={{ input: FIXED_TEXTAREA }} />
              </FieldGroup>
            ) : null}

            {step === 5 ? (
              <>
                <FieldGroup title="Record of contribution">
                  <TextField label="Achievements" value={values.achievements} onChange={(event) => set("achievements", event.target.value)} multiline rows={4} slotProps={{ input: FIXED_TEXTAREA }} />
                  <TextField label="Contributions to the university or community" value={values.contributions} onChange={(event) => set("contributions", event.target.value)} multiline rows={4} slotProps={{ input: FIXED_TEXTAREA }} />
                  <TextField label="Professional memberships" value={values.memberships} onChange={(event) => set("memberships", event.target.value)} multiline rows={3} slotProps={{ input: FIXED_TEXTAREA }} />
                </FieldGroup>
                {values.publications.map((row, index) => (
                  <EntryCard
                    key={`publication-${index}`}
                    title={`Publication ${index + 1}`}
                    onRemove={values.publications.length > 1 ? () => removeRow("publications", index) : undefined}
                  >
                    <TextField label="Title" value={row.title} onChange={(event) => patchRow("publications", index, { title: event.target.value })} />
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="Publication type" value={row.publication_type} onChange={(event) => patchRow("publications", index, { publication_type: event.target.value })} fullWidth />
                      <TextField label="Year" value={row.year} onChange={(event) => patchRow("publications", index, { year: event.target.value })} fullWidth />
                    </Stack>
                    <TextField label="Authors" value={row.authors} onChange={(event) => patchRow("publications", index, { authors: event.target.value })} />
                    <TextField label="Publisher or journal" value={row.publisher} onChange={(event) => patchRow("publications", index, { publisher: event.target.value })} />
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="DOI" value={row.doi} onChange={(event) => patchRow("publications", index, { doi: event.target.value })} fullWidth />
                      <TextField label="URL" value={row.url} onChange={(event) => patchRow("publications", index, { url: event.target.value })} fullWidth />
                    </Stack>
                    <TextField label="Description" value={row.description} onChange={(event) => patchRow("publications", index, { description: event.target.value })} multiline rows={2} slotProps={{ input: FIXED_TEXTAREA }} />
                  </EntryCard>
                ))}
                <Button type="button" variant="outlined" disabled={values.publications.length >= MAX_ROWS} onClick={() => addRow("publications", { ...EMPTY_PUBLICATION })} sx={{ alignSelf: "flex-start" }}>
                  Add publication
                </Button>
                {values.awards.map((row, index) => (
                  <EntryCard
                    key={`award-${index}`}
                    title={`Award ${index + 1}`}
                    onRemove={values.awards.length > 1 ? () => removeRow("awards", index) : undefined}
                  >
                    <TextField label="Award title" value={row.title} onChange={(event) => patchRow("awards", index, { title: event.target.value })} />
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                      <TextField label="Awarding organization" value={row.organization} onChange={(event) => patchRow("awards", index, { organization: event.target.value })} fullWidth />
                      <TextField label="Year" value={row.year} onChange={(event) => patchRow("awards", index, { year: event.target.value })} fullWidth />
                    </Stack>
                    <TextField label="Description" value={row.description} onChange={(event) => patchRow("awards", index, { description: event.target.value })} multiline rows={2} slotProps={{ input: FIXED_TEXTAREA }} />
                  </EntryCard>
                ))}
                <Button type="button" variant="outlined" disabled={values.awards.length >= MAX_ROWS} onClick={() => addRow("awards", { ...EMPTY_AWARD })} sx={{ alignSelf: "flex-start" }}>
                  Add award
                </Button>
              </>
            ) : null}

            {step === 6 ? (
              <>
                <Alert severity="info">Attach supporting documents before review. PDF, DOCX, JPEG, and PNG files up to 3 MB are accepted. You may attach up to {MAX_DOCUMENTS} files.</Alert>
                <Box sx={{ py: 1, bgcolor: "transparent" }}>
                  <Stack spacing={2}>
                    <TextField select label="Document type" value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
                      {DOCUMENT_TYPES.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                    </TextField>
                    <Button variant="contained" component="label" disabled={attachedCount >= MAX_DOCUMENTS} sx={{ alignSelf: "flex-start" }}>
                      Choose file
                      <input hidden type="file" accept=".pdf,.docx,.jpg,.jpeg,.png" onChange={(event) => {
                        addFile(event.target.files?.[0]);
                        event.target.value = "";
                      }} />
                    </Button>
                    <Typography variant="body2" color="text.secondary">{attachedCount} of {MAX_DOCUMENTS} documents attached.</Typography>
                  </Stack>
                </Box>
                {files.map((item, index) => (
                  <Stack key={`${item.file.name}-${index}`} direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ py: 1, bgcolor: "transparent" }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography fontWeight={700} sx={{ overflowWrap: "anywhere" }}>{item.file.name}</Typography>
                      <Typography variant="body2" color="text.secondary">{documentLabel(item.document_type)} · {formatSize(item.file.size)}</Typography>
                    </Box>
                    <Button type="button" size="small" onClick={() => setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</Button>
                  </Stack>
                ))}
                {(draft?.record.documents ?? []).map((item) => (
                  <Box key={item.original_filename} sx={{ py: 1, bgcolor: "transparent" }}>
                    <Typography fontWeight={700}>{item.original_filename}</Typography>
                    <Typography variant="body2" color="text.secondary">{item.document_type_label || documentLabel(item.document_type || "")} · Saved with this application</Typography>
                  </Box>
                ))}
              </>
            ) : null}

            {step === 7 ? (
              <Stack spacing={2}>
                <WhoApplicationSheet record={reviewRecord} />
                <FormControlLabel
                  className="whoswho-print-hide"
                  control={<Checkbox checked={values.consent_to_publish} onChange={(event) => set("consent_to_publish", event.target.checked)} />}
                  label="I consent to publication of my approved biography and selected public details."
                />
                <Button type="button" className="whoswho-print-hide" variant="outlined" onClick={() => printWhoApplication()} sx={{ alignSelf: "flex-start" }}>Print review</Button>
              </Stack>
            ) : null}

            <Stack
              direction={{ xs: "column-reverse", sm: "row" }}
              spacing={1}
              className="whoswho-print-hide"
              sx={{ pt: 2, borderTop: "1px solid", borderColor: "divider" }}
            >
              <Button type="button" onClick={() => void go(step - 1)} disabled={busy || step === 0}>Back</Button>
              <Box sx={{ flex: 1, display: { xs: "none", sm: "block" } }} />
              {step < STEPS.length - 1
                ? <Button type="submit" variant="contained" disabled={busy}>{busy ? "Saving…" : "Continue"}</Button>
                : <Button type="submit" variant="contained" disabled={busy}>{busy ? "Submitting…" : "Submit application"}</Button>}
            </Stack>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}
