"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Container from "@mui/material/Container";
import Divider from "@mui/material/Divider";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import {
  VACANCY_DOCUMENT_TYPES,
  VACANCY_EMPLOYMENT_TYPES,
  VACANCY_NOTICE_CATEGORIES,
  VACANCY_WORKPLACE_MODES,
  defaultSiteJobNoticeSettings,
  jobNoticeSettingsFrom,
} from "@uog/types";
import type {
  PublicVacancyDocumentRecord,
  PublicVacancyNoticeDocumentRecord,
  PublicVacancyNoticeRecord,
  PublicVacancyRecord,
  SiteJobNoticeSettings,
  VacancyApplicationState,
  VacancyCategorySummary,
  VacancyDocumentType,
  VacancyNoticeCategory,
} from "@uog/types";
import { publicFetchInit } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

type JobNoticeBoardResponse = {
  count: number;
  next: string | null;
  previous: string | null;
  results: PublicVacancyRecord[];
  categories?: VacancyCategorySummary[];
  settings?: SiteJobNoticeSettings;
  scope_mode?: string;
};

function isJobNoticeBoard(value: unknown): value is JobNoticeBoardResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Number(row.count) >= 0 && Array.isArray(row.results);
}

function isPublicVacancy(value: unknown): value is PublicVacancyRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.title === "string" && typeof row.slug === "string";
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

function isSafeDocumentPath(rawUrl: string | null | undefined): rawUrl is string {
  return typeof rawUrl === "string" && rawUrl.startsWith("/api/v1/site-context/jobs/");
}

function formatPublicBytes(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function publicDocTypeLabel(value: VacancyDocumentType): string {
  return VACANCY_DOCUMENT_TYPES.find((item) => item.value === value)?.label ?? value;
}

function publicNoticeCategoryLabel(value: VacancyNoticeCategory): string {
  return VACANCY_NOTICE_CATEGORIES.find((item) => item.value === value)?.label ?? value;
}

function publicMimeLabel(mime: string | null | undefined): string {
  if (!mime) return "File";
  if (mime === "application/pdf") return "PDF";
  if (mime.includes("wordprocessingml")) return "DOCX";
  if (mime.includes("spreadsheetml")) return "XLSX";
  if (mime === "application/zip") return "ZIP";
  return mime;
}

function formatFallbackTimezoneDate(iso: string | null | undefined, tz: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZoneName: "short",
    }).format(d);
    return `${formatted} (${tz})`;
  } catch {
    return d.toISOString();
  }
}

function applicationStateChip(
  state: VacancyApplicationState | undefined,
): { label: string; color: "success" | "warning" | "error" | "info" | "default" } | null {
  switch (state) {
    case "OPEN":
      return { label: "Open", color: "success" };
    case "UPCOMING":
      return { label: "Opens soon", color: "info" };
    case "CLOSED":
      return { label: "Closed", color: "warning" };
    case "CANCELLED":
      return { label: "Cancelled", color: "error" };
    default:
      return null;
  }
}

function formatPublicSalary(vacancy: PublicVacancyRecord): string | null {
  if (!vacancy.salary_disclosure || vacancy.salary_disclosure === "NOT_DISCLOSED") return null;
  if (vacancy.salary_disclosure === "RANGE" && (vacancy.salary_min || vacancy.salary_max)) {
    return `${vacancy.salary_currency ?? ""} ${vacancy.salary_min ?? "—"}–${vacancy.salary_max ?? "—"} ${vacancy.salary_period ?? ""}`.trim();
  }
  if (vacancy.salary_disclosure === "FIXED" && vacancy.salary_min) {
    return `${vacancy.salary_currency ?? ""} ${vacancy.salary_min} ${vacancy.salary_period ?? ""}`.trim();
  }
  return vacancy.salary_note || vacancy.salary_disclosure;
}

