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
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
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
  learning_outcomes?: Array<string | {id?: string; text?: string; title?: string; description?: string}>;
  admission_requirements?: string;
  graduation_requirements?: string;
  career_opportunities?: string;
  delivery_language?: string;
  admission_notes?: string;
  academic_contact?: Record<string, string>;
  contacts?: Array<Record<string, string>>;
  resources?: Array<{id: string; title: string; description: string; resource_type: string; visibility: string; available: boolean; download_url: string | null; preview_url: string | null; can_preview_inline: boolean; file_type: string | null}>;
  curriculum?: {
    stable_id: string;
    version: number;
    label: string;
    effective_academic_year: string;
    required_total_ects: string;
    core_ects: string;
    required_elective_ects: string;
    available_elective_ects: string;
    current: boolean;
    years: Array<{title: string; position: number; required_total_ects: string; terms: Array<{title: string; position: number; required_total_ects: string; elective_groups: Array<{name: string; required_selection_count: number | null; required_ects: string | null}>; assignments: Array<{code: string; title: string; slug: string; canonical_url: string; ects: string | null; classification: string; elective_group: string | null}>}>}>;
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
  const rawLetter = selectedValue(searchParams, "letter").toUpperCase();
  const letter = rawLetter === "ALL" ? "" : rawLetter;
  const page = Math.max(1, Number.parseInt(selectedValue(searchParams, "page") || "1", 10) || 1);
  const pageSize = selectedValue(searchParams, "page_size");
  const identity = JSON.stringify([
    site.id, search, college, department, degreeLevel, studyMode, sort, letter, page, pageSize, attempt,
  ]);
  const [draft, setDraft] = useState({
    search,
    college,
    department,
    degreeLevel,
    studyMode,
    sort,
    letter,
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
    setDraft({search, college, department, degreeLevel, studyMode, sort, letter});
  }, [search, college, department, degreeLevel, studyMode, sort, letter]);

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
        if (letter) params.set("letter", letter);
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
  }, [identity, site.id, site.modules.courseCatalog, search, college, department, degreeLevel, studyMode, sort, letter, page, pageSize]);

  const hasFilters = Boolean(search || college || department || degreeLevel || studyMode || sort || letter);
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
      if (state.letter) params.set("letter", state.letter);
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
        <Button component={Link} href="/academics/courses" sx={{mt: 1}}>Browse Courses</Button>
      </Box>

      <Box role="group" aria-label="Browse Programs by first letter" sx={{display: "flex", flexWrap: "wrap", gap: 0.5}}>
        <Button size="small" aria-pressed={!letter} variant={!letter ? "contained" : "outlined"} onClick={() => navigate({...draft, letter: ""})}>All</Button>
        {Array.from({length: 26}, (_, index) => String.fromCharCode(65 + index)).map((item) => (
          <Button key={item} size="small" aria-pressed={letter === item} variant={letter === item ? "contained" : "outlined"} onClick={() => navigate({...draft, letter: item})}>{item}</Button>
        ))}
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

type Curriculum = NonNullable<ProgramDetailRecord["curriculum"]>;

