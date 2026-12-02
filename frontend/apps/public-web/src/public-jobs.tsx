"use client";

import { useEffect, useRef, useState } from "react";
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
  VACANCY_EMPLOYMENT_CATEGORIES,
  VACANCY_EMPLOYMENT_TYPES,
  VACANCY_EXPERIENCE_LEVELS,
  VACANCY_NOTICE_CATEGORIES,
  VACANCY_SORT_OPTIONS,
  VACANCY_WORKPLACE_MODES,
  defaultSiteJobNoticeSettings,
  jobNoticeSettingsFrom,
} from "@uog/types";
import type {
  JobNoticeSort,
  PublicJobNoticeBoardResponse,
  PublicVacancyDocumentRecord,
  PublicVacancyLetterCount,
  PublicVacancyLetterFilter,
  PublicVacancyNoticeDocumentRecord,
  PublicVacancyNoticeRecord,
  PublicVacancyRecord,
  PublicVacancyStatusFilter,
  VacancyApplicationState,
  VacancyDocumentType,
  VacancyNoticeCategory,
} from "@uog/types";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

const VALID_STATUS_FILTERS = new Set<PublicVacancyStatusFilter>(["", "OPEN", "UPCOMING", "CLOSED"]);
const VALID_SORTS = new Set<string>(VACANCY_SORT_OPTIONS.map((item) => item.value));
const LATIN_LETTERS = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""));

function parseLetterFilter(raw: string | null | undefined): PublicVacancyLetterFilter {
  const value = (raw || "").trim().toUpperCase();
  if (!value || value === "ALL" || value === "*") return "";
  if (value === "OTHER" || value === "#") return "OTHER";
  if (value.length === 1 && LATIN_LETTERS.has(value)) return value;
  return "";
}

interface BoardQueryState {
  view: "active" | "archive";
  status: PublicVacancyStatusFilter;
  category: string;
  organization: string;
  employmentType: string;
  workplaceMode: string;
  search: string;
  letter: PublicVacancyLetterFilter;
  sort: JobNoticeSort | "";
  page: number;
}

function readBoardQueryFromLocation(): BoardQueryState {
  if (typeof window === "undefined") {
    return {
      view: "active",
      status: "",
      category: "",
      organization: "",
      employmentType: "",
      workplaceMode: "",
      search: "",
      letter: "",
      sort: "",
      page: 1,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawView = (params.get("view") || "").trim().toLowerCase();
  const rawStatus = (params.get("status") || "").trim().toUpperCase() as PublicVacancyStatusFilter;
  const rawSort = (params.get("sort") || "").trim().toUpperCase();
  const rawPage = Number.parseInt(params.get("page") || "1", 10);
  return {
    view: rawView === "archive" ? "archive" : "active",
    status: VALID_STATUS_FILTERS.has(rawStatus) ? rawStatus : "",
    category: (params.get("category") || "").trim(),
    organization: (params.get("organization") || "").trim(),
    employmentType: (params.get("employment_type") || "").trim().toUpperCase(),
    workplaceMode: (params.get("workplace_mode") || "").trim().toUpperCase(),
    search: (params.get("search") || params.get("q") || "").trim(),
    letter: parseLetterFilter(params.get("letter")),
    sort: VALID_SORTS.has(rawSort) ? (rawSort as JobNoticeSort) : "",
    page: Number.isFinite(rawPage) && rawPage > 1 ? rawPage : 1,
  };
}

function buildBoardQueryParams(state: BoardQueryState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.view === "archive") params.set("view", "archive");
  if (state.status) params.set("status", state.status);
  if (state.category) params.set("category", state.category);
  if (state.organization) params.set("organization", state.organization);
  if (state.employmentType) params.set("employment_type", state.employmentType);
  if (state.workplaceMode) params.set("workplace_mode", state.workplaceMode);
  if (state.search) params.set("search", state.search);
  if (state.letter) params.set("letter", state.letter);
  if (state.sort) params.set("sort", state.sort);
  if (state.page > 1) params.set("page", String(state.page));
  return params;
}

function syncBoardUrl(state: BoardQueryState) {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  const params = buildBoardQueryParams(state);
  const query = params.toString();
  const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState(null, "", nextUrl);
  }
}

