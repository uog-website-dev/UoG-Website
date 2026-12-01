"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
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
import { VACANCY_EMPLOYMENT_CATEGORIES, VACANCY_EMPLOYMENT_TYPES } from "@uog/types";
import type {
  VacancyEmploymentCategory,
  VacancyEmploymentType,
  VacancyOrganizationOption,
  VacancyRecord,
  VacancyRevisionRecord,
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
  listSiteVacancyOrganizations,
  transitionSiteVacancy,
  updateSiteVacancy,
} from "@/app/sites/job-vacancy-actions";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import { staffErrorMessage, staffFieldErrors } from "@/sites/staff-error";

interface FormState {
  reference_number: string;
  title: string;
  organization: string;
  slug: string;
  summary: string;
  description: string;
  duties: string;
  requirements: string;
  positions_count: string;
  location: string;
  employment_category: VacancyEmploymentCategory;
  employment_type: VacancyEmploymentType;
  opens_at: string;
  closes_at: string;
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

function formFromVacancy(v: VacancyRecord): FormState {
  return {
    reference_number: v.reference_number,
    title: v.title,
    organization: String(v.organization),
    slug: v.slug,
    summary: v.summary,
    description: v.description,
    duties: v.duties,
    requirements: v.requirements,
    positions_count: String(v.positions_count),
    location: v.location,
    employment_category: v.employment_category,
    employment_type: v.employment_type,
    opens_at: toDatetimeLocal(v.opens_at),
    closes_at: toDatetimeLocal(v.closes_at),
  };
}

const EMPTY_FORM: FormState = {
  reference_number: "",
  title: "",
  organization: "",
  slug: "",
  summary: "",
  description: "",
  duties: "",
  requirements: "",
  positions_count: "1",
  location: "",
  employment_category: "ACADEMIC",
  employment_type: "FULL_TIME",
  opens_at: "",
  closes_at: "",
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
  const [vacancy, setVacancy] = useState<VacancyRecord | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [history, setHistory] = useState<VacancyRevisionRecord[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const orgsResult = await listSiteVacancyOrganizations(site.id);
    if (orgsResult.ok) {
      setOrganizations(orgsResult.data);
      if (mode === "create" && orgsResult.data.length === 1) {
        setForm((prev) => (prev.organization ? prev : { ...prev, organization: String(orgsResult.data[0].id) }));
      }
    } else {
      setError(orgsResult.error);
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

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const parsedOrg = form.organization ? Number(form.organization) : undefined;
    const parsedPositions = Number(form.positions_count);
    const payload = {
      reference_number: form.reference_number,
      title: form.title,
      organization: Number.isFinite(parsedOrg) ? parsedOrg : undefined,
      ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
      summary: form.summary,
      description: form.description,
      duties: form.duties,
      requirements: form.requirements,
      positions_count: Number.isFinite(parsedPositions) ? parsedPositions : -1,
      location: form.location,
      employment_category: form.employment_category,
      employment_type: form.employment_type,
      opens_at: toIsoOrNull(form.opens_at),
      closes_at: toIsoOrNull(form.closes_at),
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

  async function onTransition(action: "publish" | "unpublish" | "archive" | "restore") {
    if (!vacancyId || !etag) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const result = await transitionSiteVacancy(site.id, vacancyId, action, etag);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setVacancy(result.data.data);
    setEtag(result.data.etag);
    setForm(formFromVacancy(result.data.data));
    setNotice(`Vacancy ${action} action completed.`);
    const hist = await getSiteVacancyHistory(site.id, vacancyId);
    if (hist.ok) setHistory(hist.data);
  }

  const fieldErrors = staffFieldErrors(error);
  const errorMessage = staffErrorMessage(error);

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title={mode === "create" ? "Add Vacancy" : `Edit Vacancy${vacancy ? ` — ${vacancy.reference_number}` : ""}`}
        description={`Maintain structured vacancy notices owned by ${site.name}. Rich text is sanitized server-side.`}
      />

      {errorMessage ? (
        <Stack spacing={1.5}>
          <Alert severity="error">{errorMessage}</Alert>
          <FormErrorSummary title="Could not save vacancy" errors={fieldErrors} />
        </Stack>
      ) : null}
      {notice ? <Alert severity="success">{notice}</Alert> : null}

      {vacancy ? (
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Chip label={`Status: ${vacancy.status}`} color={vacancy.status === "PUBLISHED" ? "success" : "default"} />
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
          {vacancy.status === "DRAFT" ? (
            <Button variant="contained" color="success" size="small" disabled={saving} onClick={() => void onTransition("publish")}>
              Publish
            </Button>
          ) : null}
          {vacancy.status === "PUBLISHED" ? (
            <Button variant="outlined" size="small" disabled={saving} onClick={() => void onTransition("unpublish")}>
              Unpublish
            </Button>
          ) : null}
          {vacancy.status !== "ARCHIVED" ? (
            <Button variant="outlined" color="warning" size="small" disabled={saving} onClick={() => void onTransition("archive")}>
              Archive
            </Button>
          ) : (
            <Button variant="outlined" size="small" disabled={saving} onClick={() => void onTransition("restore")}>
              Restore to draft
            </Button>
          )}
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
                helperText={fieldErrors.reference_number ?? "Unique within this Site (e.g. UOG-CS-2026-01)."}
                fullWidth
              />
              <TextField
                select
                label="Hiring organization"
                required
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
                error={Boolean(fieldErrors.organization)}
                helperText={fieldErrors.organization ?? "Scoped to this Site's authorized Organization hierarchy."}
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

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                label="URL slug"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                error={Boolean(fieldErrors.slug)}
                helperText={fieldErrors.slug ?? "Optional on create; lowercase letters, digits, and hyphens."}
                fullWidth
              />
              <TextField
                label="Location"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                error={Boolean(fieldErrors.location)}
                helperText={fieldErrors.location}
                fullWidth
              />
              <TextField
                label="Positions count"
                type="number"
                inputProps={{ min: 0 }}
                value={form.positions_count}
                onChange={(e) => setForm({ ...form, positions_count: e.target.value })}
                error={Boolean(fieldErrors.positions_count)}
                helperText={fieldErrors.positions_count ?? "Nonnegative integer."}
                sx={{ minWidth: 170 }}
              />
            </Stack>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                select
                label="Employment category"
                value={form.employment_category}
                onChange={(e) =>
                  setForm({ ...form, employment_category: e.target.value as VacancyEmploymentCategory })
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
            </Stack>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                label="Opens at"
                type="datetime-local"
                InputLabelProps={{ shrink: true }}
                value={form.opens_at}
                onChange={(e) => setForm({ ...form, opens_at: e.target.value })}
                error={Boolean(fieldErrors.opens_at)}
                helperText={fieldErrors.opens_at}
                fullWidth
              />
              <TextField
                label="Closes at"
                type="datetime-local"
                InputLabelProps={{ shrink: true }}
                value={form.closes_at}
                onChange={(e) => setForm({ ...form, closes_at: e.target.value })}
                error={Boolean(fieldErrors.closes_at)}
                helperText={fieldErrors.closes_at}
                fullWidth
              />
            </Stack>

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
              helperText={fieldErrors.description ?? "Sanitized server-side for safe preview and public rendering."}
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
