"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { PublicStaffProfile, SiteStaffDirectorySettings } from "@uog/types";
import { defaultSiteStaffDirectorySettings, staffDirectorySettingsFrom } from "@uog/types";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";

type FilterOption = { id?: number; value?: string; label?: string; name?: string; code?: string };

type LetterOption = { value: string; label: string; available?: boolean; count?: number };

type StaffFilters = {
  categories: FilterOption[];
  colleges: FilterOption[];
  departments: FilterOption[];
  ranks: FilterOption[];
  specializations: FilterOption[];
  sorts: FilterOption[];
  letters?: LetterOption[];
  scope_mode?: string;
};

type StaffListResponse = {
  count: number;
  next: string | null;
  previous: string | null;
  results: PublicStaffProfile[];
  filters?: StaffFilters;
  settings?: SiteStaffDirectorySettings;
  letter?: string | null;
};

const LATIN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function isStaffList(value: unknown): value is StaffListResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Number(row.count) >= 0 && Array.isArray(row.results);
}

function primaryAffiliation(profile: PublicStaffProfile) {
  const rows = profile.affiliations ?? [];
  return rows.find((row) => row.is_primary) ?? rows[0] ?? null;
}

function FallbackAvatar({ name }: { name: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?";
  return (
    <Avatar aria-hidden sx={{ width: 64, height: 64, bgcolor: "grey.500" }}>
      {initials}
    </Avatar>
  );
}

export function PublicStaffDirectoryPage() {
  const router = useRouter();
  const site = usePublicSiteBranding();
  const searchParams = useSearchParams();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterLoad = useRef(false);
  const [attempt, setAttempt] = useState(0);

  const search = searchParams.get("search") ?? searchParams.get("q") ?? "";
  const category = searchParams.get("category") ?? "";
  const college = searchParams.get("college") ?? "";
  const department = searchParams.get("department") ?? "";
  const rank = searchParams.get("rank") ?? "";
  const specialization = searchParams.get("specialization") ?? "";
  const sort = searchParams.get("sort") ?? "";
  const rawLetter = (searchParams.get("letter") ?? "").trim().toUpperCase();
  const letter = rawLetter.length === 1 && LATIN_LETTERS.includes(rawLetter) ? rawLetter : "";
  const page = searchParams.get("page") ?? "1";
  const pageSize = searchParams.get("page_size") ?? "";

  const [draftSearch, setDraftSearch] = useState(search);
  const [draftCategory, setDraftCategory] = useState(category);
  const [draftCollege, setDraftCollege] = useState(college);
  const [draftDepartment, setDraftDepartment] = useState(department);
  const [draftRank, setDraftRank] = useState(rank);
  const [draftSpecialization, setDraftSpecialization] = useState(specialization);
  const [draftSort, setDraftSort] = useState(sort);

  const identity = JSON.stringify([
    search, category, college, department, rank, specialization, sort, letter, page, pageSize, attempt, site.id,
  ]);
  const [view, setView] = useState<{
    key: string;
    phase: "loading" | "ready" | "disabled" | "error";
    data: StaffListResponse | null;
    message: string;
  }>({ key: "", phase: "loading", data: null, message: "" });
  const current = view.key === identity ? view : null;
  usePublicBreadcrumbTitle("Staff Directory");

  useEffect(() => {
    setDraftSearch(search);
    setDraftCategory(category);
    setDraftCollege(college);
    setDraftDepartment(department);
    setDraftRank(rank);
    setDraftSpecialization(specialization);
    setDraftSort(sort);
  }, [search, category, college, department, rank, specialization, sort]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setView({ key: identity, phase: "loading", data: null, message: "" });
    async function load() {
      if (!site.modules.staffDirectory || site.id == null) {
        if (!cancelled) setView({ key: identity, phase: "disabled", data: null, message: "" });
        return;
      }
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (category) params.set("category", category);
        if (college) params.set("college", college);
        if (department) params.set("department", department);
        if (rank) params.set("rank", rank);
        if (specialization) params.set("specialization", specialization);
        if (sort) params.set("sort", sort);
        if (letter) params.set("letter", letter);
        if (page && page !== "1") params.set("page", page);
        if (pageSize) params.set("page_size", pageSize);
        const response = await fetch(`/api/v1/site-context/staff/?${params}`, {
          ...publicFetchInit(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Staff Directory is temporarily unavailable.");
        const body = await response.json();
        if (!isStaffList(body)) throw new Error("Staff Directory could not be loaded safely.");
        if (!cancelled) {
          setView({ key: identity, phase: "ready", data: body, message: "" });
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
            message: error instanceof Error ? error.message : "Staff Directory is temporarily unavailable.",
          });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [identity, site, search, category, college, department, rank, specialization, sort, letter, page, pageSize]);

  const settings = useMemo(
    () => staffDirectorySettingsFrom(current?.data?.settings) ?? defaultSiteStaffDirectorySettings(),
    [current?.data?.settings],
  );
  const filters = current?.data?.filters;
  const presentation = settings.presentation === "CARDS" ? "CARDS" : "LIST";
  const loading = !current || current.phase === "loading";
  const data = current?.data;
  const pageNumber = Math.max(1, Number(page) || 1);
  const effectivePageSize = Number(pageSize) || settings.page_size || 20;
  const totalPages = data ? Math.max(1, Math.ceil(data.count / effectivePageSize)) : 1;

  function navigate(next: {
    search?: string;
    category?: string;
    college?: string;
    department?: string;
    rank?: string;
    specialization?: string;
    sort?: string;
    letter?: string;
    page?: number;
    clear?: boolean;
  }) {
    const params = new URLSearchParams();
    if (searchParams.has("locale")) params.set("locale", searchParams.get("locale")!);
    if (!next.clear) {
      const nextSearch = next.search ?? search;
      const nextCategory = next.category ?? category;
      const nextCollege = next.college ?? college;
      const nextDepartment = next.department ?? department;
      const nextRank = next.rank ?? rank;
      const nextSpecialization = next.specialization ?? specialization;
      const nextSort = next.sort ?? sort;
      const nextLetter = next.letter === undefined ? letter : next.letter;
      if (nextSearch.trim()) params.set("search", nextSearch.trim());
      if (nextCategory) params.set("category", nextCategory);
      if (nextCollege) params.set("college", nextCollege);
      if (nextDepartment) params.set("department", nextDepartment);
      if (nextRank) params.set("rank", nextRank);
      if (nextSpecialization) params.set("specialization", nextSpecialization);
      if (nextSort) params.set("sort", nextSort);
      if (nextLetter) params.set("letter", nextLetter);
      if (pageSize) params.set("page_size", pageSize);
      // Letter/filter changes always reset to page 1 unless page is explicitly provided.
      const nextPage = next.page ?? 1;
      if (nextPage > 1) params.set("page", String(nextPage));
    }
    focusAfterLoad.current = true;
    router.push(params.size ? `/staff?${params}` : "/staff", { scroll: false });
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    navigate({
      search: draftSearch,
      category: draftCategory,
      college: draftCollege,
      department: draftDepartment,
      rank: draftRank,
      specialization: draftSpecialization,
      sort: draftSort,
      letter,
      page: 1,
    });
  }

  const hasFilters = Boolean(search || category || college || department || rank || specialization || sort || letter);

  return (
    <Box
      component="section"
      aria-labelledby="staff-directory-heading"
      aria-busy={loading}
      sx={{ display: "flex", flexDirection: "column", gap: 3, width: "100%" }}
    >
      <Typography
        ref={heading}
        id="staff-directory-heading"
        tabIndex={-1}
        component="h1"
        variant="h4"
        sx={{ fontWeight: 700 }}
      >
        Staff Directory
      </Typography>

      <Box
        component="nav"
        aria-label="Alphabetical staff index"
        sx={{
          display: "flex",
          flexWrap: "wrap",
          gap: 0.75,
          alignItems: "center",
          overflowX: { xs: "auto", sm: "visible" },
          pb: { xs: 0.5, sm: 0 },
          maxWidth: "100%",
        }}
      >
        <Button
          size="small"
          variant={letter ? "outlined" : "contained"}
          aria-current={!letter ? "true" : undefined}
          onClick={() => navigate({ letter: "", page: 1 })}
        >
          All
        </Button>
        {(
          filters?.letters?.length
            ? filters.letters
            : LATIN_LETTERS.map((value): LetterOption => ({ value, label: value, available: true }))
        ).map((row) => {
          const selected = letter === row.value;
          const available = row.available !== false;
          return (
            <Button
              key={row.value}
              size="small"
              variant={selected ? "contained" : "outlined"}
              aria-current={selected ? "true" : undefined}
              aria-label={
                available
                  ? `Staff whose names start with ${row.value}${typeof row.count === "number" ? `, ${row.count}` : ""}`
                  : `No staff whose names start with ${row.value}`
              }
              disabled={!available && !selected}
              onClick={() => navigate({ letter: row.value, page: 1 })}
              sx={{ minWidth: 36 }}
            >
              {row.label || row.value}
            </Button>
          );
        })}
      </Box>

      <Box
        component="form"
        aria-label="Staff directory filters"
        onSubmit={applyFilters}
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "2fr 1fr 1fr" },
          alignItems: "start",
        }}
      >
        <TextField
          label="Search"
          value={draftSearch}
          onChange={(e) => setDraftSearch(e.target.value)}
          size="small"
          fullWidth
          placeholder="Name, title, affiliation or specialization"
        />
        <TextField select label="Category" value={draftCategory} onChange={(e) => setDraftCategory(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All categories</MenuItem>
          {(filters?.categories ?? []).map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label || row.value}</MenuItem>
          ))}
        </TextField>
        <TextField select label="College" value={draftCollege} onChange={(e) => setDraftCollege(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All colleges</MenuItem>
          {(filters?.colleges ?? []).map((row) => (
            <MenuItem key={row.id} value={String(row.id)}>{row.name}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Department" value={draftDepartment} onChange={(e) => setDraftDepartment(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All departments</MenuItem>
          {(filters?.departments ?? []).map((row) => (
            <MenuItem key={row.id} value={String(row.id)}>{row.name}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Academic rank" value={draftRank} onChange={(e) => setDraftRank(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All ranks</MenuItem>
          {(filters?.ranks ?? []).map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label || row.value}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Specialization" value={draftSpecialization} onChange={(e) => setDraftSpecialization(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All specializations</MenuItem>
          {(filters?.specializations ?? []).map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label || row.value}</MenuItem>
          ))}
        </TextField>
        <TextField select label="Sort" value={draftSort} onChange={(e) => setDraftSort(e.target.value)} size="small" fullWidth>
          <MenuItem value="">Default</MenuItem>
          {(filters?.sorts ?? [
            { value: "NAME_ASC", label: "Name (A–Z)" },
            { value: "NAME_DESC", label: "Name (Z–A)" },
            { value: "TITLE_ASC", label: "Title" },
            { value: "DEPARTMENT_ASC", label: "Department" },
          ]).map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label || row.value}</MenuItem>
          ))}
        </TextField>
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", gridColumn: { xs: "1", md: "1 / -1" } }}>
          <Button type="submit" variant="contained">Apply filters</Button>
          {hasFilters ? (
            <Button type="button" onClick={() => navigate({ clear: true })}>Clear filters</Button>
          ) : null}
        </Box>
      </Box>

      {loading ? (
        <>
          <Typography role="status">Loading staff…</Typography>
          <Box aria-hidden sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: presentation === "CARDS" ? "repeat(2, 1fr)" : "1fr" } }}>
            {[0, 1, 2].map((index) => <Skeleton key={index} variant="rounded" height={96} />)}
          </Box>
        </>
      ) : null}
      {current?.phase === "disabled" ? (
        <Typography role="status">Staff Directory is not available on this Site.</Typography>
      ) : null}
      {current?.phase === "error" ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => { focusAfterLoad.current = true; setAttempt((value) => value + 1); }}>
              Try again
            </Button>
          }
        >
          {current.message}
        </Alert>
      ) : null}

      {current?.phase === "ready" && data ? (
        <>
          {data.count === 0 ? (
            <Typography role="status">
              {letter
                ? `No staff whose names start with “${letter}” match the current filters.`
                : hasFilters
                  ? "No staff match these filters. Clear filters or try a different search."
                  : "No published staff profiles are available."}
            </Typography>
          ) : (
            <Box
              component="ul"
              sx={{
                m: 0,
                p: 0,
                listStyle: "none",
                display: "grid",
                gap: 2,
                gridTemplateColumns: {
                  xs: "1fr",
                  sm: presentation === "CARDS" ? "repeat(2, minmax(0, 1fr))" : "1fr",
                  md: presentation === "CARDS" ? "repeat(3, minmax(0, 1fr))" : "1fr",
                },
              }}
            >
              {data.results.map((row) => {
                const name = row.display_name || row.full_name;
                const affiliation = primaryAffiliation(row);
                return (
                  <Box
                    component="li"
                    key={row.id}
                    sx={{
                      display: "flex",
                      gap: 2,
                      alignItems: "flex-start",
                      p: presentation === "CARDS" ? 2 : 0,
                      border: presentation === "CARDS" ? 1 : 0,
                      borderColor: "divider",
                      borderRadius: presentation === "CARDS" ? 1 : 0,
                      minWidth: 0,
                    }}
                  >
                    {row.photo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={row.photo_url}
                        alt={row.photo_alt_text || name}
                        width={64}
                        height={64}
                        style={{ objectFit: "cover", borderRadius: 8, flexShrink: 0 }}
                      />
                    ) : (
                      <FallbackAvatar name={name} />
                    )}
                    <Stack spacing={0.5} sx={{ minWidth: 0 }}>
                      <Link href={`/staff/${encodeURIComponent(row.slug)}`} sx={{ fontWeight: 700, overflowWrap: "anywhere" }}>
                        {name}
                      </Link>
                      {row.professional_title ? (
                        <Typography color="text.secondary" variant="body2">{row.professional_title}</Typography>
                      ) : null}
                      {affiliation ? (
                        <Typography color="text.secondary" variant="body2">
                          {[affiliation.organization_name || affiliation.organization_code, affiliation.position, affiliation.rank]
                            .filter(Boolean)
                            .join(" · ")}
                        </Typography>
                      ) : null}
                    </Stack>
                  </Box>
                );
              })}
            </Box>
          )}

          {data.count > 0 ? (
            <Box
              component="nav"
              aria-label="Staff directory pagination"
              sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap" }}
            >
              <Button disabled={!data.previous} onClick={() => navigate({ page: pageNumber - 1, search, category, college, department, rank, specialization, sort, letter })}>
                Previous page
              </Button>
              <Typography role="status">
                Page {pageNumber} of {totalPages} · {data.count} staff
              </Typography>
              <Button disabled={!data.next} onClick={() => navigate({ page: pageNumber + 1, search, category, college, department, rank, specialization, sort, letter })}>
                Next page
              </Button>
            </Box>
          ) : null}
        </>
      ) : null}
    </Box>
  );
}