function isJobNoticeBoard(value: unknown): value is PublicJobNoticeBoardResponse {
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

function formatEmploymentTypeLabel(value: string): string {
  return VACANCY_EMPLOYMENT_TYPES.find((item) => item.value === value)?.label ?? value;
}

function formatSortLabel(value: JobNoticeSort): string {
  return VACANCY_SORT_OPTIONS.find((item) => item.value === value)?.label ?? value;
}

export function PublicJobNoticeBoardPage() {
  usePublicBreadcrumbTitle("Job Notice Board");
  const [queryState, setQueryState] = useState<BoardQueryState>(() => readBoardQueryFromLocation());
  const [searchInput, setSearchInput] = useState<string>(() => readBoardQueryFromLocation().search);
  const [data, setData] = useState<PublicJobNoticeBoardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const resultsHeadingRef = useRef<HTMLDivElement>(null);
  const focusResultsAfterFetchRef = useRef(false);

  const updateQuery = (
    patch: Partial<BoardQueryState>,
    options: { resetPage?: boolean; focusResults?: boolean } = {},
  ) => {
    setQueryState((prev) => {
      const next: BoardQueryState = {
        ...prev,
        ...patch,
        page: options.resetPage ? 1 : (patch.page ?? prev.page),
      };
      syncBoardUrl(next);
      return next;
    });
    if (options.focusResults) {
      focusResultsAfterFetchRef.current = true;
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const parsed = readBoardQueryFromLocation();
      setQueryState(parsed);
      setSearchInput(parsed.search);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setDisabled(false);
    setError(null);
    const params = buildBoardQueryParams(queryState);
    const suffix = params.toString() ? `?${params.toString()}` : "";

    void fetch(`/api/v1/site-context/jobs/${suffix}`, publicFetchInit())
      .then(async (response) => {
        if (!active) return;
        if (response.status === 404) {
          if (queryState.page > 1) {
            updateQuery({ page: 1 });
            return;
          }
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
        if (focusResultsAfterFetchRef.current) {
          focusResultsAfterFetchRef.current = false;
          requestAnimationFrame(() => resultsHeadingRef.current?.focus());
        }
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
  }, [queryState, retryToken]);

  const settings = jobNoticeSettingsFrom(data?.settings ?? defaultSiteJobNoticeSettings());
  const applicableCategories = data?.categories ?? [];
  const applicableOrganizations = data?.organizations ?? [];
  const statusCounts = data?.status_counts;
  const letterCounts = data?.letter_counts ?? [];
  const effectiveTimezone = data?.timezone ?? settings.timezone;
  const activeSort = data?.sort ?? (queryState.sort || settings.default_sort);
  const currentPage = data?.page ?? queryState.page;
  const effectivePageSize = data?.page_size ?? settings.page_size;
  const totalCount = data?.count ?? 0;
  const totalPages =
    data?.total_pages ?? (totalCount > 0 ? Math.ceil(totalCount / Math.max(1, effectivePageSize)) : 0);
  const hasActiveFilters = Boolean(
    queryState.search ||
      queryState.status ||
      queryState.category ||
      queryState.organization ||
      queryState.employmentType ||
      queryState.workplaceMode ||
      queryState.letter ||
      queryState.sort,
  );
  const isAggregatedMain = data?.scope_mode === "main_with_eligible_aggregation";

  const resetAllFilters = () => {
    setSearchInput("");
    updateQuery(
      {
        status: "",
        category: "",
        organization: "",
        employmentType: "",
        workplaceMode: "",
        search: "",
        letter: "",
        sort: "",
        page: 1,
      },
      { resetPage: true },
    );
  };

  const letterFacetMap = new Map<string, PublicVacancyLetterCount>(
    letterCounts.map((item) => [item.value, item]),
  );
  const letterButtons: Array<{ value: PublicVacancyLetterFilter; label: string }> = [
    { value: "", label: "All" },
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => ({
      value: letter as PublicVacancyLetterFilter,
      label: letter,
    })),
    { value: "OTHER", label: "Other" },
  ];

  if (loading && !data) {
    return (
      <Container maxWidth="lg" sx={{ py: 5 }}>
        <Stack spacing={2} role="status" aria-live="polite" aria-busy="true" aria-label="Loading job vacancies">
          <Skeleton variant="text" width={260} height={44} />
          <Skeleton variant="rectangular" height={72} />
          <Skeleton variant="rectangular" height={140} />
          <Skeleton variant="rectangular" height={140} />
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

  const startIndex = totalCount > 0 ? (currentPage - 1) * effectivePageSize + 1 : 0;
  const endIndex = totalCount > 0 ? Math.min(totalCount, currentPage * effectivePageSize) : 0;

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }}>
      <Stack
        spacing={3}
        component="section"
        aria-labelledby="job-notice-board-heading"
        aria-busy={loading}
      >
        <Box>
          <Typography
            id="job-notice-board-heading"
            component="h1"
            variant="h3"
            fontWeight={800}
            gutterBottom
            sx={{ fontSize: { xs: "2rem", sm: "2.5rem", md: "3rem" } }}
          >
            Job Notice Board
          </Typography>
          <Typography color="text.secondary">
            {isAggregatedMain
              ? "Official published vacancy announcements across the University and participating Colleges."
              : "Official vacancy announcements published for this Site."}
          </Typography>
        </Box>

        {error ? (
          <Alert
            severity="error"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => setRetryToken((prev) => prev + 1)}
              >
                Try again
              </Button>
            }
          >
            {error}
          </Alert>
        ) : null}

        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap aria-label="Board configuration">
          <Chip size="small" label={`Timezone: ${effectiveTimezone}`} variant="outlined" />
          <Chip size="small" label={`Sort: ${activeSort}`} variant="outlined" />
          <Chip size="small" label={`Archive: ${settings.archive_visibility}`} variant="outlined" />
          <Chip size="small" label={`Page size: ${effectivePageSize}`} variant="outlined" />
        </Stack>

        {settings.archive_visibility === "ARCHIVE_TAB" ? (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap role="tablist" aria-label="Vacancy listing view">
            <Button
              role="tab"
              aria-selected={queryState.view === "active"}
              variant={queryState.view === "active" ? "contained" : "outlined"}
              size="small"
              onClick={() => updateQuery({ view: "active", status: "" }, { resetPage: true })}
            >
              Active Vacancies
            </Button>
            <Button
              role="tab"
              aria-selected={queryState.view === "archive"}
              variant={queryState.view === "archive" ? "contained" : "outlined"}
              size="small"
              onClick={() => updateQuery({ view: "archive", status: "" }, { resetPage: true })}
            >
              Closed &amp; Archived
            </Button>
          </Stack>
        ) : null}

        {queryState.view === "active" ? (
          <Stack
            direction="row"
            spacing={1}
            flexWrap="wrap"
            useFlexGap
            role="tablist"
            aria-label="Vacancy status filter"
          >
            <Button
              role="tab"
              aria-selected={queryState.status === ""}
              variant={queryState.status === "" ? "contained" : "outlined"}
              size="small"
              onClick={() => updateQuery({ status: "" }, { resetPage: true })}
            >
              {statusCounts ? `All (${statusCounts.all})` : "All"}
            </Button>
            <Button
              role="tab"
              aria-selected={queryState.status === "OPEN"}
              variant={queryState.status === "OPEN" ? "contained" : "outlined"}
              size="small"
              onClick={() => updateQuery({ status: "OPEN" }, { resetPage: true })}
            >
              {statusCounts ? `Open (${statusCounts.open})` : "Open"}
            </Button>
            <Button
              role="tab"
              aria-selected={queryState.status === "UPCOMING"}
              variant={queryState.status === "UPCOMING" ? "contained" : "outlined"}
              size="small"
              onClick={() => updateQuery({ status: "UPCOMING" }, { resetPage: true })}
            >
              {statusCounts ? `Upcoming (${statusCounts.upcoming})` : "Upcoming"}
            </Button>
            {settings.archive_visibility === "SHOW_CLOSED" ? (
              <Button
                role="tab"
                aria-selected={queryState.status === "CLOSED"}
                variant={queryState.status === "CLOSED" ? "contained" : "outlined"}
                size="small"
                onClick={() => updateQuery({ status: "CLOSED" }, { resetPage: true })}
              >
                {statusCounts ? `Closed (${statusCounts.closed})` : "Closed"}
              </Button>
            ) : null}
          </Stack>
        ) : null}

        <Box
          component="nav"
          aria-label="Browse vacancies by title initial"
          data-testid="jobs-az-letter-nav"
        >
          <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
            Browse by title
          </Typography>
          <Stack
            direction="row"
            spacing={0.75}
            flexWrap="wrap"
            useFlexGap
            role="group"
            aria-label="Alphabetical title filter"
          >
            {letterButtons.map((item) => {
              const facet =
                item.value === ""
                  ? null
                  : letterFacetMap.get(item.value) ?? {
                      value: item.value,
                      label: item.label,
                      available: false,
                      count: 0,
                    };
              const selected = queryState.letter === item.value;
              const disabledLetter =
                item.value !== "" && Boolean(facet) && !facet!.available && !selected;
              const countLabel =
                item.value === ""
                  ? null
                  : facet && facet.count > 0
                    ? ` (${facet.count})`
                    : null;
              return (
                <Button
                  key={item.value || "ALL"}
                  size="small"
                  variant={selected ? "contained" : "outlined"}
                  aria-pressed={selected}
                  aria-label={
                    item.value === ""
                      ? "Show all title initials"
                      : item.value === "OTHER"
                        ? `Show titles starting with a non-Latin letter, numeral, or symbol${countLabel ?? ""}`
                        : `Show titles starting with ${item.label}${countLabel ?? ""}`
                  }
                  disabled={disabledLetter}
                  onClick={() =>
                    updateQuery({ letter: item.value }, { resetPage: true, focusResults: true })
                  }
                  sx={{
                    minWidth: { xs: 36, sm: 40 },
                    px: { xs: 1, sm: 1.25 },
                    fontWeight: 700,
                  }}
                >
                  {item.label}
                  {countLabel && selected ? countLabel : null}
                </Button>
              );
            })}
          </Stack>
          {queryState.letter ? (
            <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: "block" }}>
              {queryState.letter === "OTHER"
                ? "Showing titles that begin with a non-Latin letter, numeral, or symbol. Use All or Search to browse everything."
                : `Showing titles beginning with “${queryState.letter}”. Reference-number search still finds matches outside this letter.`}
            </Typography>
          ) : null}
        </Box>

        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Stack spacing={2}>
            <Box
              component="form"
              role="search"
              aria-label="Vacancy search"
              onSubmit={(event) => {
                event.preventDefault();
                updateQuery({ search: searchInput.trim() }, { resetPage: true });
              }}
            >
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                <TextField
                  size="small"
                  fullWidth
                  label="Search vacancies"
                  placeholder="Title, reference number, department, or keyword"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  inputProps={{ "aria-label": "Search vacancies" }}
                />
                <Stack direction="row" spacing={1} flexShrink={0}>
                  <Button type="submit" variant="contained">
                    Search
                  </Button>
                  {searchInput || queryState.search ? (
                    <Button
                      type="button"
                      variant="outlined"
                      onClick={() => {
                        setSearchInput("");
                        updateQuery({ search: "" }, { resetPage: true });
                      }}
                    >
                      Clear
                    </Button>
                  ) : null}
                </Stack>
              </Stack>
            </Box>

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
                  color={queryState.category === "" ? "primary" : "default"}
                  onClick={() => updateQuery({ category: "" }, { resetPage: true })}
                />
                {applicableCategories.map((cat) => (
                  <Chip
                    key={cat.id}
                    label={
                      cat.vacancy_count !== undefined
                        ? `${cat.name} (${cat.vacancy_count})`
                        : cat.name
                    }
                    clickable
                    color={queryState.category === cat.slug ? "primary" : "default"}
                    variant={queryState.category === cat.slug ? "filled" : "outlined"}
                    onClick={() => updateQuery({ category: cat.slug }, { resetPage: true })}
                  />
                ))}
              </Stack>
            ) : null}

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} flexWrap="wrap" useFlexGap>
              {applicableOrganizations.length > 0 || queryState.organization ? (
                <TextField
                  select
                  size="small"
                  label="Organization"
                  value={queryState.organization}
                  onChange={(e) => updateQuery({ organization: e.target.value }, { resetPage: true })}
                  sx={{ minWidth: { xs: "100%", sm: 220 } }}
                >
                  <MenuItem value="">All organizations</MenuItem>
                  {applicableOrganizations.map((org) => (
                    <MenuItem key={org.id} value={String(org.id)}>
                      {org.name} ({org.vacancy_count})
                    </MenuItem>
                  ))}
                </TextField>
              ) : null}

              <TextField
                select
                size="small"
                label="Employment type"
                value={queryState.employmentType}
                onChange={(e) =>
                  updateQuery({ employmentType: e.target.value }, { resetPage: true })
                }
                sx={{ minWidth: { xs: "100%", sm: 190 } }}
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
                value={queryState.workplaceMode}
                onChange={(e) =>
                  updateQuery({ workplaceMode: e.target.value }, { resetPage: true })
                }
                sx={{ minWidth: { xs: "100%", sm: 170 } }}
              >
                <MenuItem value="">All workplaces</MenuItem>
                {VACANCY_WORKPLACE_MODES.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                select
                size="small"
                label="Sort by"
                value={queryState.sort || settings.default_sort}
                onChange={(e) =>
                  updateQuery(
                    {
                      sort:
                        e.target.value === settings.default_sort
                          ? ""
                          : (e.target.value as JobNoticeSort),
                    },
                    { resetPage: true },
                  )
                }
                sx={{ minWidth: { xs: "100%", sm: 190 } }}
              >
                {VACANCY_SORT_OPTIONS.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1}
              justifyContent="space-between"
              alignItems={{ sm: "center" }}
            >
              <Box
                ref={resultsHeadingRef}
                tabIndex={-1}
                role="status"
                aria-live="polite"
                sx={{ outline: "none" }}
              >
                <Typography variant="body2" color="text.secondary">
                  {loading
                    ? "Updating vacancies..."
                    : totalCount > 0
                      ? `Showing ${startIndex}–${endIndex} of ${totalCount} published ${totalCount === 1 ? "vacancy" : "vacancies"} · Sorted by ${formatSortLabel(activeSort)}`
                      : "0 vacancies shown"}
                </Typography>
              </Box>
              {hasActiveFilters ? (
                <Button
                  size="small"
                  variant="text"
                  onClick={resetAllFilters}
                  sx={{ alignSelf: { xs: "flex-start", sm: "center" } }}
                >
                  Reset all filters
                </Button>
              ) : null}
            </Stack>
          </Stack>
        </Paper>

        {loading && data ? (
          <Stack spacing={2} role="status" aria-live="polite" aria-label="Refreshing vacancies">
            <Skeleton variant="rectangular" height={120} />
            <Skeleton variant="rectangular" height={120} />
          </Stack>
        ) : null}

        {!loading && data && data.results.length === 0 ? (
          hasActiveFilters ? (
            <Paper
              variant="outlined"
              sx={{ p: 4, textAlign: "center" }}
              role="status"
              data-testid="jobs-no-match-state"
            >
              <Stack spacing={1.5} alignItems="center">
                <Typography component="h2" variant="h6" fontWeight={700}>
                  No matching vacancies found
                </Typography>
                <Typography color="text.secondary" maxWidth={520}>
                  No published vacancies match your current search or filter criteria. Try
                  broadening your keywords or resetting the active filters.
                </Typography>
                <Button variant="contained" size="small" onClick={resetAllFilters}>
                  Reset all filters
                </Button>
              </Stack>
            </Paper>
          ) : (
            <Alert severity="info" data-testid="jobs-empty-state">
              {queryState.view === "archive"
                ? "No closed or archived job vacancies are currently available for this Site."
                : "No open job vacancies are currently published for this Site."}
            </Alert>
          )
        ) : null}

        {!loading && data && data.results.length > 0 ? (
          <Box
            component="ul"
            aria-label="Published vacancies"
            sx={{
              listStyle: "none",
              p: 0,
              m: 0,
              display: "grid",
              gridTemplateColumns: "1fr",
              gap: 2,
            }}
          >
            {data.results.map((vacancy) => {
              const salaryLabel = formatPublicSalary(vacancy);
              const stateBadge = applicationStateChip(
                vacancy.application_status ?? vacancy.application_state,
              );
              const deadlineDisplay =
                vacancy.closes_at_display ??
                formatFallbackTimezoneDate(
                  vacancy.closes_at,
                  vacancy.effective_timezone ?? effectiveTimezone,
                );
              const detailHref = `/jobs/${encodeURIComponent(vacancy.slug)}`;
              return (
                <Box key={vacancy.id} component="li" sx={{ minWidth: 0 }}>
                  <Card
                    component="article"
                    variant="outlined"
                    data-testid={`public-vacancy-card-${vacancy.id}`}
                    sx={{
                      transition: "border-color 0.15s ease",
                      "&:focus-within": {
                        borderColor: "primary.main",
                      },
                    }}
                  >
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
                          {isAggregatedMain && vacancy.site_code ? (
                            <Chip
                              size="small"
                              label={`Site: ${vacancy.site_code}`}
                              variant="outlined"
                            />
                          ) : null}
                          {(vacancy.categories ?? []).map((cat) => (
                            <Chip
                              key={cat.id}
                              size="small"
                              label={cat.name}
                              color="primary"
                              variant="outlined"
                            />
                          ))}
                          <Chip
                            size="small"
                            label={formatEmploymentTypeLabel(vacancy.employment_type)}
                            variant="outlined"
                          />
                          {vacancy.workplace_mode ? (
                            <Chip size="small" label={vacancy.workplace_mode} variant="outlined" />
                          ) : null}
                          <Chip
                            size="small"
                            label={`Positions: ${vacancy.positions_count}`}
                            variant="outlined"
                          />
                          {vacancy.location ? (
                            <Chip size="small" label={vacancy.location} variant="outlined" />
                          ) : null}
                          {salaryLabel ? (
                            <Chip size="small" label={salaryLabel} variant="outlined" />
                          ) : null}
                        </Stack>

                        <Typography
                          component="h2"
                          variant="h5"
                          fontWeight={700}
                          sx={{ wordBreak: "break-word" }}
                        >
                          <Box
                            component={Link}
                            href={detailHref}
                            sx={{
                              color: "inherit",
                              textDecoration: "none",
                              "&:hover": { textDecoration: "underline" },
                              "&:focus-visible": {
                                outline: "2px solid",
                                outlineColor: "primary.main",
                                outlineOffset: "2px",
                                borderRadius: "2px",
                              },
                            }}
                          >
                            {vacancy.title}
                          </Box>
                        </Typography>

                        {vacancy.summary ? (
                          <Typography color="text.secondary">{vacancy.summary}</Typography>
                        ) : null}

                        <Stack
                          direction={{ xs: "column", sm: "row" }}
                          spacing={1.5}
                          justifyContent="space-between"
                          alignItems={{ xs: "flex-start", sm: "center" }}
                        >
                          {deadlineDisplay ? (
                            <Typography variant="body2" color="text.secondary">
                              <strong>Deadline:</strong> {deadlineDisplay}
                            </Typography>
                          ) : (
                            <span />
                          )}
                          <Button
                            component={Link}
                            href={detailHref}
                            variant="outlined"
                            size="small"
                            aria-label={`View vacancy details for ${vacancy.title}`}
                          >
                            View vacancy details
                          </Button>
                        </Stack>
                      </Stack>
                    </CardContent>
                  </Card>
                </Box>
              );
            })}
          </Box>
        ) : null}

        {!loading && totalPages > 1 ? (
          <Stack
            component="nav"
            aria-label="Vacancy pagination"
            direction={{ xs: "column", sm: "row" }}
            spacing={2}
            justifyContent="space-between"
            alignItems="center"
            sx={{ pt: 1 }}
          >
            <Typography variant="body2" color="text.secondary">
              Page {currentPage} of {totalPages}
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button
                variant="outlined"
                size="small"
                disabled={currentPage <= 1 && !data?.previous}
                onClick={() =>
                  updateQuery({ page: Math.max(1, currentPage - 1) }, { focusResults: true })
                }
              >
                Previous
              </Button>
              <Button
                variant="outlined"
                size="small"
                disabled={currentPage >= totalPages && !data?.next}
                onClick={() =>
                  updateQuery(
                    { page: Math.min(totalPages, currentPage + 1) },
                    { focusResults: true },
                  )
                }
              >
                Next
              </Button>
            </Stack>
          </Stack>
        ) : null}
      </Stack>
    </Container>
  );
}

