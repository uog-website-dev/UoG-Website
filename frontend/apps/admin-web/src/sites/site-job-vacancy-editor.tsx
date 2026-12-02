"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormGroup from "@mui/material/FormGroup";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  VACANCY_APPLICATION_MODES,
  VACANCY_EMPLOYMENT_CATEGORIES,
  VACANCY_EMPLOYMENT_TYPES,
  VACANCY_EXPERIENCE_LEVELS,
  VACANCY_SALARY_DISCLOSURES,
  VACANCY_SALARY_PERIODS,
  VACANCY_WORKPLACE_MODES,
} from "@uog/types";
import type {
  VacancyApplicationMode,
  VacancyCategoryRecord,
  VacancyEmploymentCategory,
  VacancyEmploymentType,
  VacancyExperienceLevel,
  VacancyOrganizationOption,
  VacancyRecord,
  VacancyRevisionRecord,
  VacancySalaryDisclosure,
  VacancySalaryPeriod,
  VacancyWorkplaceMode,
} from "@uog/types";
import { FormErrorSummary } from "@uog/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  createSiteVacancy,
  duplicateSiteVacancy,
  getSiteVacancy,
  getSiteVacancyHistory,
  listSiteVacancyCategories,
  listSiteVacancyOrganizations,
  transitionSiteVacancy,
  updateSiteVacancy,
} from "@/app/sites/job-vacancy-actions";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { SiteJobVacancyDocumentsPanel } from "@/sites/site-job-vacancy-documents";
import { SiteJobVacancyNoticesPanel } from "@/sites/site-job-vacancy-notices";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";

interface FormState {
  reference_number: string;
  title: string;
  organization: string;
  categories: string[];
  slug: string;
  summary: string;
  description: string;
  duties: string;
  requirements: string;
  is_featured: boolean;
  positions_count: string;
  location: string;
  workplace_mode: VacancyWorkplaceMode;
  employment_category: VacancyEmploymentCategory;
  employment_type: VacancyEmploymentType;
  experience_level: VacancyExperienceLevel;
  experience_years_min: string;
  experience_years_max: string;
  salary_disclosure: VacancySalaryDisclosure;
  salary_min: string;
  salary_max: string;
  salary_currency: string;
  salary_period: VacancySalaryPeriod;
  salary_note: string;
  application_mode: VacancyApplicationMode;
  application_instructions: string;
  application_contact: string;
  external_apply_url: string;
  external_apply_label: string;
  application_timezone: string;
  opens_at: string;
  closes_at: string;
  scheduled_publish_at: string;
  amendment_reason: string;
}

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toIsoOrNull(local: string): string | null {
  const trimmed = local.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? trimmed : d.toISOString();
}

function optionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : -1;
}

function previewDomainForUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.hostname || null;
  } catch {
    return null;
  }
}

function formFromVacancy(v: VacancyRecord): FormState {
  return {
    reference_number: v.reference_number,
    title: v.title,
    organization: String(v.organization),
    categories: v.categories ?? [],
    slug: v.slug,
    summary: v.summary,
    description: v.description,
    duties: v.duties,
    requirements: v.requirements,
    is_featured: Boolean(v.is_featured),
    positions_count: String(v.positions_count),
    location: v.location,
    workplace_mode: v.workplace_mode ?? "ON_SITE",
    employment_category: v.employment_category,
    employment_type: v.employment_type,
    experience_level: v.experience_level ?? "",
    experience_years_min:
      v.experience_years_min !== null && v.experience_years_min !== undefined
        ? String(v.experience_years_min)
        : "",
    experience_years_max:
      v.experience_years_max !== null && v.experience_years_max !== undefined
        ? String(v.experience_years_max)
        : "",
    salary_disclosure: v.salary_disclosure ?? "NOT_DISCLOSED",
    salary_min: v.salary_min ?? "",
    salary_max: v.salary_max ?? "",
    salary_currency: v.salary_currency || "ETB",
    salary_period: v.salary_period || "MONTHLY",
    salary_note: v.salary_note ?? "",
    application_mode: v.application_mode ?? "INSTRUCTIONS_ONLY",
    application_instructions: v.application_instructions ?? "",
    application_contact: v.application_contact ?? "",
    external_apply_url: v.external_apply_url ?? "",
    external_apply_label: v.external_apply_label ?? "",
    application_timezone: v.application_timezone ?? "",
    opens_at: toDatetimeLocal(v.opens_at),
    closes_at: toDatetimeLocal(v.closes_at),
    scheduled_publish_at: toDatetimeLocal(v.scheduled_publish_at ?? null),
    amendment_reason: "",
  };
}

