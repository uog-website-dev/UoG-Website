"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Link from "next/link";
import MenuItem from "@mui/material/MenuItem";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

type Organization = { id: number; code: string; name: string; type: string };
type ProgramDirectoryRecord = {
  stable_id: string;
  slug: string;
  code: string;
  title: string;
  summary: string;
  academic_level: string;
  degree_award: string;
  duration_unit: string;
  duration_value: number | null;
  study_modes: string[];
  organization: Organization;
};
type DirectoryOption = { id: number; code: string; name: string };
type ValueOption = { value: string; label: string };
type ProgramDirectoryResponse = {
  count: number;
  page: number;
  page_size: number;
  next: number | null;
  previous: number | null;
  results: ProgramDirectoryRecord[];
  filters: {
    colleges: DirectoryOption[];
    departments: DirectoryOption[];
    degree_levels: ValueOption[];
    study_modes: ValueOption[];
    sorts: ValueOption[];
  };
};
export type ProgramDetailRecord = ProgramDirectoryRecord & {
  description?: string;
  overview?: string;
  objectives?: string;
  admission_requirements?: string;
  graduation_requirements?: string;
  career_opportunities?: string;
  delivery_language?: string;
  curriculum?: {
    label: string;
    effective_academic_year: string;
    total_ects: string;
    current: boolean;
  } | null;
};

function isDirectoryResponse(value: unknown): value is ProgramDirectoryResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Array.isArray(row.results) && Boolean(row.filters);
}

function isProgramDetail(value: unknown): value is ProgramDetailRecord {
  return Boolean(
    value && typeof value === "object" && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).stable_id === "string"
    && typeof (value as Record<string, unknown>).title === "string",
  );
}

function selectedValue(params: URLSearchParams, name: string) {
  return params.get(name) ?? "";
}

function programDetailPath(basePath: string | undefined, stableId: string) {
  const base = (basePath || "/academics").replace(/\/+$/, "");
  return `${base}/programs/${encodeURIComponent(stableId)}`;
}

function programDuration(program: ProgramDirectoryRecord) {
  if (!program.duration_value || !program.duration_unit) return "";
  const unit = program.duration_unit.toLowerCase();
  return `${program.duration_value} ${unit}`;
}

function titleCase(value: string) {
  return value.toLowerCase().replace(/(^|_|\s)\w/g, (letter) => letter.toUpperCase()).replaceAll("_", " ");
}