function formatEmploymentCategoryLabel(value: string): string {
  return VACANCY_EMPLOYMENT_CATEGORIES.find((item) => item.value === value)?.label ?? value;
}

function formatWorkplaceModeLabel(value: string): string {
  return VACANCY_WORKPLACE_MODES.find((item) => item.value === value)?.label ?? value;
}

function formatExperienceLabel(
  level: string,
  minYears: number | null | undefined,
  maxYears: number | null | undefined,
): string | null {
  const levelLabel =
    level ? (VACANCY_EXPERIENCE_LEVELS.find((item) => item.value === level)?.label ?? level) : "";
  const yearsLabel =
    minYears != null && maxYears != null
      ? `${minYears}–${maxYears} years`
      : minYears != null
        ? `${minYears}+ years`
        : maxYears != null
          ? `Up to ${maxYears} years`
          : "";
  if (levelLabel && yearsLabel) return `${levelLabel} (${yearsLabel})`;
  return levelLabel || yearsLabel || null;
}

function buildJobPostingJsonLd(
  vacancy: PublicVacancyRecord,
  siteName: string,
  canShowExternalApply: boolean,
): string {
  const plainDesc = (vacancy.summary || vacancy.description || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const payload: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: vacancy.title,
    identifier: {
      "@type": "PropertyValue",
      name: siteName,
      value: vacancy.reference_number,
    },
    description: plainDesc,
    employmentType: vacancy.employment_type,
    hiringOrganization: {
      "@type": "Organization",
      name: vacancy.organization_name || siteName,
    },
  };
  if (vacancy.published_at) payload.datePosted = vacancy.published_at;
  if (vacancy.closes_at) payload.validThrough = vacancy.closes_at;
  if (vacancy.location) {
    payload.jobLocation = {
      "@type": "Place",
      address: { "@type": "PostalAddress", addressLocality: vacancy.location },
    };
  }
  if (canShowExternalApply && vacancy.cta?.external_url) {
    payload.directApply = false;
  }
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}