export function PublicProgramDetailPage({
  stableId,
  initialProgram = null,
}: {
  stableId: string;
  initialProgram?: ProgramDetailRecord | null;
}) {
  const site = usePublicSiteBranding();
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedVersion = searchParams.get("curriculum") ?? "";
  const [program, setProgram] = useState<ProgramDetailRecord | null>(initialProgram);
  const [curriculum, setCurriculum] = useState<Curriculum | null>(initialProgram?.curriculum ?? null);
  const [versions, setVersions] = useState<Curriculum[]>([]);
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
        const response = await fetch(`/api/v1/site-context/course-catalog/programs/${encodeURIComponent(stableId)}/`, {...publicFetchInit(), signal: controller.signal});
        if (response.status === 404) { if (!cancelled) setPhase("missing"); return; }
        if (!response.ok) throw new Error("This Program is temporarily unavailable.");
        const body: unknown = await response.json();
        if (!isProgramDetail(body) || body.stable_id !== stableId) throw new Error("Program details could not be loaded safely.");
        if (!cancelled) { setProgram(body); setCurriculum(body.curriculum ?? null); setPhase("ready"); }
      } catch (error) {
        if (!cancelled) { setMessage(error instanceof Error ? error.message : "This Program is temporarily unavailable."); setPhase("error"); }
      }
    }
    void load();
    return () => { cancelled = true; controller.abort(); };
  }, [initialProgram, site.id, site.modules.courseCatalog, stableId]);

  useEffect(() => {
    if (!program || !site.modules.courseCatalog) return;
    const controller = new AbortController();
    let cancelled = false;
    async function loadVersions() {
      try {
        const base = `/api/v1/site-context/course-catalog/programs/${encodeURIComponent(stableId)}/curricula/`;
        const response = await fetch(base, {...publicFetchInit(), signal: controller.signal});
        if (!response.ok) return;
        const body = await response.json() as {results?: Curriculum[]};
        if (!cancelled && Array.isArray(body.results)) setVersions(body.results);
      } catch { /* The current published curriculum remains usable. */ }
    }
    void loadVersions();
    return () => { cancelled = true; controller.abort(); };
  }, [program, site.modules.courseCatalog, stableId]);

  useEffect(() => {
    if (!selectedVersion || !program) {
      if (!selectedVersion) setCurriculum(program?.curriculum ?? null);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    async function loadVersion() {
      try {
        const response = await fetch(`/api/v1/site-context/course-catalog/programs/${encodeURIComponent(stableId)}/curricula/${encodeURIComponent(selectedVersion)}/`, {...publicFetchInit(), signal: controller.signal});
        if (!response.ok) throw new Error("That published curriculum version is unavailable.");
        const body = await response.json() as Curriculum;
        if (!cancelled) setCurriculum(body);
      } catch (error) {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "Curriculum is temporarily unavailable.");
      }
    }
    void loadVersion();
    return () => { cancelled = true; controller.abort(); };
  }, [program, selectedVersion, stableId]);

  const listPath = site.courseCatalog?.publicListPath ?? "/academics";
  if (phase === "disabled") return <Typography role="status">Academic Programs are not available on this Site.</Typography>;
  if (phase === "missing") return <Typography role="status">Program not found.</Typography>;
  if (phase === "error") return <Alert severity="error" role="alert">{message}</Alert>;
  if (phase === "loading" || !program) return <Typography role="status">Loading Program details?</Typography>;

  const section = (title: string, value?: string | null) => value?.trim() ? (
    <Box component="section" aria-label={title} key={title}>
      <Typography component="h2" variant="h6">{title}</Typography>
      <Box component="div" sx={{"& p": {my: 1}, "& ul, & ol": {pl: 3}}} dangerouslySetInnerHTML={{__html: value}} />
    </Box>
  ) : null;

  return (
    <Stack component="article" spacing={2.5} aria-labelledby="program-detail-title">
      <Box component="nav" aria-label="Breadcrumbs"><Link href={listPath}>Academic Programs</Link><Typography component="span" aria-current="page"> / {program.title}</Typography></Box>
      <Box>
        <Typography component="h1" id="program-detail-title" variant="h4" sx={{fontWeight: 700}}>{program.title}</Typography>
        <Typography color="text.secondary">{program.code} ? {titleCase(program.academic_level)}{program.degree_award ? ` ? ${program.degree_award}` : ""}</Typography>
        <Typography color="text.secondary">{[programDuration(program), ...program.study_modes.map(titleCase), program.delivery_language].filter(Boolean).join(" ? ")}</Typography>
        <Typography>Owned by {program.organization.name}</Typography>
      </Box>
      {message ? <Alert severity="warning" role="status">{message}</Alert> : null}
      {section("Overview", program.overview)}
      {!program.overview && program.description ? <Box component="section" aria-label="Overview"><Typography component="h2" variant="h6">Overview</Typography><Typography sx={{whiteSpace: "pre-line"}}>{program.description}</Typography></Box> : null}
      {!program.overview && !program.description && program.summary ? <Box component="section" aria-label="Overview"><Typography component="h2" variant="h6">Overview</Typography><Typography>{program.summary}</Typography></Box> : null}
      {section("Objectives", program.objectives)}
      {program.learning_outcomes?.length ? <Box component="section" aria-label="Learning outcomes"><Typography component="h2" variant="h6">Learning outcomes</Typography><Box component="ul">{program.learning_outcomes.map((outcome, i) => <Box component="li" key={typeof outcome === "string" ? `${i}-${outcome}` : outcome.id ?? i}>{typeof outcome === "string" ? outcome : outcome.text ? <span dangerouslySetInnerHTML={{__html: outcome.text}} /> : `${outcome.title ?? ""}${outcome.title && outcome.description ? ": " : ""}${outcome.description ?? ""}`}</Box>)}</Box></Box> : null}
      {section("Admission requirements", program.admission_requirements)}
      {section("Admission notes", program.admission_notes)}
      {section("Graduation requirements", program.graduation_requirements)}
      {section("Career opportunities", program.career_opportunities)}
      {((program.academic_contact && Object.values(program.academic_contact).some((x) => String(x).trim())) || program.contacts?.length) ? <Box component="section" aria-label="Academic contact"><Typography component="h2" variant="h6">Contacts</Typography>{program.academic_contact ? Object.entries(program.academic_contact).filter(([, value]) => String(value).trim()).map(([key, value]) => <Typography key={key}>{titleCase(key)}: {String(value)}</Typography>) : null}{program.contacts?.map((contact, index) => <Box key={contact.id ?? index}>{Object.entries(contact).filter(([, value]) => String(value).trim()).map(([key, value]) => <Typography key={key}>{titleCase(key)}: {String(value)}</Typography>)}</Box>)}</Box> : null}
      {program.resources?.length ? <Box component="section" aria-label="Approved documents"><Typography component="h2" variant="h6">Approved documents</Typography><Stack component="ul" spacing={1} sx={{pl: 3}}>{program.resources.map((resource) => <li key={resource.id}><Typography component="span">{resource.title}{resource.description ? ` ? ${resource.description}` : ""}</Typography>{resource.available && resource.download_url ? <> ? <Link href={resource.download_url}>{resource.can_preview_inline ? "View PDF" : "Download"}</Link></> : <Typography component="span" color="text.secondary"> (currently unavailable)</Typography>}</li>)}</Stack></Box> : null}
      {curriculum ? <Box component="section" aria-label="Curriculum" sx={{display: "grid", gap: 2}}>
        <Box><Typography component="h2" variant="h5">Curriculum</Typography><Typography>{curriculum.label} ? Effective academic year {curriculum.effective_academic_year}{curriculum.current ? " ? Current" : " ? Historical"}</Typography></Box>
        {versions.length > 1 ? <TextField select label="Curriculum version" value={selectedVersion || curriculum.stable_id} onChange={(event) => { const params = new URLSearchParams(searchParams.toString()); params.set("curriculum", event.target.value); router.push(`?${params.toString()}`, {scroll: false}); }} size="small" sx={{maxWidth: 420}}>{versions.map((version) => <MenuItem key={version.stable_id} value={version.stable_id}>{version.label} ? {version.effective_academic_year}{version.current ? " (Current)" : ""}</MenuItem>)}</TextField> : null}
        <Typography aria-label="Required credit total">Required total: {curriculum.required_total_ects} ECTS (core {curriculum.core_ects} + required electives {curriculum.required_elective_ects}); available elective options: {curriculum.available_elective_ects} ECTS.</Typography>
        {curriculum.years.map((year) => <Box key={`${year.position}-${year.title}`} component="section" aria-label={year.title}><Typography component="h3" variant="h6">{year.title} ? Required {year.required_total_ects} ECTS</Typography>{year.terms.map((term) => <Box key={`${term.position}-${term.title}`} sx={{mb: 2}}><Typography component="h4" variant="subtitle1">{term.title} ? Required {term.required_total_ects} ECTS</Typography>{term.elective_groups.map((group) => <Typography key={group.name} component="p" variant="body2"><strong>{group.name} elective:</strong> choose {group.required_selection_count ?? "the required"} option(s){group.required_ects ? ` for ${group.required_ects} ECTS` : ""}.</Typography>)}<TableContainer sx={{overflowX: "auto"}}><Table size="small" aria-label={`${year.title} ${term.title} Courses`}><TableHead><TableRow><TableCell>Course code</TableCell><TableCell>Course title</TableCell><TableCell>ECTS</TableCell><TableCell>Requirement</TableCell></TableRow></TableHead><TableBody>{term.assignments.map((course, index) => <TableRow key={`${course.code}-${index}`}><TableCell>{course.code}</TableCell><TableCell><Link href={course.canonical_url || `/academics/courses/${encodeURIComponent(course.slug)}`}>{course.title}</Link></TableCell><TableCell>{course.ects ?? "?"}</TableCell><TableCell>{course.classification === "ELECTIVE" ? `Elective${course.elective_group ? ` ? ${course.elective_group}` : ""}` : "Core"}</TableCell></TableRow>)}</TableBody></Table></TableContainer></Box>)}</Box>)}
      </Box> : null}
      <Button component={Link} href={listPath} variant="outlined" sx={{alignSelf: "start"}}>Back to Academic Programs</Button>
    </Stack>
  );
}


