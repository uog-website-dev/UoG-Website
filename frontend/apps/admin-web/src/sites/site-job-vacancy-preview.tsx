"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { VacancyRecord } from "@uog/types";
import Link from "next/link";
import { useEffect, useState } from "react";

import { getSiteVacancyPreview } from "@/app/sites/job-vacancy-actions";
import { jobNoticesAdminHref } from "@/sites/site-admin";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { SiteJobNoticesNav } from "@/sites/site-job-notices-nav";
import {
  documentTypeLabel,
  formatDocumentBytes,
  formatMimeShort,
} from "@/sites/site-job-vacancy-documents";
import { noticeCategoryLabel } from "@/sites/site-job-vacancy-notices";
import { staffErrorMessage } from "@/sites/staff-error";

function formatSalary(vacancy: VacancyRecord): string | null {
  if (!vacancy.salary_disclosure || vacancy.salary_disclosure === "NOT_DISCLOSED") return null;
  if (vacancy.salary_disclosure === "RANGE" && (vacancy.salary_min || vacancy.salary_max)) {
    return `${vacancy.salary_currency} ${vacancy.salary_min ?? "—"} – ${vacancy.salary_max ?? "—"} (${vacancy.salary_period})`;
  }
  if (vacancy.salary_disclosure === "FIXED" && vacancy.salary_min) {
    return `${vacancy.salary_currency} ${vacancy.salary_min} (${vacancy.salary_period})`;
  }
  return vacancy.salary_note || vacancy.salary_disclosure;
}

function isSafeExternalUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function SiteJobVacancyPreview({ vacancyId }: { vacancyId: string }) {
  const { site } = useSiteAdmin();
  const [vacancy, setVacancy] = useState<VacancyRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getSiteVacancyPreview(site.id, vacancyId).then((result) => {
      if (!active) return;
      if (result.ok) {
        setVacancy(result.data);
      } else {
        setError(result.error);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [site.id, vacancyId]);

  const errorMessage = staffErrorMessage(error);
  const salaryLabel = vacancy ? formatSalary(vacancy) : null;
  const derivedAppStatus = vacancy?.application_status ?? vacancy?.application_state;
  const isClosedOrCancelled =
    derivedAppStatus === "CLOSED" || derivedAppStatus === "CANCELLED";
  const previewExternalUrl =
    vacancy &&
    !isClosedOrCancelled &&
    vacancy.application_mode !== "INSTRUCTIONS_ONLY" &&
    isSafeExternalUrl(vacancy.cta?.external_url ?? vacancy.external_apply_url)
      ? (vacancy.cta?.external_url ?? vacancy.external_apply_url ?? null)
      : null;
  const previewExternalDomain =
    vacancy?.cta?.destination_domain ?? vacancy?.external_apply_domain ?? null;

  return (
    <Stack spacing={3}>
      <SiteJobNoticesNav
        title="Vacancy Preview"
        description="Safe sanitized admin preview matching public vacancy rendering."
      />

      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

      <Paper variant="outlined" sx={{ p: 3 }}>
        {loading ? (
          <Typography color="text.secondary">Loading preview…</Typography>
        ) : vacancy ? (
          <Stack spacing={2.5}>
            <Alert severity={(vacancy.editorial_status ?? vacancy.status) === "PUBLISHED" ? "success" : "info"}>
              Previewing <strong>{vacancy.editorial_status ?? vacancy.status}</strong> vacancy (
              {vacancy.reference_number})
              {derivedAppStatus ? ` · Application status: ${derivedAppStatus}` : ""}. Rich text and
              external links are sanitized server-side.
            </Alert>
            <Box>
              <Typography variant="h4" fontWeight={700} gutterBottom>
                {vacancy.title}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip size="small" label={`Ref: ${vacancy.reference_number}`} />
                <Chip
                  size="small"
                  label={vacancy.organization_name ?? `Org #${vacancy.organization}`}
                  variant="outlined"
                />
                {(vacancy.category_items ?? []).map((cat) => (
                  <Chip key={cat.id} size="small" label={cat.name} color="primary" variant="outlined" />
                ))}
                <Chip size="small" label={vacancy.employment_type} variant="outlined" />
                {vacancy.workplace_mode ? (
                  <Chip size="small" label={vacancy.workplace_mode} variant="outlined" />
                ) : null}
                <Chip size="small" label={`Positions: ${vacancy.positions_count}`} variant="outlined" />
                {vacancy.location ? <Chip size="small" label={vacancy.location} variant="outlined" /> : null}
                {vacancy.experience_level ? (
                  <Chip size="small" label={`Experience: ${vacancy.experience_level}`} variant="outlined" />
                ) : null}
                {salaryLabel ? <Chip size="small" label={`Salary: ${salaryLabel}`} variant="outlined" /> : null}
              </Stack>
            </Box>

            {vacancy.opens_at_display || vacancy.closes_at_display ? (
              <Paper variant="outlined" sx={{ p: 2, bgcolor: "background.default" }}>
                <Stack spacing={0.5}>
                  <Typography variant="subtitle2">Application Window &amp; Deadline</Typography>
                  {vacancy.opens_at_display ? (
                    <Typography variant="body2">Opens: {vacancy.opens_at_display}</Typography>
                  ) : null}
                  {vacancy.closes_at_display ? (
                    <Typography variant="body2" fontWeight={600}>
                      Deadline: {vacancy.closes_at_display}
                    </Typography>
                  ) : null}
                  {vacancy.original_closes_at_display && (vacancy.deadline_amended_count ?? 0) > 0 ? (
                    <Typography variant="caption" color="text.secondary">
                      Originally: {vacancy.original_closes_at_display} (amended{" "}
                      {vacancy.deadline_amended_count} time
                      {vacancy.deadline_amended_count === 1 ? "" : "s"})
                    </Typography>
                  ) : null}
                </Stack>
              </Paper>
            ) : null}

            {vacancy.summary ? (
              <Typography variant="body1" color="text.secondary">
                {vacancy.summary}
              </Typography>
            ) : null}

            <Divider />

            {vacancy.description ? (
              <Box>
                <Typography variant="h6" gutterBottom>
                  Description
                </Typography>
                <Box
                  data-testid="vacancy-preview-description"
                  dangerouslySetInnerHTML={{ __html: vacancy.description }}
                />
              </Box>
            ) : null}

            {vacancy.duties ? (
              <Box>
                <Typography variant="h6" gutterBottom>
                  Duties &amp; Responsibilities
                </Typography>
                <Box
                  data-testid="vacancy-preview-duties"
                  dangerouslySetInnerHTML={{ __html: vacancy.duties }}
                />
              </Box>
            ) : null}

            {vacancy.requirements ? (
              <Box>
                <Typography variant="h6" gutterBottom>
                  Requirements &amp; Qualifications
                </Typography>
                <Box
                  data-testid="vacancy-preview-requirements"
                  dangerouslySetInnerHTML={{ __html: vacancy.requirements }}
                />
              </Box>
            ) : null}

            {(vacancy.documents ?? []).length > 0 ? (
              <Paper variant="outlined" sx={{ p: 2.5 }} data-testid="vacancy-preview-documents">
                <Stack spacing={1.5}>
                  <Typography variant="h6">Official Vacancy Documents</Typography>
                  {(vacancy.documents ?? []).map((doc) => (
                    <Stack
                      key={doc.id}
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1}
                      justifyContent="space-between"
                      alignItems={{ sm: "center" }}
                    >
                      <Box>
                        <Typography variant="body2" fontWeight={600}>
                          {doc.title}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {documentTypeLabel(doc.document_type)} · {formatMimeShort(doc.file_type)}{" "}
                          · {formatDocumentBytes(doc.file_size)} ·{" "}
                          {doc.effective_version || `r${doc.effective_revision_number ?? 1}`} (
                          {doc.version_policy})
                        </Typography>
                      </Box>
                      <Chip
                        size="small"
                        color={doc.effective_visibility === "PUBLIC" ? "success" : "warning"}
                        label={doc.effective_visibility}
                      />
                    </Stack>
                  ))}
                </Stack>
              </Paper>
            ) : null}

            {(vacancy.notices ?? []).length > 0 ? (
              <Paper variant="outlined" sx={{ p: 2.5 }} data-testid="vacancy-preview-notices">
                <Stack spacing={1.5}>
                  <Typography variant="h6">Follow-up Notices &amp; Official Results</Typography>
                  {(vacancy.notices ?? []).map((notice) => (
                    <Paper key={notice.id} variant="outlined" sx={{ p: 1.5 }}>
                      <Stack spacing={0.75}>
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Chip
                            size="small"
                            label={noticeCategoryLabel(notice.category)}
                            color="primary"
                            variant="outlined"
                          />
                          <Chip
                            size="small"
                            label={notice.status}
                            color={notice.status === "PUBLISHED" ? "success" : "default"}
                          />
                          <Typography variant="subtitle2" fontWeight={700}>
                            {notice.title}
                          </Typography>
                        </Stack>
                        {notice.published_at_display ? (
                          <Typography variant="caption" color="text.secondary">
                            Published: {notice.published_at_display}
                          </Typography>
                        ) : null}
                        {notice.body ? (
                          <Box dangerouslySetInnerHTML={{ __html: notice.body }} />
                        ) : null}
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              </Paper>
            ) : null}

            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Stack spacing={1.5}>
                <Typography variant="h6">How to Apply</Typography>
                {isClosedOrCancelled ? (
                  <Alert severity="warning">
                    {vacancy.application_state === "CANCELLED"
                      ? "This vacancy has been cancelled. External applications are disabled."
                      : "Applications are closed. Instructions remain visible for reference."}
                  </Alert>
                ) : null}
                {vacancy.application_instructions ? (
                  <Box
                    data-testid="vacancy-preview-instructions"
                    dangerouslySetInnerHTML={{ __html: vacancy.application_instructions }}
                  />
                ) : null}
                {vacancy.application_contact ? (
                  <Typography variant="body2" color="text.secondary">
                    Contact / Office: {vacancy.application_contact}
                  </Typography>
                ) : null}
                {previewExternalUrl ? (
                  <Stack spacing={0.75} alignItems="flex-start">
                    <Button
                      component="a"
                      href={previewExternalUrl}
                      target="_blank"
                      rel={vacancy.cta?.rel ?? "noopener noreferrer nofollow"}
                      variant="contained"
                    >
                      {vacancy.external_apply_label?.trim() || "Apply on External Website"}
                    </Button>
                    <Typography variant="caption" color="text.secondary">
                      Application occurs on an external website
                      {previewExternalDomain ? ` (${previewExternalDomain})` : ""}.
                    </Typography>
                  </Stack>
                ) : null}
              </Stack>
            </Paper>

            <Stack direction="row" spacing={2}>
              <Button
                component={Link}
                href={jobNoticesAdminHref(site.id, `/${vacancy.id}/edit`)}
                variant="contained"
              >
                Edit vacancy
              </Button>
              <Button component={Link} href={jobNoticesAdminHref(site.id)} variant="outlined">
                Back to list
              </Button>
            </Stack>
          </Stack>
        ) : null}
      </Paper>
    </Stack>
  );
}