export function PublicJobNoticeDetailPage({
  slug,
  initialVacancy = null,
}: {
  slug: string;
  initialVacancy?: PublicVacancyRecord | null;
}) {
  const site = usePublicSiteBranding();
  const [vacancy, setVacancy] = useState<PublicVacancyRecord | null>(initialVacancy);
  const [loading, setLoading] = useState(!initialVacancy);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seededSlugRef = useRef<string | null>(initialVacancy ? slug : null);

  usePublicBreadcrumbTitle(vacancy?.title ?? null);

  useEffect(() => {
    if (seededSlugRef.current && seededSlugRef.current === slug) {
      seededSlugRef.current = null;
      return;
    }
    let active = true;
    setLoading(true);
    setNotFound(false);
    setError(null);
    void fetch(`/api/v1/site-context/jobs/${encodeURIComponent(slug)}/`, publicFetchInit())
      .then(async (response) => {
        if (!active) return;
        if (response.status === 404) {
          setNotFound(true);
          setVacancy(null);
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

  useEffect(() => {
    if (!vacancy || typeof document === "undefined") return;
    const siteLabel = site.displayName || site.name || "University of Gondar";
    const metaTitle =
      vacancy.seo?.meta_title ||
      (vacancy.reference_number
        ? `${vacancy.title} (${vacancy.reference_number}) | ${siteLabel}`
        : `${vacancy.title} | ${siteLabel}`);
    document.title = metaTitle;
    const metaDesc =
      vacancy.seo?.meta_description ||
      vacancy.summary ||
      `Official vacancy announcement from ${siteLabel}`;
    let descEl = document.querySelector('meta[name="description"]');
    if (!descEl) {
      descEl = document.createElement("meta");
      descEl.setAttribute("name", "description");
      document.head.appendChild(descEl);
    }
    descEl.setAttribute("content", metaDesc);
  }, [site.displayName, site.name, vacancy]);

  if (loading) {
    return (
      <Container maxWidth="md" sx={{ py: 5 }}>
        <Stack spacing={2} role="status" aria-live="polite" aria-busy="true" aria-label="Loading vacancy notice">
          <Skeleton variant="text" width={320} height={48} />
          <Skeleton variant="rectangular" height={180} />
          <Skeleton variant="rectangular" height={140} />
        </Stack>
      </Container>
    );
  }

  if (notFound || !vacancy) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Box component="section" aria-labelledby="vacancy-not-found-heading" data-testid="public-vacancy-not-found">
          <Typography id="vacancy-not-found-heading" component="h1" variant="h4" fontWeight={700} gutterBottom>
            Vacancy not found
          </Typography>
          <Typography color="text.secondary" gutterBottom>
            {error ?? "This vacancy notice is not currently published on this Site."}
          </Typography>
          <Button
            component={Link}
            href={site.jobNoticeBoard?.publicListPath ?? "/jobs"}
            variant="outlined"
            sx={{ mt: 2 }}
          >
            Back to Job Notice Board
          </Button>
        </Box>
      </Container>
    );
  }

  const salaryLabel = formatPublicSalary(vacancy);
  const experienceLabel = formatExperienceLabel(
    vacancy.experience_level,
    vacancy.experience_years_min,
    vacancy.experience_years_max,
  );
  const effectiveTimezone = vacancy.effective_timezone ?? "Africa/Addis_Ababa";
  const opensDisplay =
    vacancy.opens_at_display ?? formatFallbackTimezoneDate(vacancy.opens_at, effectiveTimezone);
  const closesDisplay =
    vacancy.closes_at_display ?? formatFallbackTimezoneDate(vacancy.closes_at, effectiveTimezone);
  const publishedDisplay = formatFallbackTimezoneDate(vacancy.published_at, effectiveTimezone);
  const derivedAppStatus = vacancy.application_status ?? vacancy.application_state;
  const stateBadge = applicationStateChip(derivedAppStatus);
  const isClosed = derivedAppStatus === "CLOSED";
  const isCancelled = derivedAppStatus === "CANCELLED";
  const isUpcoming = derivedAppStatus === "UPCOMING";
  const isArchived = vacancy.status === "ARCHIVED";
  const listHref = site.jobNoticeBoard?.publicListPath ?? "/jobs";
  const siteDisplayName = site.displayName || site.name || "University of Gondar";

  const canShowExternalApply = Boolean(
    !isClosed &&
      !isCancelled &&
      !isUpcoming &&
      !isArchived &&
      vacancy.cta?.apply_enabled &&
      isSafeExternalUrl(vacancy.cta.external_url),
  );
  const externalDomain = vacancy.cta?.destination_domain ?? vacancy.external_apply_domain ?? null;
  const jsonLd = buildJobPostingJsonLd(vacancy, siteDisplayName, canShowExternalApply);

  const overviewItems: Array<{ label: string; value: string }> = [
    { label: "Reference number", value: vacancy.reference_number },
    ...(vacancy.organization_name
      ? [{ label: "Hiring organization", value: vacancy.organization_name }]
      : []),
    { label: "Employment category", value: formatEmploymentCategoryLabel(vacancy.employment_category) },
    { label: "Employment type", value: formatEmploymentTypeLabel(vacancy.employment_type) },
    ...(vacancy.workplace_mode
      ? [{ label: "Workplace mode", value: formatWorkplaceModeLabel(vacancy.workplace_mode) }]
      : []),
    { label: "Positions", value: String(vacancy.positions_count) },
    ...(vacancy.location ? [{ label: "Location", value: vacancy.location }] : []),
    ...(experienceLabel ? [{ label: "Experience", value: experienceLabel }] : []),
    ...(salaryLabel ? [{ label: "Compensation", value: salaryLabel }] : []),
    ...(publishedDisplay ? [{ label: "Published", value: publishedDisplay }] : []),
  ];

  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, md: 5 } }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <Stack
        component="article"
        aria-labelledby="vacancy-detail-heading"
        data-testid="public-vacancy-detail"
        spacing={3}
      >
        <Paper
          variant="outlined"
          sx={{
            p: { xs: 2.5, sm: 3.5 },
            borderTop: "4px solid",
            borderTopColor: "primary.main",
          }}
          data-testid="public-vacancy-header"
        >
          <Stack spacing={2}>
            <Typography
              variant="overline"
              color="primary"
              fontWeight={700}
              sx={{ letterSpacing: "0.08em" }}
            >
              {siteDisplayName} · Official Vacancy Notice
            </Typography>
            <Typography
              id="vacancy-detail-heading"
              component="h1"
              variant="h3"
              fontWeight={800}
              sx={{ fontSize: { xs: "1.75rem", sm: "2.25rem", md: "2.75rem" }, wordBreak: "break-word" }}
            >
              {vacancy.title}
            </Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Chip size="small" label={`Ref: ${vacancy.reference_number}`} />
              {stateBadge ? (
                <Chip size="small" label={stateBadge.label} color={stateBadge.color} />
              ) : null}
              {isArchived ? <Chip size="small" label="Archived" variant="outlined" /> : null}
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
          </Stack>
        </Paper>

        <Paper
          variant="outlined"
          sx={{ p: { xs: 2, sm: 2.5 } }}
          component="section"
          aria-labelledby="vacancy-overview-heading"
          data-testid="public-vacancy-overview"
        >
          <Typography id="vacancy-overview-heading" component="h2" variant="h6" fontWeight={700} gutterBottom>
            Vacancy Details
          </Typography>
          <Box
            component="dl"
            sx={{
              m: 0,
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
              gap: 1.5,
            }}
          >
            {overviewItems.map((item) => (
              <Box key={item.label} sx={{ minWidth: 0 }}>
                <Typography component="dt" variant="caption" color="text.secondary" fontWeight={600}>
                  {item.label}
                </Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0, wordBreak: "break-word" }}>
                  {item.value}
                </Typography>
              </Box>
            ))}
          </Box>
        </Paper>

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
          <Button component={Link} href={listHref} variant="outlined">
            Back to Job Notice Board
          </Button>
        </Box>
      </Stack>
    </Container>
  );
}