type PublicCourseDetail = {
  stable_id: string;
  slug: string;
  code: string;
  title: string;
  description?: string;
  syllabus?: string;
  learning_outcomes?: Array<{id?: string; text?: string}>;
  contact_hours?: Record<string, number>;
  owner?: Organization;
  relationships?: Array<{kind: "PREREQUISITE" | "COREQUISITE"; course: {stable_id: string; code: string; title: string; slug: string; canonical_url: string}}>;
  program_associations?: Array<{
    program: {stable_id: string; code: string; title: string; slug: string; canonical_url: string; organization: string};
    curriculum: {stable_id: string; version: number; label: string; effective_academic_year: string; current: boolean};
    ects: string | null;
    classification: "CORE" | "ELECTIVE";
    term: string;
    year: string;
  }>;
  resources?: Array<{id: string; title: string; description?: string; resource_type: string; visibility: string; available: boolean; download_url: string | null; preview_url: string | null; can_preview_inline: boolean; file_type: string | null}>;
  canonical_url?: string;
};

export function PublicCourseDetailPage({slug}: {slug: string}) {
  const site = usePublicSiteBranding();
  const [course, setCourse] = useState<PublicCourseDetail | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  usePublicBreadcrumbTitle(course?.title ?? "Course");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/v1/site-context/course-catalog/courses/${encodeURIComponent(slug)}/`, {...publicFetchInit(), signal: controller.signal})
      .then(async (response) => {
        if (response.status === 404) { setStatus("missing"); return null; }
        if (!response.ok) throw new Error("Course details are temporarily unavailable.");
        return response.json();
      })
      .then((body) => {
        if (body) {
          if (typeof body.stable_id !== "string" || body.slug !== slug || typeof body.title !== "string") throw new Error("Course details could not be loaded safely.");
          setCourse(body as PublicCourseDetail);
          setStatus("ready");
        }
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [site.id, site.modules.courseCatalog, slug]);

  if (status === "loading") return <Typography role="status">Loading Course details...</Typography>;
  if (status === "missing") return <Typography role="status">Course not found.</Typography>;
  if (status === "error" || !course) return <Alert severity="error">Course details are temporarily unavailable.</Alert>;
  const listPath = site.courseCatalog?.publicListPath ?? "/academics";
  const hours = Object.entries(course.contact_hours ?? {}).filter(([, value]) => Number(value) > 0);
  const prerequisites = (course.relationships ?? []).filter((row) => row.kind === "PREREQUISITE");
  const corequisites = (course.relationships ?? []).filter((row) => row.kind === "COREQUISITE");
  return <Stack component="article" spacing={2.5} aria-labelledby="course-detail-title">
    <Box component="nav" aria-label="Breadcrumbs"><Link href={listPath}>Academic Programs</Link><Typography component="span"> / </Typography><Link href="/academics/courses">Courses</Link><Typography component="span" aria-current="page"> / {course.title}</Typography></Box>
    <Box>
      <Typography component="h1" id="course-detail-title" variant="h4" sx={{fontWeight: 700}}>{course.title}</Typography>
      <Typography color="text.secondary">{course.code}</Typography>
      {course.owner ? <Typography>Owned by {course.owner.name} ({course.owner.type.toLowerCase()})</Typography> : null}
    </Box>
    {course.description ? <Box component="section" aria-label="Description"><Typography component="h2" variant="h6">Description</Typography><Typography sx={{whiteSpace: "pre-line"}}>{course.description}</Typography></Box> : null}
    {course.learning_outcomes?.length ? <Box component="section" aria-label="Learning outcomes"><Typography component="h2" variant="h6">Learning outcomes</Typography><Box component="ul">{course.learning_outcomes.map((outcome, index) => <Box component="li" key={outcome.id ?? index}>{outcome.text ? <span dangerouslySetInnerHTML={{__html: outcome.text}} /> : null}</Box>)}</Box></Box> : null}
    {course.syllabus ? <Box component="section" aria-label="Syllabus"><Typography component="h2" variant="h6">Syllabus</Typography><Box component="div" sx={{"& p": {my: 1}, "& ul, & ol": {pl: 3}}} dangerouslySetInnerHTML={{__html: course.syllabus}} /></Box> : null}
    {hours.length ? <Box component="section" aria-label="Contact hours"><Typography component="h2" variant="h6">Contact hours</Typography><Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>{hours.map(([kind, value]) => <Typography key={kind}>{titleCase(kind)}: {value}</Typography>)}</Stack></Box> : null}
    {prerequisites.length ? <Box component="section" aria-label="Prerequisites"><Typography component="h2" variant="h6">Prerequisites</Typography><Box component="ul">{prerequisites.map((row) => <li key={row.course.stable_id}><Link href={row.course.canonical_url}>{row.course.code} - {row.course.title}</Link></li>)}</Box></Box> : null}
    {corequisites.length ? <Box component="section" aria-label="Corequisites"><Typography component="h2" variant="h6">Corequisites</Typography><Box component="ul">{corequisites.map((row) => <li key={row.course.stable_id}><Link href={row.course.canonical_url}>{row.course.code} - {row.course.title}</Link></li>)}</Box></Box> : null}
    {course.program_associations?.length ? <Box component="section" aria-label="Programs using this Course" sx={{display: "grid", gap: 1}}><Typography component="h2" variant="h6">Programs using this Course</Typography><TableContainer sx={{overflowX: "auto"}}><Table size="small" aria-label="Course Program associations"><TableHead><TableRow><TableCell>Program</TableCell><TableCell>Curriculum</TableCell><TableCell>Effective year</TableCell><TableCell>Year / semester</TableCell><TableCell>ECTS</TableCell><TableCell>Classification</TableCell></TableRow></TableHead><TableBody>{course.program_associations.map((row, index) => <TableRow key={`${row.program.stable_id}-${row.curriculum.stable_id}-${index}`}><TableCell><Link href={row.program.canonical_url}>{row.program.code} - {row.program.title}</Link><Typography variant="caption" display="block">{row.program.organization}</Typography></TableCell><TableCell>{row.curriculum.label}{row.curriculum.current ? " (Current)" : " (Historical)"}</TableCell><TableCell>{row.curriculum.effective_academic_year}</TableCell><TableCell>{[row.year, row.term].filter(Boolean).join(" / ") || "--"}</TableCell><TableCell>{row.ects ?? "--"}</TableCell><TableCell>{row.classification === "CORE" ? "Core" : "Elective"}</TableCell></TableRow>)}</TableBody></Table></TableContainer></Box> : null}
    {course.resources?.length ? <Box component="section" aria-label="Approved documents"><Typography component="h2" variant="h6">Approved documents</Typography><Stack component="ul" spacing={1} sx={{pl: 3}}>{course.resources.map((resource) => <li key={resource.id}><Typography component="span">{resource.title}{resource.description ? ` - ${resource.description}` : ""}</Typography>{resource.available && resource.download_url ? <> - <Link href={resource.preview_url ?? resource.download_url}>{resource.visibility === "LOGIN_REQUIRED" ? "Sign in to view" : resource.can_preview_inline ? "View PDF" : "Download"}</Link></> : <Typography component="span" color="text.secondary"> (currently unavailable)</Typography>}</li>)}</Stack></Box> : null}
    <Button component={Link} href="/academics/courses" variant="outlined" sx={{alignSelf: "start"}}>Back to Courses</Button>
  </Stack>;
}