export function PublicProgramsDirectoryPage() {
  const site = usePublicSiteBranding();
  const router = useRouter();
  const searchParams = useSearchParams();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterLoad = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const search = selectedValue(searchParams, "search");
  const college = selectedValue(searchParams, "college");
  const department = selectedValue(searchParams, "department");
  const degreeLevel = selectedValue(searchParams, "degree_level");
  const studyMode = selectedValue(searchParams, "study_mode");
  const sort = selectedValue(searchParams, "sort");
  const page = Math.max(1, Number.parseInt(selectedValue(searchParams, "page") || "1", 10) || 1);
  const pageSize = selectedValue(searchParams, "page_size");
  const identity = JSON.stringify([
    site.id, search, college, department, degreeLevel, studyMode, sort, page, pageSize, attempt,
  ]);
  const [draft, setDraft] = useState({
    search,
    college,
    department,
    degreeLevel,
    studyMode,
    sort,
  });
  const [view, setView] = useState<{
    key: string;
    phase: "loading" | "ready" | "disabled" | "error";
    data: ProgramDirectoryResponse | null;
    message: string;
  }>({key: "", phase: "loading", data: null, message: ""});
  const current = view.key === identity ? view : null;
  const loading = !current || current.phase === "loading";
  const data = current?.data ?? null;
  const listPath = site.courseCatalog?.publicListPath ?? "/academics";
  usePublicBreadcrumbTitle("Academic Programs");

  useEffect(() => {
    setDraft({search, college, department, degreeLevel, studyMode, sort});
  }, [search, college, department, degreeLevel, studyMode, sort]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setView({key: identity, phase: "loading", data: null, message: ""});

    async function load() {
      if (!site.modules.courseCatalog || site.id == null) {
        if (!cancelled) setView({key: identity, phase: "disabled", data: null, message: ""});
        return;
      }
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (college) params.set("college", college);
        if (department) params.set("department", department);
        if (degreeLevel) params.set("degree_level", degreeLevel);
        if (studyMode) params.set("study_mode", studyMode);
        if (sort) params.set("sort", sort);
        if (page > 1) params.set("page", String(page));
        if (pageSize) params.set("page_size", pageSize);
        const suffix = params.size ? `?${params}` : "";
        const response = await fetch(`/api/v1/site-context/course-catalog/${suffix}`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (response.status === 404) {
          if (!cancelled) setView({key: identity, phase: "disabled", data: null, message: ""});
          return;
        }
        if (!response.ok) throw new Error("Academic Programs are temporarily unavailable.");
        const body: unknown = await response.json();
        if (!isDirectoryResponse(body)) throw new Error("Academic Programs could not be loaded safely.");
        if (!cancelled) {
          setView({key: identity, phase: "ready", data: body, message: ""});
          if (focusAfterLoad.current) {
            focusAfterLoad.current = false;
            requestAnimationFrame(() => heading.current?.focus());
          }
        }
      } catch (error) {
        if (!cancelled) {
          setView({
            key: identity,
            phase: "error",
            data: null,
            message: error instanceof Error ? error.message : "Academic Programs are temporarily unavailable.",
          });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [identity, site.id, site.modules.courseCatalog, search, college, department, degreeLevel, studyMode, sort, page, pageSize]);

  const hasFilters = Boolean(search || college || department || degreeLevel || studyMode || sort);
  const totalPages = data ? Math.max(1, Math.ceil(data.count / data.page_size)) : 1;
  function navigate(next: Partial<typeof draft> & {page?: number; clear?: boolean}) {
    const params = new URLSearchParams();
    if (!next.clear) {
      const state = {...draft, ...next};
      if (state.search.trim()) params.set("search", state.search.trim());
      if (state.college) params.set("college", state.college);
      if (state.department) params.set("department", state.department);
      if (state.degreeLevel) params.set("degree_level", state.degreeLevel);
      if (state.studyMode) params.set("study_mode", state.studyMode);
      if (state.sort) params.set("sort", state.sort);
      if (pageSize && pageSize !== String(data?.page_size ?? 20)) params.set("page_size", pageSize);
      const nextPage = next.page ?? 1;
      if (nextPage > 1) params.set("page", String(nextPage));
    }
    focusAfterLoad.current = true;
    const query = params.toString();
    router.push(query ? `${listPath}?${query}` : listPath, {scroll: false});
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    navigate(draft);
  }

  return (
    <Box
      component="section"
      aria-labelledby="academic-programs-heading"
      aria-busy={loading}
      sx={{display: "flex", flexDirection: "column", gap: 3, width: "100%"}}
    >
      <Box>
        <Typography
          ref={heading}
          id="academic-programs-heading"
          component="h1"
          variant="h4"
          tabIndex={-1}
          sx={{fontWeight: 700}}
        >
          Academic Programs
        </Typography>
        <Typography color="text.secondary">
          Search published Programs across {site.displayName}.
        </Typography>
      </Box>

      <Box
        component="form"
        aria-label="Academic Programs filters"
        onSubmit={applyFilters}
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns: {xs: "1fr", sm: "1fr 1fr", lg: "2fr 1fr 1fr"},
          alignItems: "start",
        }}
      >
        <TextField
          label="Search Programs"
          value={draft.search}
          onChange={(event) => setDraft((currentDraft) => ({...currentDraft, search: event.target.value}))}
          placeholder="Program name or code"
          size="small"
          fullWidth
        />
        <TextField select label="College" value={draft.college} onChange={(event) =>
          setDraft((currentDraft) => ({...currentDraft, college: event.target.value, department: ""}))}
          size="small" fullWidth>
          <MenuItem value="">All Colleges</MenuItem>
          {(data?.filters.colleges ?? []).map((option) => (
            <MenuItem key={option.id} value={String(option.id)}>{option.name}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Department" value={draft.department} onChange={(event) =>
          setDraft((currentDraft) => ({...currentDraft, department: event.target.value}))}
          size="small" fullWidth>
          <MenuItem value="">All Departments</MenuItem>
          {(data?.filters.departments ?? []).map((option) => (
            <MenuItem
              key={option.id}
              value={String(option.id)}
            >
              {option.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField select label="Degree level" value={draft.degreeLevel} onChange={(event) =>
          setDraft((currentDraft) => ({...currentDraft, degreeLevel: event.target.value}))}
          size="small" fullWidth>
          <MenuItem value="">All degree levels</MenuItem>
          {(data?.filters.degree_levels ?? []).map((option) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Study mode" value={draft.studyMode} onChange={(event) =>
          setDraft((currentDraft) => ({...currentDraft, studyMode: event.target.value}))}
          size="small" fullWidth>
          <MenuItem value="">All study modes</MenuItem>
          {(data?.filters.study_modes ?? []).map((option) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Sort Programs" value={draft.sort || "TITLE_ASC"} onChange={(event) =>
          setDraft((currentDraft) => ({...currentDraft, sort: event.target.value}))}
          size="small" fullWidth>
          {(data?.filters.sorts ?? []).map((option) => (
            <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
          ))}
        </TextField>
        <Box sx={{display: "flex", gap: 1, flexWrap: "wrap", gridColumn: {xs: "1", lg: "1 / -1"}}}>
          <Button type="submit" variant="contained">Apply filters</Button>
          {hasFilters ? <Button type="button" onClick={() => navigate({clear: true})}>Clear filters</Button> : null}
        </Box>
      </Box>

      {loading ? (
        <Box
          aria-hidden
          sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: {xs: "1fr", md: "repeat(2, minmax(0, 1fr))"},
          }}
        >
          <Typography role="status" sx={{gridColumn: "1 / -1"}}>Loading academic Programs…</Typography>
          {[0, 1, 2, 3].map((item) => <Skeleton key={item} variant="rounded" height={180} />)}
        </Box>
      ) : null}
      {current?.phase === "disabled" ? (
        <Typography role="status">Academic Programs are not available on this Site.</Typography>
      ) : null}
      {current?.phase === "error" ? (
        <Alert severity="error" action={
          <Button color="inherit" onClick={() => {focusAfterLoad.current = true; setAttempt((value) => value + 1);}}>
            Try again
          </Button>
        }>
          {current.message}
        </Alert>
      ) : null}

      {current?.phase === "ready" && data ? (
        <>
          {data.count === 0 ? (
            <Typography role="status">
              {hasFilters
                ? "No Programs match these filters. Clear filters or try a different search."
                : "No published academic Programs are available."}
            </Typography>
          ) : (
            <Box
              component="ul"
              aria-label="Academic Programs"
              sx={{
                display: "grid",
                gridTemplateColumns: {xs: "1fr", md: "repeat(2, minmax(0, 1fr))"},
                gap: 2,
                listStyle: "none",
                p: 0,
                m: 0,
              }}
            >
              {data.results.map((program) => (
                <Card component="li" key={program.stable_id} variant="outlined" sx={{minWidth: 0, height: "100%"}}>
                  <CardContent sx={{display: "flex", flexDirection: "column", gap: 1, height: "100%"}}>
                    <Typography component="h2" variant="h6">
                      <Link
                        href={programDetailPath(site.courseCatalog?.publicDetailPath, program.stable_id)}
                        style={{color: "inherit", textDecoration: "none"}}
                      >
                        {program.title}
                      </Link>
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {program.code} · {titleCase(program.academic_level)}
                      {program.degree_award ? ` · ${program.degree_award}` : ""}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {[programDuration(program), ...program.study_modes.map(titleCase)].filter(Boolean).join(" · ")}
                    </Typography>
                    <Typography variant="body2">Owned by {program.organization.name}</Typography>
                    {program.summary ? <Typography sx={{mt: 0.5}}>{program.summary}</Typography> : null}
                  </CardContent>
                </Card>
              ))}
            </Box>
          )}

          {data.count > 0 ? (
            <Box
              component="nav"
              aria-label="Academic Programs pagination"
              sx={{display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap"}}
            >
              <Button disabled={!data.previous} onClick={() => navigate({page: page - 1})}>Previous page</Button>
              <Typography role="status">Page {page} of {totalPages} · {data.count} Programs</Typography>
              <Button disabled={!data.next} onClick={() => navigate({page: page + 1})}>Next page</Button>
            </Box>
          ) : null}
        </>
      ) : null}
    </Box>
  );
}

export function PublicProgramDetailPage({
  stableId,
  initialProgram = null,
}: {
  stableId: string;
  initialProgram?: ProgramDetailRecord | null;
}) {
  const site = usePublicSiteBranding();
  const [program, setProgram] = useState<ProgramDetailRecord | null>(initialProgram);
  const [phase, setPhase] = useState<"loading" | "ready" | "disabled" | "missing" | "error">(
    initialProgram ? "ready" : "loading",
  );
  const [message, setMessage] = useState("");
  usePublicBreadcrumbTitle(program?.title ?? "Academic Program");

  useEffect(() => {
    if (initialProgram) return;
    const controller = new AbortController();
    let cancelled = false;
    async function load() {
      if (!site.modules.courseCatalog || site.id == null) {
        if (!cancelled) setPhase("disabled");
        return;
      }
      try {
        const response = await fetch(
          `/api/v1/site-context/course-catalog/programs/${encodeURIComponent(stableId)}/`,
          {...publicFetchInit(), signal: controller.signal},
        );
        if (response.status === 404) {
          if (!cancelled) setPhase("missing");
          return;
        }
        if (!response.ok) throw new Error("This Program is temporarily unavailable.");
        const body: unknown = await response.json();
        if (!isProgramDetail(body) || body.stable_id !== stableId) {
          throw new Error("Program details could not be loaded safely.");
        }
        if (!cancelled) {
          setProgram(body);
          setPhase("ready");
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(error instanceof Error ? error.message : "This Program is temporarily unavailable.");
          setPhase("error");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [initialProgram, site, stableId]);

  const listPath = site.courseCatalog?.publicListPath ?? "/academics";
  if (phase === "disabled") return <Typography role="status">Academic Programs are not available on this Site.</Typography>;
  if (phase === "missing") return <Typography role="status">Program not found.</Typography>;
  if (phase === "error") return <Alert severity="error" role="alert">{message}</Alert>;
  if (phase === "loading" || !program) return <Typography role="status">Loading Program details…</Typography>;

  return (
    <Stack component="article" spacing={2} aria-labelledby="program-detail-title">
      <Typography component="h1" id="program-detail-title" variant="h4" sx={{fontWeight: 700}}>
        {program.title}
      </Typography>
      <Typography color="text.secondary">
        {program.code} · {titleCase(program.academic_level)}
        {program.degree_award ? ` · ${program.degree_award}` : ""}
      </Typography>
      <Typography color="text.secondary">
        {[programDuration(program), ...program.study_modes.map(titleCase)].filter(Boolean).join(" · ")}
      </Typography>
      {program.organization ? <Typography>Owned by {program.organization.name}</Typography> : null}
      {program.summary ? <Typography>{program.summary}</Typography> : null}
      {program.overview ? <Typography>{program.overview}</Typography> : null}
      {program.curriculum ? (
        <Box>
          <Typography component="h2" variant="h6">Current curriculum</Typography>
          <Typography>
            {program.curriculum.label} · Effective {program.curriculum.effective_academic_year}
            {program.curriculum.total_ects ? ` · ${program.curriculum.total_ects} ECTS` : ""}
          </Typography>
        </Box>
      ) : null}
      <Box>
        <Button component={Link} href={listPath} variant="outlined">Back to Academic Programs</Button>
      </Box>
    </Stack>
  );
}