const EMPTY_FORM: FormState = {
  reference_number: "",
  title: "",
  organization: "",
  categories: [],
  slug: "",
  summary: "",
  description: "",
  duties: "",
  requirements: "",
  is_featured: false,
  positions_count: "1",
  location: "",
  workplace_mode: "ON_SITE",
  employment_category: "ACADEMIC",
  employment_type: "FULL_TIME",
  experience_level: "",
  experience_years_min: "",
  experience_years_max: "",
  salary_disclosure: "NOT_DISCLOSED",
  salary_min: "",
  salary_max: "",
  salary_currency: "ETB",
  salary_period: "MONTHLY",
  salary_note: "",
  application_mode: "INSTRUCTIONS_ONLY",
  application_instructions: "",
  application_contact: "",
  external_apply_url: "",
  external_apply_label: "",
  application_timezone: "",
  opens_at: "",
  closes_at: "",
  scheduled_publish_at: "",
  amendment_reason: "",
};

export function SiteJobVacancyEditor({
  mode,
  vacancyId,
}: {
  mode: "create" | "edit";
  vacancyId?: string;
}) {
  const { site } = useSiteAdmin();
  const router = useRouter();
  const [organizations, setOrganizations] = useState<VacancyOrganizationOption[]>([]);
  const [siteCategories, setSiteCategories] = useState<VacancyCategoryRecord[]>([]);
  const [vacancy, setVacancy] = useState<VacancyRecord | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [history, setHistory] = useState<VacancyRevisionRecord[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingReasonAction, setPendingReasonAction] = useState<"close" | "cancel" | null>(null);
  const [actionReason, setActionReason] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [orgsResult, catsResult] = await Promise.all([
      listSiteVacancyOrganizations(site.id),
      listSiteVacancyCategories(site.id, { includeInactive: true }),
    ]);
    if (orgsResult.ok) {
      setOrganizations(orgsResult.data);
      if (mode === "create" && orgsResult.data.length === 1) {
        setForm((prev) =>
          prev.organization ? prev : { ...prev, organization: String(orgsResult.data[0].id) },
        );
      }
    } else {
      setError(orgsResult.error);
    }

    if (catsResult.ok) {
      setSiteCategories(catsResult.data);
    }

    if (mode === "edit" && vacancyId) {
      const [vacResult, histResult] = await Promise.all([
        getSiteVacancy(site.id, vacancyId),
        getSiteVacancyHistory(site.id, vacancyId),
      ]);
      if (vacResult.ok) {
        setVacancy(vacResult.data.data);
        setEtag(vacResult.data.etag);
        setForm(formFromVacancy(vacResult.data.data));
      } else {
        setError(vacResult.error);
      }
      if (histResult.ok) {
        setHistory(histResult.data);
      }
    }
    setLoading(false);
  }, [mode, site.id, vacancyId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function toggleCategory(catId: string) {
    setForm((prev) => ({
      ...prev,
      categories: prev.categories.includes(catId)
        ? prev.categories.filter((id) => id !== catId)
        : [...prev.categories, catId],
    }));
  }

  function onApplicationModeChange(nextMode: VacancyApplicationMode) {
    setForm((prev) => ({
      ...prev,
      application_mode: nextMode,
      ...(nextMode === "INSTRUCTIONS_ONLY"
        ? { external_apply_url: "", external_apply_label: "" }
        : {}),
    }));
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const parsedOrg = form.organization ? Number(form.organization) : undefined;
    const parsedPositions = Number(form.positions_count);
    const usesExternalLink =
      form.application_mode === "EXTERNAL_LINK_ONLY" || form.application_mode === "BOTH";
    const payload = {
      reference_number: form.reference_number,
      title: form.title,
      organization: Number.isFinite(parsedOrg) ? parsedOrg : undefined,
      categories: form.categories,
      ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
      summary: form.summary,
      description: form.description,
      duties: form.duties,
      requirements: form.requirements,
      is_featured: form.is_featured,
      positions_count: Number.isFinite(parsedPositions) ? parsedPositions : -1,
      location: form.location,
      workplace_mode: form.workplace_mode,
      employment_category: form.employment_category,
      employment_type: form.employment_type,
      experience_level: form.experience_level,
      experience_years_min: optionalInt(form.experience_years_min),
      experience_years_max: optionalInt(form.experience_years_max),
      salary_disclosure: form.salary_disclosure,
      salary_min: form.salary_min.trim() ? form.salary_min.trim() : null,
      salary_max: form.salary_max.trim() ? form.salary_max.trim() : null,
      salary_currency: form.salary_currency.trim() || "ETB",
      salary_period: form.salary_period,
      salary_note: form.salary_note,
      application_mode: form.application_mode,
      application_instructions: form.application_instructions,
      application_contact: form.application_contact,
      external_apply_url: usesExternalLink ? form.external_apply_url.trim() : "",
      external_apply_label: usesExternalLink ? form.external_apply_label.trim() : "",
      application_timezone: form.application_timezone.trim(),
      opens_at: toIsoOrNull(form.opens_at),
      closes_at: toIsoOrNull(form.closes_at),
      scheduled_publish_at: toIsoOrNull(form.scheduled_publish_at),
      ...(form.amendment_reason.trim() ? { amendment_reason: form.amendment_reason.trim() } : {}),
    };

    if (mode === "create") {
      const result = await createSiteVacancy(site.id, payload);
      setSaving(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(jobNoticesAdminHref(site.id, `/${result.data.data.id}/edit`));
      return;
    }

    if (!vacancyId || !etag) {
      setSaving(false);
      setError("Reload the vacancy before saving changes.");
      return;
    }

    const result = await updateSiteVacancy(site.id, vacancyId, etag, payload);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setVacancy(result.data.data);
    setEtag(result.data.etag);
    setForm(formFromVacancy(result.data.data));
    setNotice("Vacancy saved.");
    const hist = await getSiteVacancyHistory(site.id, vacancyId);
    if (hist.ok) setHistory(hist.data);
  }

  async function onDuplicate() {
    if (!vacancyId) return;
    setSaving(true);
    setError(null);
    const result = await duplicateSiteVacancy(site.id, vacancyId);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(jobNoticesAdminHref(site.id, `/${result.data.data.id}/edit`));
  }

  async function onTransition(
    action: "publish" | "unpublish" | "close" | "cancel" | "reopen" | "archive" | "restore",
    reason?: string,
  ) {
    if (!vacancyId || !etag) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const result = await transitionSiteVacancy(site.id, vacancyId, action, etag, reason);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setVacancy(result.data.data);
    setEtag(result.data.etag);
    setForm(formFromVacancy(result.data.data));
    setPendingReasonAction(null);
    setActionReason("");
    setNotice(`Vacancy ${action} action completed.`);
    const hist = await getSiteVacancyHistory(site.id, vacancyId);
    if (hist.ok) setHistory(hist.data);
  }

  const fieldErrors = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);
  const existingCategoryIds = new Set(vacancy?.categories ?? []);
  const selectableCategories = siteCategories.filter(
    (cat) => cat.is_active || existingCategoryIds.has(cat.id),
  );
  const usesExternalLink =
    form.application_mode === "EXTERNAL_LINK_ONLY" || form.application_mode === "BOTH";
  const detectedDomain = usesExternalLink ? previewDomainForUrl(form.external_apply_url) : null;

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title={
          mode === "create"
            ? "Add Vacancy"
            : `Edit Vacancy${vacancy ? ` — ${vacancy.reference_number}` : ""}`
        }
        description={`Publish structured vacancy notices, instructions, deadlines, and optional external apply links for ${site.name}. This platform never collects CVs or applicant records.`}
      />

      {errorMessage ? (
        <Stack spacing={1.5}>
          <Alert severity="error">{errorMessage}</Alert>
          <FormErrorSummary title="Could not save vacancy" errors={fieldErrors} />
        </Stack>
      ) : null}
      {notice ? <Alert severity="success">{notice}</Alert> : null}

      {vacancy ? (
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Chip
              label={`Editorial: ${vacancy.editorial_status ?? vacancy.status}`}
              color={
                (vacancy.editorial_status ?? vacancy.status) === "PUBLISHED"
                  ? "success"
                  : (vacancy.editorial_status ?? vacancy.status) === "ARCHIVED"
                    ? "warning"
                    : "default"
              }
            />
            {vacancy.application_status ?? vacancy.application_state ? (
              <Chip
                label={`Application: ${vacancy.application_status ?? vacancy.application_state}`}
                color={
                  (vacancy.application_status ?? vacancy.application_state) === "OPEN"
                    ? "success"
                    : (vacancy.application_status ?? vacancy.application_state) === "CANCELLED"
                      ? "error"
                      : (vacancy.application_status ?? vacancy.application_state) === "CLOSED"
                        ? "warning"
                        : "info"
                }
                variant="outlined"
              />
            ) : null}
            <Chip label={`Version: v${vacancy.version}`} variant="outlined" />
            <Chip label={`ID: ${vacancy.id}`} variant="outlined" size="small" />
            <Box sx={{ flexGrow: 1 }} />
            <Button
              component={Link}
              href={jobNoticesAdminHref(site.id, `/${vacancy.id}/preview`)}
              variant="outlined"
              size="small"
            >
              Preview
            </Button>
            <Button variant="outlined" size="small" disabled={saving} onClick={() => void onDuplicate()}>
              Duplicate as draft
            </Button>
            {(vacancy.editorial_status ?? vacancy.status) === "DRAFT" ? (
              <Button
                variant="contained"
                color="success"
                size="small"
                disabled={saving}
                onClick={() => void onTransition("publish")}
              >
                Publish
              </Button>
            ) : null}
            {(vacancy.editorial_status ?? vacancy.status) === "PUBLISHED" ? (
              <>
                <Button
                  variant="outlined"
                  size="small"
                  disabled={saving}
                  onClick={() => void onTransition("unpublish")}
                >
                  Unpublish
                </Button>
                {!vacancy.lifecycle_override ? (
                  <Button
                    variant="outlined"
                    color="info"
                    size="small"
                    disabled={saving}
                    onClick={() => {
                      setPendingReasonAction("close");
                      setActionReason("");
                    }}
                  >
                    Close applications
                  </Button>
                ) : (
                  <Button
                    variant="outlined"
                    color="success"
                    size="small"
                    disabled={saving}
                    onClick={() => void onTransition("reopen", "Reopened by Site Administrator")}
                  >
                    Reopen
                  </Button>
                )}
              </>
            ) : null}
            {(vacancy.editorial_status ?? vacancy.status) !== "ARCHIVED" &&
            vacancy.lifecycle_override !== "CANCELLED" ? (
              <Button
                variant="outlined"
                color="error"
                size="small"
                disabled={saving}
                onClick={() => {
                  setPendingReasonAction("cancel");
                  setActionReason("");
                }}
              >
                Cancel vacancy
              </Button>
            ) : null}
            {(vacancy.editorial_status ?? vacancy.status) !== "ARCHIVED" ? (
              <Button
                variant="outlined"
                color="warning"
                size="small"
                disabled={saving}
                onClick={() => void onTransition("archive")}
              >
                Archive
              </Button>
            ) : (
              <Button
                variant="outlined"
                size="small"
                disabled={saving}
                onClick={() => void onTransition("restore")}
              >
                Restore to draft
              </Button>
            )}
          </Stack>

          {pendingReasonAction ? (
            <Paper variant="outlined" sx={{ p: 2 }} data-testid="vacancy-lifecycle-reason-panel">
              <Stack spacing={1.5}>
                <Typography variant="subtitle2">
                  {pendingReasonAction === "close"
                    ? "Close applications early (audit reason required)"
                    : "Cancel vacancy (audit reason required)"}
                </Typography>
                <TextField
                  label="Audit reason"
                  required
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder={
                    pendingReasonAction === "close"
                      ? "e.g. Position filled prior to scheduled deadline"
                      : "e.g. Position cancelled due to departmental budget revision"
                  }
                  size="small"
                  fullWidth
                />
                <Stack direction="row" spacing={1}>
                  <Button
                    variant="contained"
                    color={pendingReasonAction === "cancel" ? "error" : "primary"}
                    size="small"
                    disabled={saving || !actionReason.trim()}
                    onClick={() => void onTransition(pendingReasonAction, actionReason)}
                  >
                    Confirm {pendingReasonAction}
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={saving}
                    onClick={() => {
                      setPendingReasonAction(null);
                      setActionReason("");
                    }}
                  >
                    Dismiss
                  </Button>
                </Stack>
              </Stack>
            </Paper>
          ) : null}
        </Stack>
      ) : null}

      <Paper variant="outlined" sx={{ p: 3 }}>
        {loading ? (
          <Typography color="text.secondary">Loading vacancy form…</Typography>
        ) : (
          <Stack component="form" spacing={2.5} onSubmit={onSubmit} noValidate>
            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                label="Reference number"
                required
                value={form.reference_number}
                onChange={(e) => setForm({ ...form, reference_number: e.target.value })}
                error={Boolean(fieldErrors.reference_number)}
                helperText={
                  fieldErrors.reference_number ?? "Unique within this Site (e.g. UOG-CS-2026-01)."
                }
                fullWidth
              />
              <TextField
                select
                label="Hiring organization"
                required
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
                error={Boolean(fieldErrors.organization)}
                helperText={
                  fieldErrors.organization ??
                  "Scoped to this Site's authorized Organization hierarchy."
                }
                fullWidth
              >
                {organizations.map((org) => (
                  <MenuItem key={org.id} value={String(org.id)}>
                    {org.name} ({org.code})
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            <TextField
              label="Vacancy title"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              error={Boolean(fieldErrors.title)}
              helperText={fieldErrors.title}
              fullWidth
            />

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
                <Typography variant="subtitle2">Site Vacancy Categories</Typography>
                <Button
                  component={Link}
                  href={jobNoticesAdminHref(site.id, "/categories")}
                  size="small"
                >
                  Manage categories
                </Button>
              </Stack>
              {selectableCategories.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No active categories configured yet. Add categories in the Categories tab.
                </Typography>
              ) : (
                <FormGroup row>
                  {selectableCategories.map((cat) => (
                    <FormControlLabel
                      key={cat.id}
                      control={
                        <Checkbox
                          checked={form.categories.includes(cat.id)}
                          onChange={() => toggleCategory(cat.id)}
                        />
                      }
                      label={cat.is_active ? cat.name : `${cat.name} (Inactive — preserved)`}
                    />
                  ))}
                </FormGroup>
              )}
              {fieldErrors.categories ? (
                <Typography variant="caption" color="error">
                  {fieldErrors.categories}
                </Typography>
              ) : null}
            </Box>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                label="URL slug"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                error={Boolean(fieldErrors.slug)}
                helperText={
                  fieldErrors.slug ?? "Optional on create; lowercase letters, digits, and hyphens."
                }
                fullWidth
              />
              <TextField
                label="Workplace / location"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                error={Boolean(fieldErrors.location)}
                helperText={fieldErrors.location}
                fullWidth
              />
              <TextField
                select
                label="Workplace mode"
                value={form.workplace_mode}
                onChange={(e) =>
                  setForm({ ...form, workplace_mode: e.target.value as VacancyWorkplaceMode })
                }
                error={Boolean(fieldErrors.workplace_mode)}
                helperText={fieldErrors.workplace_mode}
                sx={{ minWidth: 160 }}
              >
                {VACANCY_WORKPLACE_MODES.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Positions count"
                type="number"
                inputProps={{ min: 0 }}
                value={form.positions_count}
                onChange={(e) => setForm({ ...form, positions_count: e.target.value })}
                error={Boolean(fieldErrors.positions_count)}
                helperText={fieldErrors.positions_count ?? "Nonnegative integer."}
                sx={{ minWidth: 150 }}
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.is_featured}
                    onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                  />
                }
                label="Featured on Job widgets"
                sx={{ alignSelf: { xs: "flex-start", md: "center" } }}
              />
            </Stack>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                select
                label="Employment type"
                value={form.employment_type}
                onChange={(e) =>
                  setForm({ ...form, employment_type: e.target.value as VacancyEmploymentType })
                }
                error={Boolean(fieldErrors.employment_type)}
                helperText={fieldErrors.employment_type}
                fullWidth
              >
                {VACANCY_EMPLOYMENT_TYPES.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Classification group"
                value={form.employment_category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    employment_category: e.target.value as VacancyEmploymentCategory,
                  })
                }
                error={Boolean(fieldErrors.employment_category)}
                helperText={fieldErrors.employment_category}
                fullWidth
              >
                {VACANCY_EMPLOYMENT_CATEGORIES.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            <Divider />
            <Typography variant="subtitle2">Experience &amp; Optional Salary Disclosure</Typography>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                select
                label="Experience level"
                value={form.experience_level}
                onChange={(e) =>
                  setForm({ ...form, experience_level: e.target.value as VacancyExperienceLevel })
                }
                error={Boolean(fieldErrors.experience_level)}
                helperText={fieldErrors.experience_level}
                fullWidth
              >
                {VACANCY_EXPERIENCE_LEVELS.map((item) => (
                  <MenuItem key={item.value || "unspecified"} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Min experience (years)"
                type="number"
                inputProps={{ min: 0 }}
                value={form.experience_years_min}
                onChange={(e) => setForm({ ...form, experience_years_min: e.target.value })}
                error={Boolean(fieldErrors.experience_years_min)}
                helperText={fieldErrors.experience_years_min}
                fullWidth
              />
              <TextField
                label="Max experience (years)"
                type="number"
                inputProps={{ min: 0 }}
                value={form.experience_years_max}
                onChange={(e) => setForm({ ...form, experience_years_max: e.target.value })}
                error={Boolean(fieldErrors.experience_years_max)}
                helperText={fieldErrors.experience_years_max}
                fullWidth
              />
            </Stack>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                select
                label="Salary disclosure"
                value={form.salary_disclosure}
                onChange={(e) =>
                  setForm({ ...form, salary_disclosure: e.target.value as VacancySalaryDisclosure })
                }
                error={Boolean(fieldErrors.salary_disclosure)}
                helperText={fieldErrors.salary_disclosure}
                fullWidth
              >
                {VACANCY_SALARY_DISCLOSURES.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
              {form.salary_disclosure !== "NOT_DISCLOSED" ? (
                <>
                  <TextField
                    label={form.salary_disclosure === "FIXED" ? "Salary amount" : "Min salary"}
                    type="number"
                    inputProps={{ min: 0, step: "0.01" }}
                    value={form.salary_min}
                    onChange={(e) => setForm({ ...form, salary_min: e.target.value })}
                    error={Boolean(fieldErrors.salary_min)}
                    helperText={fieldErrors.salary_min}
                    fullWidth
                  />
                  {form.salary_disclosure === "RANGE" ? (
                    <TextField
                      label="Max salary"
                      type="number"
                      inputProps={{ min: 0, step: "0.01" }}
                      value={form.salary_max}
                      onChange={(e) => setForm({ ...form, salary_max: e.target.value })}
                      error={Boolean(fieldErrors.salary_max)}
                      helperText={fieldErrors.salary_max}
                      fullWidth
                    />
                  ) : null}
                  <TextField
                    label="Currency"
                    value={form.salary_currency}
                    onChange={(e) => setForm({ ...form, salary_currency: e.target.value })}
                    error={Boolean(fieldErrors.salary_currency)}
                    helperText={fieldErrors.salary_currency}
                    sx={{ minWidth: 110 }}
                  />
                  <TextField
                    select
                    label="Period"
                    value={form.salary_period}
                    onChange={(e) =>
                      setForm({ ...form, salary_period: e.target.value as VacancySalaryPeriod })
                    }
                    sx={{ minWidth: 140 }}
                  >
                    {VACANCY_SALARY_PERIODS.map((item) => (
                      <MenuItem key={item.value} value={item.value}>
                        {item.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </>
              ) : null}
            </Stack>

            {form.salary_disclosure !== "NOT_DISCLOSED" ? (
              <TextField
                label="Salary note (optional)"
                placeholder="e.g. As per University academic scale plus housing allowance"
                value={form.salary_note}
                onChange={(e) => setForm({ ...form, salary_note: e.target.value })}
                error={Boolean(fieldErrors.salary_note)}
                helperText={fieldErrors.salary_note}
                fullWidth
              />
            ) : null}

            <Divider />
            <Typography variant="subtitle2">
              Application Instructions, External Link &amp; Deadlines
            </Typography>
            <Alert severity="info">
              This platform publishes notices only and never collects applications, CVs, or applicant
              data. Configure office instructions, an external HTTPS apply link, or both.
            </Alert>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                select
                label="Application mode"
                value={form.application_mode}
                onChange={(e) =>
                  onApplicationModeChange(e.target.value as VacancyApplicationMode)
                }
                error={Boolean(fieldErrors.application_mode)}
                helperText={
                  fieldErrors.application_mode ??
                  "Vacancies without an external URL never show an Apply button."
                }
                fullWidth
              >
                {VACANCY_APPLICATION_MODES.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Timezone override (optional)"
                placeholder="Blank inherits Site timezone (e.g. Africa/Addis_Ababa)"
                value={form.application_timezone}
                onChange={(e) => setForm({ ...form, application_timezone: e.target.value })}
                error={Boolean(fieldErrors.application_timezone)}
                helperText={
                  fieldErrors.application_timezone ??
                  (vacancy?.effective_timezone
                    ? `Effective timezone: ${vacancy.effective_timezone}`
                    : "Leave blank to inherit the Site Job Notice Board timezone.")
                }
                fullWidth
              />
            </Stack>

            {usesExternalLink ? (
              <Stack spacing={2}>
                <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                  <TextField
                    label="External apply URL (HTTPS)"
                    required
                    placeholder="https://careers.uog.edu.et/apply/123"
                    value={form.external_apply_url}
                    onChange={(e) => setForm({ ...form, external_apply_url: e.target.value })}
                    error={Boolean(fieldErrors.external_apply_url)}
                    helperText={
                      fieldErrors.external_apply_url ??
                      "Must use https:// (unsafe protocols are rejected server-side)."
                    }
                    fullWidth
                  />
                  <TextField
                    label="External link label (optional)"
                    placeholder="Apply on External Website"
                    value={form.external_apply_label}
                    onChange={(e) => setForm({ ...form, external_apply_label: e.target.value })}
                    error={Boolean(fieldErrors.external_apply_label)}
                    helperText={
                      fieldErrors.external_apply_label ??
                      "Public CTA always discloses the destination domain."
                    }
                    fullWidth
                  />
                </Stack>
                {detectedDomain ? (
                  <Typography variant="caption" color="text.secondary">
                    Destination domain preview: <strong>{detectedDomain}</strong> (opens in a new tab
                    with safe <code>rel=&quot;noopener noreferrer nofollow&quot;</code>).
                  </Typography>
                ) : null}
              </Stack>
            ) : null}

            <TextField
              label="Contact / office instructions"
              placeholder="e.g. Human Resources Office, Administration Building Room 204, Mon–Fri 08:30–17:00, hr@uog.edu.et"
              value={form.application_contact}
              onChange={(e) => setForm({ ...form, application_contact: e.target.value })}
              error={Boolean(fieldErrors.application_contact)}
              helperText={fieldErrors.application_contact}
              fullWidth
            />

            <TextField
              label="Application instructions (rich text HTML)"
              multiline
              minRows={3}
              placeholder="<p>Submit your application letter and academic credentials in person or via the official external portal before the closing deadline.</p>"
              value={form.application_instructions}
              onChange={(e) => setForm({ ...form, application_instructions: e.target.value })}
              error={Boolean(fieldErrors.application_instructions)}
              helperText={
                fieldErrors.application_instructions ??
                "Sanitized server-side; retained on the public page after closing for reference."
              }
              fullWidth
            />

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                label="Opens at"
                type="datetime-local"
                InputLabelProps={{ shrink: true }}
                value={form.opens_at}
                onChange={(e) => setForm({ ...form, opens_at: e.target.value })}
                error={Boolean(fieldErrors.opens_at)}
                helperText={
                  fieldErrors.opens_at ??
                  "Optional opening instant; must be strictly before closing deadline."
                }
                fullWidth
              />
              <TextField
                label="Closes at (deadline)"
                type="datetime-local"
                InputLabelProps={{ shrink: true }}
                value={form.closes_at}
                onChange={(e) => setForm({ ...form, closes_at: e.target.value })}
                error={Boolean(fieldErrors.closes_at)}
                helperText={
                  fieldErrors.closes_at ??
                  "Required before publishing. Inclusive deadline displayed in Site timezone."
                }
                fullWidth
              />
            </Stack>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                label="Scheduled publish at (optional)"
                type="datetime-local"
                InputLabelProps={{ shrink: true }}
                value={form.scheduled_publish_at}
                onChange={(e) => setForm({ ...form, scheduled_publish_at: e.target.value })}
                error={Boolean(fieldErrors.scheduled_publish_at)}
                helperText={
                  fieldErrors.scheduled_publish_at ??
                  "Optional future visibility instant for a published notice."
                }
                fullWidth
              />
              {mode === "edit" && vacancy?.published_at ? (
                <TextField
                  label="Deadline amendment reason (optional)"
                  placeholder="e.g. Extended deadline by 7 days due to holiday"
                  value={form.amendment_reason}
                  onChange={(e) => setForm({ ...form, amendment_reason: e.target.value })}
                  helperText={
                    vacancy.original_closes_at_display
                      ? `Original published deadline: ${vacancy.original_closes_at_display} (${vacancy.deadline_amended_count ?? 0} amendments)`
                      : "Recorded in immutable audit history when closing deadline changes."
                  }
                  fullWidth
                />
              ) : null}
            </Stack>

            <Divider />

            <TextField
              label="Summary"
              multiline
              minRows={2}
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
              error={Boolean(fieldErrors.summary)}
              helperText={fieldErrors.summary}
              fullWidth
            />

            <TextField
              label="Description (rich text HTML)"
              multiline
              minRows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              error={Boolean(fieldErrors.description)}
              helperText={
                fieldErrors.description ??
                "Sanitized server-side for safe preview and public rendering."
              }
              fullWidth
            />

            <TextField
              label="Duties & responsibilities (rich text HTML)"
              multiline
              minRows={3}
              value={form.duties}
              onChange={(e) => setForm({ ...form, duties: e.target.value })}
              error={Boolean(fieldErrors.duties)}
              helperText={fieldErrors.duties}
              fullWidth
            />

            <TextField
              label="Requirements & qualifications (rich text HTML)"
              multiline
              minRows={3}
              value={form.requirements}
              onChange={(e) => setForm({ ...form, requirements: e.target.value })}
              error={Boolean(fieldErrors.requirements)}
              helperText={fieldErrors.requirements}
              fullWidth
            />

            <Stack direction="row" spacing={2}>
              <Button type="submit" variant="contained" disabled={saving}>
                {mode === "create" ? "Create draft vacancy" : "Save changes"}
              </Button>
              <Button
                component={Link}
                href={jobNoticesAdminHref(site.id)}
                variant="outlined"
                disabled={saving}
              >
                Back to list
              </Button>
            </Stack>
          </Stack>
        )}
      </Paper>

      {mode === "edit" && vacancyId ? (
        <SiteJobVacancyDocumentsPanel
          siteId={site.id}
          vacancyId={vacancyId}
          initialDocuments={vacancy?.documents ?? []}
          onChanged={() => {
            void getSiteVacancyHistory(site.id, vacancyId).then((res) => {
              if (res.ok) setHistory(res.data);
            });
          }}
        />
      ) : null}

      {mode === "edit" && vacancyId ? (
        <SiteJobVacancyNoticesPanel
          siteId={site.id}
          vacancyId={vacancyId}
          initialNotices={vacancy?.notices ?? []}
        />
      ) : null}

      {mode === "edit" && history.length > 0 ? (
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Immutable Change &amp; Publication History
          </Typography>
          <Divider sx={{ mb: 2 }} />
          <Table size="small" aria-label="Vacancy revision history">
            <TableHead>
              <TableRow>
                <TableCell>Version</TableCell>
                <TableCell>Event</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Reason</TableCell>
                <TableCell>Changed fields</TableCell>
                <TableCell>Actor</TableCell>
                <TableCell>Recorded at</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {history.map((rev) => (
                <TableRow key={rev.id}>
                  <TableCell>v{rev.version}</TableCell>
                  <TableCell>{rev.event_type}</TableCell>
                  <TableCell>{rev.status}</TableCell>
                  <TableCell>{rev.reason || "—"}</TableCell>
                  <TableCell>{rev.changed_fields.join(", ") || "—"}</TableCell>
                  <TableCell>{rev.actor_email ?? rev.actor ?? "System"}</TableCell>
                  <TableCell>{rev.created_at ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      ) : null}
    </Stack>
  );
}