export function PublicJobNoticeBoardPage() {
  usePublicBreadcrumbTitle("Job Notice Board");
  const [data, setData] = useState<JobNoticeBoardResponse | null>(null);
  const [boardView, setBoardView] = useState<"active" | "archive">("active");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [workplaceMode, setWorkplaceMode] = useState("");
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setDisabled(false);
    setError(null);
    const params = new URLSearchParams();
    if (boardView === "archive") params.set("view", "archive");
    if (selectedCategory) params.set("category", selectedCategory);
    if (employmentType) params.set("employment_type", employmentType);
    if (workplaceMode) params.set("workplace_mode", workplaceMode);
    const suffix = params.toString() ? `?${params.toString()}` : "";

    void fetch(`/api/v1/site-context/jobs/${suffix}`, publicFetchInit())
      .then(async (response) => {
        if (!active) return;
        if (response.status === 404) {
          setDisabled(true);
          setData(null);
          return;
        }
        if (!response.ok) {
          setError("Unable to load job vacancies right now.");
          return;
        }
        const json: unknown = await response.json();
        if (!active) return;
        if (!isJobNoticeBoard(json)) {
          setError("Unexpected response from the Job Notice Board.");
          return;
        }
        setData(json);
      })
      .catch(() => {
        if (active) setError("Unable to load job vacancies right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [boardView, employmentType, selectedCategory, workplaceMode]);

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ py: 5 }}>
        <Stack spacing={2} role="status" aria-label="Loading job vacancies">
          <Skeleton variant="text" width={260} height={44} />
          <Skeleton variant="rectangular" height={120} />
        </Stack>
      </Container>
    );
  }

  if (disabled) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Box component="section" aria-labelledby="jobs-unavailable-heading">
          <Typography id="jobs-unavailable-heading" component="h1" variant="h4" fontWeight={700} gutterBottom>
            Page not found
          </Typography>
          <Typography color="text.secondary">
            The Job Notice Board is not enabled for this Site.
          </Typography>
        </Box>
      </Container>
    );
  }

  const settings = jobNoticeSettingsFrom(data?.settings ?? defaultSiteJobNoticeSettings());
  const applicableCategories = data?.categories ?? [];

  return (
    <Container maxWidth="lg" sx={{ py: 5 }}>
      <Stack spacing={3} component="section" aria-labelledby="job-notice-board-heading">
        <Box>
          <Typography id="job-notice-board-heading" component="h1" variant="h3" fontWeight={800} gutterBottom>
            Job Notice Board
          </Typography>
          <Typography color="text.secondary">
            Official vacancy announcements published for this Site.
          </Typography>
        </Box>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap aria-label="Board configuration">
          <Chip size="small" label={`Timezone: ${settings.timezone}`} variant="outlined" />
          <Chip size="small" label={`Sort: ${settings.default_sort}`} variant="outlined" />
          <Chip size="small" label={`Archive: ${settings.archive_visibility}`} variant="outlined" />
          <Chip size="small" label={`Page size: ${settings.page_size}`} variant="outlined" />
        </Stack>

        {settings.archive_visibility === "ARCHIVE_TAB" ? (
          <Stack direction="row" spacing={1} role="tablist" aria-label="Vacancy listing view">
            <Button
              role="tab"
              aria-selected={boardView === "active"}
              variant={boardView === "active" ? "contained" : "outlined"}
              size="small"
              onClick={() => setBoardView("active")}
            >
              Active Vacancies
            </Button>
            <Button
              role="tab"
              aria-selected={boardView === "archive"}
              variant={boardView === "archive" ? "contained" : "outlined"}
              size="small"
              onClick={() => setBoardView("archive")}
            >
              Closed &amp; Archived
            </Button>
          </Stack>
        ) : null}

        {applicableCategories.length > 0 ? (
          <Stack
            direction="row"
            spacing={1}
            flexWrap="wrap"
            useFlexGap
            aria-label="Category filters"
          >
            <Chip
              label="All categories"
              clickable
              color={selectedCategory === "" ? "primary" : "default"}
              onClick={() => setSelectedCategory("")}
            />
            {applicableCategories.map((cat) => (
              <Chip
                key={cat.id}
                label={
                  cat.vacancy_count !== undefined ? `${cat.name} (${cat.vacancy_count})` : cat.name
                }
                clickable
                color={selectedCategory === cat.slug ? "primary" : "default"}
                variant={selectedCategory === cat.slug ? "filled" : "outlined"}
                onClick={() => setSelectedCategory(cat.slug)}
              />
            ))}
          </Stack>
        ) : null}

        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            select
            size="small"
            label="Employment type"
            value={employmentType}
            onChange={(e) => setEmploymentType(e.target.value)}
            sx={{ minWidth: 200 }}
          >
            <MenuItem value="">All employment types</MenuItem>
            {VACANCY_EMPLOYMENT_TYPES.map((item) => (
              <MenuItem key={item.value} value={item.value}>
                {item.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Workplace"
            value={workplaceMode}
            onChange={(e) => setWorkplaceMode(e.target.value)}
            sx={{ minWidth: 180 }}
          >
            <MenuItem value="">All workplaces</MenuItem>
            {VACANCY_WORKPLACE_MODES.map((item) => (
              <MenuItem key={item.value} value={item.value}>
                {item.label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        {data && data.results.length === 0 ? (
          <Alert severity="info">No open job vacancies are currently published for this Site.</Alert>
        ) : null}
        {data && data.results.length > 0 ? (
          <Stack spacing={2}>
            {data.results.map((vacancy) => {
              const salaryLabel = formatPublicSalary(vacancy);
              const stateBadge = applicationStateChip(
                vacancy.application_status ?? vacancy.application_state,
              );
              const deadlineDisplay =
                vacancy.closes_at_display ??
                formatFallbackTimezoneDate(
                  vacancy.closes_at,
                  vacancy.effective_timezone ?? settings.timezone,
                );
              return (
                <Card key={vacancy.id} variant="outlined">
                  <CardContent>
                    <Stack spacing={1.5}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Chip size="small" label={vacancy.reference_number} />
                        {stateBadge ? (
                          <Chip size="small" label={stateBadge.label} color={stateBadge.color} />
                        ) : null}
                        {vacancy.organization_name ? (
                          <Chip size="small" label={vacancy.organization_name} variant="outlined" />
                        ) : null}
                        {(vacancy.categories ?? []).map((cat) => (
                          <Chip key={cat.id} size="small" label={cat.name} color="primary" variant="outlined" />
                        ))}
                        <Chip size="small" label={vacancy.employment_type} variant="outlined" />
                        {vacancy.workplace_mode ? (
                          <Chip size="small" label={vacancy.workplace_mode} variant="outlined" />
                        ) : null}
                        <Chip size="small" label={`Positions: ${vacancy.positions_count}`} variant="outlined" />
                        {vacancy.location ? (
                          <Chip size="small" label={vacancy.location} variant="outlined" />
                        ) : null}
                        {salaryLabel ? (
                          <Chip size="small" label={salaryLabel} variant="outlined" />
                        ) : null}
                      </Stack>
                      <Typography variant="h5" fontWeight={700}>
                        {vacancy.title}
                      </Typography>
                      {vacancy.summary ? (
                        <Typography color="text.secondary">{vacancy.summary}</Typography>
                      ) : null}
                      {deadlineDisplay ? (
                        <Typography variant="body2" color="text.secondary">
                          <strong>Deadline:</strong> {deadlineDisplay}
                        </Typography>
                      ) : null}
                      <Box>
                        <Button
                          component={Link}
                          href={`/jobs/${encodeURIComponent(vacancy.slug)}`}
                          variant="outlined"
                          size="small"
                        >
                          View vacancy details
                        </Button>
                      </Box>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>
        ) : null}
      </Stack>
    </Container>
  );
}

export function PublicJobNoticeDetailPage({ slug }: { slug: string }) {
  usePublicBreadcrumbTitle("Vacancy Notice");
  const [vacancy, setVacancy] = useState<PublicVacancyRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setError(null);
    void fetch(`/api/v1/site-context/jobs/${encodeURIComponent(slug)}/`, publicFetchInit())
      .then(async (response) => {
        if (!active) return;
        if (response.status === 404) {
          setNotFound(true);
          return;
        }
        if (!response.ok) {
          setError("Unable to load this vacancy notice right now.");
          return;
        }
        const json: unknown = await response.json();
        if (!active) return;
        if (!isPublicVacancy(json)) {
          setError("Unexpected vacancy response.");
          return;
        }
        setVacancy(json);
      })
      .catch(() => {
        if (active) setError("Unable to load this vacancy notice right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <Container maxWidth="md" sx={{ py: 5 }}>
        <Skeleton variant="text" width={320} height={48} />
        <Skeleton variant="rectangular" height={180} />
      </Container>
    );
  }

  if (notFound || !vacancy) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Typography component="h1" variant="h4" fontWeight={700} gutterBottom>
          Vacancy not found
        </Typography>
        <Typography color="text.secondary" gutterBottom>
          {error ?? "This vacancy notice is not currently published on this Site."}
        </Typography>
        <Button component={Link} href="/jobs" variant="outlined" sx={{ mt: 2 }}>
          Back to Job Notice Board
        </Button>
      </Container>
    );
  }

  const salaryLabel = formatPublicSalary(vacancy);
  const effectiveTimezone = vacancy.effective_timezone ?? "Africa/Addis_Ababa";
  const opensDisplay =
    vacancy.opens_at_display ?? formatFallbackTimezoneDate(vacancy.opens_at, effectiveTimezone);
  const closesDisplay =
    vacancy.closes_at_display ?? formatFallbackTimezoneDate(vacancy.closes_at, effectiveTimezone);
  const derivedAppStatus = vacancy.application_status ?? vacancy.application_state;
  const stateBadge = applicationStateChip(derivedAppStatus);
  const isClosed = derivedAppStatus === "CLOSED";
  const isCancelled = derivedAppStatus === "CANCELLED";
  const isUpcoming = derivedAppStatus === "UPCOMING";

  const canShowExternalApply = Boolean(
    !isClosed &&
      !isCancelled &&
      !isUpcoming &&
      vacancy.cta?.apply_enabled &&
      isSafeExternalUrl(vacancy.cta.external_url),
  );
  const externalDomain = vacancy.cta?.destination_domain ?? vacancy.external_apply_domain ?? null;

  return (
    <Container maxWidth="md" sx={{ py: 5 }}>
      <Stack spacing={3}>
        <Box>
          <Typography component="h1" variant="h3" fontWeight={800} gutterBottom>
            {vacancy.title}
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Chip size="small" label={`Ref: ${vacancy.reference_number}`} />
            {stateBadge ? (
              <Chip size="small" label={stateBadge.label} color={stateBadge.color} />
            ) : null}
            {vacancy.organization_name ? (
              <Chip size="small" label={vacancy.organization_name} variant="outlined" />
            ) : null}
            {(vacancy.categories ?? []).map((cat) => (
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

        {opensDisplay || closesDisplay ? (
          <Paper variant="outlined" sx={{ p: 2.5 }} data-testid="public-vacancy-deadlines">
            <Stack spacing={0.75}>
              <Typography variant="subtitle1" fontWeight={700}>
                Application Window &amp; Deadline
              </Typography>
              {opensDisplay ? (
                <Typography variant="body2">
                  <strong>Opens:</strong> {opensDisplay}
                </Typography>
              ) : null}
              {closesDisplay ? (
                <Typography variant="body2" fontWeight={600}>
                  <strong>Closing deadline:</strong> {closesDisplay}
                </Typography>
              ) : null}
              {vacancy.original_closes_at_display && (vacancy.deadline_amended_count ?? 0) > 0 ? (
                <Typography variant="caption" color="text.secondary">
                  Original published deadline: {vacancy.original_closes_at_display} (amended{" "}
                  {vacancy.deadline_amended_count} time
                  {vacancy.deadline_amended_count === 1 ? "" : "s"}).
                </Typography>
              ) : null}
              <Typography variant="caption" color="text.secondary">
                Times are displayed in {effectiveTimezone} (inclusive through the stated deadline).
              </Typography>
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
            <Typography variant="h5" gutterBottom>
              Description
            </Typography>
            <Box
              data-testid="public-vacancy-description"
              dangerouslySetInnerHTML={{ __html: vacancy.description }}
            />
          </Box>
        ) : null}

        {vacancy.duties ? (
          <Box>
            <Typography variant="h5" gutterBottom>
              Duties &amp; Responsibilities
            </Typography>
            <Box
              data-testid="public-vacancy-duties"
              dangerouslySetInnerHTML={{ __html: vacancy.duties }}
            />
          </Box>
        ) : null}

        {vacancy.requirements ? (
          <Box>
            <Typography variant="h5" gutterBottom>
              Requirements &amp; Qualifications
            </Typography>
            <Box
              data-testid="public-vacancy-requirements"
              dangerouslySetInnerHTML={{ __html: vacancy.requirements }}
            />
          </Box>
        ) : null}

        {Array.isArray(vacancy.documents) && vacancy.documents.length > 0 ? (
          <Paper
            variant="outlined"
            sx={{ p: 3 }}
            component="section"
            aria-labelledby="official-documents-heading"
            data-testid="public-vacancy-documents"
          >
            <Stack spacing={2}>
              <Typography id="official-documents-heading" component="h2" variant="h5" fontWeight={700}>
                Official Documents
              </Typography>
              <Stack spacing={1.5}>
                {vacancy.documents.map((doc: PublicVacancyDocumentRecord) => {
                  const sizeLabel = formatPublicBytes(doc.file_size);
                  const mimeLabel = publicMimeLabel(doc.file_type);
                  const downloadHref =
                    doc.available && isSafeDocumentPath(doc.download_url) ? doc.download_url : null;
                  const previewHref =
                    doc.available && doc.can_preview_inline && isSafeDocumentPath(doc.preview_url)
                      ? doc.preview_url
                      : null;
                  return (
                    <Paper
                      key={doc.id}
                      variant="outlined"
                      sx={{ p: 2 }}
                      data-testid={`public-vacancy-document-${doc.id}`}
                    >
                      <Stack
                        direction={{ xs: "column", sm: "row" }}
                        spacing={1.5}
                        justifyContent="space-between"
                        alignItems={{ sm: "center" }}
                      >
                        <Box>
                          <Typography variant="subtitle1" fontWeight={600}>
                            {doc.title}
                          </Typography>
                          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                            <Chip size="small" label={publicDocTypeLabel(doc.document_type)} variant="outlined" />
                            {doc.version ? (
                              <Chip size="small" label={`v${doc.version}`} variant="outlined" />
                            ) : null}
                            {doc.available ? (
                              <Chip
                                size="small"
                                label={sizeLabel ? `${mimeLabel} · ${sizeLabel}` : mimeLabel}
                                variant="outlined"
                              />
                            ) : (
                              <Chip size="small" label="Unavailable" color="warning" />
                            )}
                            {doc.require_login ? (
                              <Chip size="small" label="Sign-in required" color="info" variant="outlined" />
                            ) : null}
                          </Stack>
                          {!doc.available ? (
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                              {doc.unavailable_reason || "This document is currently unavailable."}
                            </Typography>
                          ) : null}
                        </Box>

                        {downloadHref ? (
                          <Stack direction="row" spacing={1} flexShrink={0}>
                            {previewHref ? (
                              <Button
                                component="a"
                                href={previewHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                variant="outlined"
                                size="small"
                                aria-label={`Preview ${doc.title} (${mimeLabel}${sizeLabel ? `, ${sizeLabel}` : ""})`}
                              >
                                Preview PDF
                              </Button>
                            ) : null}
                            <Button
                              component="a"
                              href={downloadHref}
                              variant="contained"
                              size="small"
                              aria-label={`Download ${doc.title} (${mimeLabel}${sizeLabel ? `, ${sizeLabel}` : ""})`}
                            >
                              Download
                            </Button>
                          </Stack>
                        ) : null}
                      </Stack>
                    </Paper>
                  );
                })}
              </Stack>
            </Stack>
          </Paper>
        ) : null}

        {Array.isArray(vacancy.notices) && vacancy.notices.length > 0 ? (
          <Paper
            variant="outlined"
            sx={{ p: 3 }}
            component="section"
            aria-labelledby="follow-up-notices-heading"
            data-testid="public-vacancy-notices-timeline"
          >
            <Stack spacing={2}>
              <Typography id="follow-up-notices-heading" component="h2" variant="h5" fontWeight={700}>
                Official Follow-up Notices &amp; Results
              </Typography>
              <Stack spacing={2} component="ol" sx={{ listStyle: "none", p: 0, m: 0 }}>
                {vacancy.notices.map((notice: PublicVacancyNoticeRecord) => (
                  <Paper
                    key={notice.id}
                    component="li"
                    variant="outlined"
                    sx={{ p: 2.5 }}
                    data-testid={`public-vacancy-notice-${notice.id}`}
                  >
                    <Stack spacing={1.25}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Chip
                          size="small"
                          color="primary"
                          label={publicNoticeCategoryLabel(notice.category)}
                        />
                        {notice.published_at_display ? (
                          <Typography variant="caption" color="text.secondary">
                            Published {notice.published_at_display}
                          </Typography>
                        ) : null}
                      </Stack>
                      <Typography component="h3" variant="h6" fontWeight={700}>
                        {notice.title}
                      </Typography>
                      {notice.body ? (
                        <Box
                          data-testid={`public-vacancy-notice-body-${notice.id}`}
                          dangerouslySetInnerHTML={{ __html: notice.body }}
                        />
                      ) : null}
                      {Array.isArray(notice.documents) && notice.documents.length > 0 ? (
                        <Stack spacing={1} sx={{ pt: 0.5 }}>
                          {notice.documents.map((doc: PublicVacancyNoticeDocumentRecord) => {
                            const sizeLabel = formatPublicBytes(doc.file_size);
                            const mimeLabel = publicMimeLabel(doc.file_type);
                            const dlHref =
                              doc.available && isSafeDocumentPath(doc.download_url)
                                ? doc.download_url
                                : null;
                            const pvHref =
                              doc.available &&
                              doc.can_preview_inline &&
                              isSafeDocumentPath(doc.preview_url)
                                ? doc.preview_url
                                : null;
                            return (
                              <Stack
                                key={doc.id}
                                direction={{ xs: "column", sm: "row" }}
                                spacing={1}
                                justifyContent="space-between"
                                alignItems={{ sm: "center" }}
                                sx={{ p: 1.5, border: "1px solid", borderColor: "divider", borderRadius: 1 }}
                              >
                                <Box>
                                  <Typography variant="body2" fontWeight={600}>
                                    {doc.title}
                                  </Typography>
                                  <Typography variant="caption" color="text.secondary">
                                    {doc.available
                                      ? sizeLabel
                                        ? `${mimeLabel} · ${sizeLabel}`
                                        : mimeLabel
                                      : doc.unavailable_reason || "Document currently unavailable."}
                                  </Typography>
                                </Box>
                                {dlHref ? (
                                  <Stack direction="row" spacing={1} flexShrink={0}>
                                    {pvHref ? (
                                      <Button
                                        component="a"
                                        href={pvHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        variant="outlined"
                                        size="small"
                                        aria-label={`Preview ${doc.title} (${mimeLabel}${sizeLabel ? `, ${sizeLabel}` : ""})`}
                                      >
                                        Preview PDF
                                      </Button>
                                    ) : null}
                                    <Button
                                      component="a"
                                      href={dlHref}
                                      variant="contained"
                                      size="small"
                                      aria-label={`Download ${doc.title} (${mimeLabel}${sizeLabel ? `, ${sizeLabel}` : ""})`}
                                    >
                                      Download
                                    </Button>
                                  </Stack>
                                ) : null}
                              </Stack>
                            );
                          })}
                        </Stack>
                      ) : null}
                    </Stack>
                  </Paper>
                ))}
              </Stack>
            </Stack>
          </Paper>
        ) : null}

        <Paper
          variant="outlined"
          sx={{ p: 3 }}
          component="section"
          aria-labelledby="how-to-apply-heading"
          data-testid="public-vacancy-application-section"
        >
          <Stack spacing={2}>
            <Typography id="how-to-apply-heading" component="h2" variant="h5" fontWeight={700}>
              How to Apply
            </Typography>

            {isCancelled ? (
              <Alert severity="error">
                This vacancy has been cancelled. Applications are no longer accepted.
                {vacancy.lifecycle_reason ? ` Reason: ${vacancy.lifecycle_reason}` : ""}
              </Alert>
            ) : null}
            {isClosed ? (
              <Alert severity="warning">
                This vacancy is closed and external Apply links are disabled. Instructions are
                retained below for historical reference.
                {vacancy.lifecycle_reason ? ` Reason: ${vacancy.lifecycle_reason}` : ""}
              </Alert>
            ) : null}
            {isUpcoming ? (
              <Alert severity="info">
                Applications are not open yet. Please return once the opening window begins.
              </Alert>
            ) : null}

            {vacancy.application_instructions ? (
              <Box
                data-testid="public-vacancy-instructions"
                dangerouslySetInnerHTML={{ __html: vacancy.application_instructions }}
              />
            ) : null}

            {vacancy.application_contact ? (
              <Typography variant="body2" color="text.secondary">
                <strong>Office / Contact:</strong> {vacancy.application_contact}
              </Typography>
            ) : null}

            {canShowExternalApply && vacancy.cta?.external_url ? (
              <Stack spacing={1} alignItems="flex-start">
                <Button
                  component="a"
                  href={vacancy.cta.external_url}
                  target="_blank"
                  rel={vacancy.cta.rel || "noopener noreferrer nofollow"}
                  variant="contained"
                  size="large"
                  data-testid="public-external-apply-cta"
                >
                  {vacancy.cta.label || "Apply on External Website"}
                </Button>
                <Typography variant="caption" color="text.secondary">
                  Applications are submitted on an external website
                  {externalDomain ? ` (${externalDomain})` : ""}. This university website does not
                  collect applications or CVs.
                </Typography>
              </Stack>
            ) : !vacancy.application_instructions && !vacancy.application_contact && !isClosed && !isCancelled ? (
              <Typography variant="body2" color="text.secondary">
                Follow the official hiring unit instructions above. Applications are not collected
                through this website.
              </Typography>
            ) : null}
          </Stack>
        </Paper>

        <Box>
          <Button component={Link} href="/jobs" variant="outlined">
            Back to Job Notice Board
          </Button>
        </Box>
      </Stack>
    </Container>
  );
}
