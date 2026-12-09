"use client";

import {useEffect, useState} from "react";
import {useRouter, useSearchParams} from "next/navigation";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Link from "next/link";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {publicFetchInit, usePublicSiteBranding} from "@uog/ui";
import {usePublicBreadcrumbTitle} from "@/public-menus";

type CourseRow = {
  stable_id: string; code: string; title: string; summary: string; slug: string;
  canonical_url: string; is_owned: boolean; is_used_in_published_program: boolean;
  visibility_reason: "OWNED" | "USED_IN_PROGRAM" | "OWNED_AND_USED";
  owner: {id: number; code: string; name: string; type: string};
  programs: Array<{stable_id: string; code: string; title: string; canonical_url: string; department: string; classifications: string[]}>;
};
type Option = {id: number; code: string; name: string};
type ProgramOption = {stable_id: string; code: string; title: string};
type Directory = {
  count: number; page: number; page_size: number; next: number | null; previous: number | null;
  results: CourseRow[];
  filters: {departments: Option[]; programs: ProgramOption[]; classifications: Array<{value: string; label: string}>; sorts: Array<{value: string; label: string}>};
};

function isDirectory(value: unknown): value is Directory {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Array.isArray(row.results) && Boolean(row.filters);
}

export function PublicCoursesDirectoryPage() {
  const site = usePublicSiteBranding();
  const router = useRouter();
  const searchParams = useSearchParams();
  const search = searchParams.get("search") ?? "";
  const code = searchParams.get("code") ?? "";
  const rawLetter = searchParams.get("letter")?.toUpperCase() ?? "";
  const letter = rawLetter === "ALL" ? "" : rawLetter;
  const department = searchParams.get("department") ?? "";
  const program = searchParams.get("program") ?? "";
  const classification = searchParams.get("classification") ?? "";
  const sort = searchParams.get("sort") ?? "CODE_ASC";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const pageSize = searchParams.get("page_size") ?? "";
  const identity = JSON.stringify([site.id, search, code, letter, department, program, classification, sort, page, pageSize]);
  const [draft, setDraft] = useState({search, code, letter, department, program, classification, sort});
  const [view, setView] = useState<{key: string; phase: "loading" | "ready" | "disabled" | "error"; data: Directory | null; message: string}>({key: "", phase: "loading", data: null, message: ""});
  const current = view.key === identity ? view : null;
  const data = current?.data ?? null;
  const loading = !current || current.phase === "loading";
  const coursePath = "/academics/courses";
  const programPath = site.courseCatalog?.publicListPath ?? "/academics";
  usePublicBreadcrumbTitle("Courses");

  useEffect(() => setDraft({search, code, letter, department, program, classification, sort}), [search, code, letter, department, program, classification, sort]);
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
        if (code.trim()) params.set("code", code.trim());
        if (letter) params.set("letter", letter);
        if (department) params.set("department", department);
        if (program) params.set("program", program);
        if (classification) params.set("classification", classification);
        if (sort) params.set("sort", sort);
        if (page > 1) params.set("page", String(page));
        if (pageSize) params.set("page_size", pageSize);
        const response = await fetch(`/api/v1/site-context/course-catalog/courses/${params.size ? `?${params}` : ""}`, {...publicFetchInit(), signal: controller.signal});
        if (response.status === 404) { if (!cancelled) setView({key: identity, phase: "disabled", data: null, message: ""}); return; }
        if (!response.ok) throw new Error("Courses are temporarily unavailable.");
        const body: unknown = await response.json();
        if (!isDirectory(body)) throw new Error("Courses could not be loaded safely.");
        if (!cancelled) setView({key: identity, phase: "ready", data: body, message: ""});
      } catch (error) {
        if (!cancelled) setView({key: identity, phase: "error", data: null, message: error instanceof Error ? error.message : "Courses are temporarily unavailable."});
      }
    }
    void load();
    return () => { cancelled = true; controller.abort(); };
  }, [identity, site.id, site.modules.courseCatalog, search, code, letter, department, program, classification, sort, page, pageSize]);

  function navigate(values: Partial<typeof draft> & {page?: number; clear?: boolean}) {
    const params = new URLSearchParams();
    if (!values.clear) {
      const state = {...draft, ...values};
      if (state.search.trim()) params.set("search", state.search.trim());
      if (state.code.trim()) params.set("code", state.code.trim());
      if (state.letter) params.set("letter", state.letter);
      if (state.department) params.set("department", state.department);
      if (state.program) params.set("program", state.program);
      if (state.classification) params.set("classification", state.classification);
      if (state.sort) params.set("sort", state.sort);
      if (pageSize && pageSize !== String(data?.page_size ?? 20)) params.set("page_size", pageSize);
      if ((values.page ?? 1) > 1) params.set("page", String(values.page));
    }
    router.push(params.size ? `${coursePath}?${params}` : coursePath, {scroll: false});
  }

  return <Box component="section" aria-labelledby="courses-heading" aria-busy={loading} sx={{display: "grid", gap: 3}}>
    <Box><Typography component="h1" id="courses-heading" variant="h4" sx={{fontWeight: 700}}>Courses</Typography><Typography color="text.secondary">Published Courses owned by {site.displayName} or used in its eligible published Programs.</Typography><Button component={Link} href={programPath} sx={{mt: 1}}>Browse Programs</Button></Box>
    <Box role="group" aria-label="Browse Courses by first letter" sx={{display: "flex", flexWrap: "wrap", gap: 0.5}}>
      <Button size="small" aria-pressed={!letter} variant={!letter ? "contained" : "outlined"} onClick={() => navigate({...draft, letter: ""})}>All</Button>
      {Array.from({length: 26}, (_, index) => String.fromCharCode(65 + index)).map((item) => <Button key={item} size="small" aria-pressed={letter === item} variant={letter === item ? "contained" : "outlined"} onClick={() => navigate({...draft, letter: item})}>{item}</Button>)}
    </Box>
    <Box component="form" aria-label="Course filters" onSubmit={(event) => {event.preventDefault(); navigate(draft);}} sx={{display: "grid", gap: 2, gridTemplateColumns: {xs: "1fr", sm: "1fr 1fr", lg: "2fr 1fr 1fr 1fr"}, alignItems: "start"}}>
      <TextField label="Search Course titles" placeholder="Course title" size="small" value={draft.search} onChange={(event) => setDraft((row) => ({...row, search: event.target.value}))} />
      <TextField label="Course code" placeholder="Exact or code prefix" size="small" value={draft.code} onChange={(event) => setDraft((row) => ({...row, code: event.target.value}))} />
      <TextField select label="Owning or Program Department" size="small" value={draft.department} onChange={(event) => setDraft((row) => ({...row, department: event.target.value}))}><MenuItem value="">All Departments</MenuItem>{(data?.filters.departments ?? []).map((row) => <MenuItem key={row.id} value={String(row.id)}>{row.name}</MenuItem>)}</TextField>
      <TextField select label="Program" size="small" value={draft.program} onChange={(event) => setDraft((row) => ({...row, program: event.target.value}))}><MenuItem value="">All Programs</MenuItem>{(data?.filters.programs ?? []).map((row) => <MenuItem key={row.stable_id} value={row.stable_id}>{row.code} · {row.title}</MenuItem>)}</TextField>
      <TextField select label="Program classification" size="small" value={draft.classification} onChange={(event) => setDraft((row) => ({...row, classification: event.target.value}))}><MenuItem value="">All classifications</MenuItem>{(data?.filters.classifications ?? []).map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}</TextField>
      <TextField select label="Sort Courses" size="small" value={draft.sort} onChange={(event) => setDraft((row) => ({...row, sort: event.target.value}))}>{(data?.filters.sorts ?? []).map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}</TextField>
      <Stack direction="row" spacing={1}><Button type="submit" variant="contained">Apply filters</Button><Button type="button" onClick={() => navigate({clear: true})}>Clear</Button></Stack>
    </Box>
    {loading ? <Typography role="status">Loading Courses…</Typography> : null}
    {current?.phase === "disabled" ? <Typography role="status">Courses are not available on this Site.</Typography> : null}
    {current?.phase === "error" ? <Alert severity="error">{current.message}</Alert> : null}
    {current?.phase === "ready" && data ? <>
      {!data.count ? <Typography role="status">No published Courses match these filters.</Typography> : <Box component="ul" aria-label="Courses" sx={{display: "grid", gridTemplateColumns: {xs: "1fr", md: "repeat(2, minmax(0, 1fr))"}, gap: 2, listStyle: "none", p: 0, m: 0}}>
        {data.results.map((course) => <Card component="li" key={course.stable_id} variant="outlined"><CardContent sx={{display: "grid", gap: 1}}>
          <Typography component="h2" variant="h6"><Link href={course.canonical_url} style={{color: "inherit"}}>{course.title}</Link></Typography>
          <Typography color="text.secondary">{course.code}</Typography>
          <Typography>Owned by {course.owner.name} ({course.owner.type.toLowerCase()})</Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>{course.is_owned ? <Chip size="small" label="Owned in this Organization scope" /> : null}{course.is_used_in_published_program ? <Chip size="small" variant="outlined" label="Used in published Programs" /> : null}{course.programs.map((row) => <Chip key={row.stable_id} size="small" variant="outlined" label={`${row.code} · ${row.classifications.join("/")}`} />)}</Stack>
          {course.summary ? <Typography>{course.summary}</Typography> : null}
          {course.programs.length ? <Box component="ul" sx={{m: 0, pl: 3}}>{course.programs.map((row) => <li key={row.stable_id}><Link href={row.canonical_url}>{row.title}</Link> · {row.department}</li>)}</Box> : null}
        </CardContent></Card>)}
      </Box>}
      {data.count ? <Box component="nav" aria-label="Courses pagination" sx={{display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap"}}><Button disabled={!data.previous} onClick={() => navigate({page: page - 1})}>Previous page</Button><Typography role="status">Page {page} of {Math.max(1, Math.ceil(data.count / data.page_size))} · {data.count} Courses</Typography><Button disabled={!data.next} onClick={() => navigate({page: page + 1})}>Next page</Button></Box> : null}
    </> : null}
  </Box>;
}
