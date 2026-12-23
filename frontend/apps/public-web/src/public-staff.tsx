"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { PublicStaffProfile, SiteStaffDirectorySettings } from "@uog/types";
import { defaultSiteStaffDirectorySettings, staffDirectorySettingsFrom } from "@uog/types";
import {
  publicFetchInit,
  usePublicSiteBranding,
  PublicDirectoryPage,
  PublicDirectorySearch,
  PublicDirectoryViewToggle,
  PublicDirectoryLoading,
  PublicDirectoryError,
  PublicDirectoryEmpty,
  PublicDirectoryResults,
  PublicDirectoryItem,
  PublicDirectoryPagination,
  parsePublicDirectoryPresentation,
} from "@uog/ui";
import type { PublicDirectoryPresentation } from "@uog/ui";
import { usePublicBreadcrumbTitle } from "@/public-menus";
import { StaffAvatar, primaryStaffAffiliation, staffCategoryLabel } from "@/public-staff-shared";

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
  const organizationParam = searchParams.get("organization") ?? "";
  const organization = /^\d+$/.test(organizationParam) ? organizationParam : "";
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
    search, category, college, department, organization, rank, specialization, sort, letter, page, pageSize, attempt, site.id,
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
        if (organization) params.set("organization", organization);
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
  }, [identity, site, search, category, college, department, organization, rank, specialization, sort, letter, page, pageSize]);

  const settings = useMemo(
    () => staffDirectorySettingsFrom(current?.data?.settings) ?? defaultSiteStaffDirectorySettings(),
    [current?.data?.settings],
  );
  const filters = current?.data?.filters;
  const presentation = parsePublicDirectoryPresentation(searchParams.get("layout"), "cards");
  const loading = !current || current.phase === "loading";
  const data = current?.data;
  const pageNumber = Math.max(1, Number(page) || 1);
  const effectivePageSize = Number(pageSize) || settings.page_size || 20;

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
    layout?: PublicDirectoryPresentation;
    organization?: string;
    clear?: boolean;
  }) {
    const params = new URLSearchParams();
    if (searchParams.has("locale")) params.set("locale", searchParams.get("locale")!);
    if (!next.clear) {
      const nextSearch = next.search ?? search;
      const nextCategory = next.category ?? category;
      const nextCollege = next.college ?? college;
      const nextDepartment = next.department ?? department;
      const nextOrganization = next.organization ?? organization;
      const nextRank = next.rank ?? rank;
      const nextSpecialization = next.specialization ?? specialization;
      const nextSort = next.sort ?? sort;
      const nextLetter = next.letter === undefined ? letter : next.letter;
      const nextLayout = next.layout ?? presentation;
      if (nextSearch.trim()) params.set("search", nextSearch.trim());
      if (nextCategory) params.set("category", nextCategory);
      if (nextCollege) params.set("college", nextCollege);
      if (nextDepartment) params.set("department", nextDepartment);
      if (nextOrganization) params.set("organization", nextOrganization);
      if (nextRank) params.set("rank", nextRank);
      if (nextSpecialization) params.set("specialization", nextSpecialization);
      if (nextSort) params.set("sort", nextSort);
      if (nextLetter) params.set("letter", nextLetter);
      if (pageSize) params.set("page_size", pageSize);
      if (nextLayout === "list") params.set("layout", "list");
      // Letter/filter changes always reset to page 1 unless page is explicitly provided.
      const nextPage = next.page ?? 1;
      if (nextPage > 1) params.set("page", String(nextPage));
    }
    focusAfterLoad.current = true;
    router.push(params.size ? `/staff?${params}` : "/staff", { scroll: false });
  }

  const hasFilters = Boolean(search || category || college || department || organization || rank || specialization || sort || letter);
  const organizationName = organization
    ? [...(filters?.colleges ?? []), ...(filters?.departments ?? [])].find((row) => String(row.id) === organization)?.name
      ?? data?.results.flatMap((row) => row.affiliations ?? []).find((row) => String(row.organization) === organization)?.organization_name
      ?? "the selected organization"
    : "";
  const optionalSelect = (options: FilterOption[] | undefined, selected: string) => (options?.length ?? 0) > 0 || Boolean(selected);

  return (
    <PublicDirectoryPage
      title="Staff Directory"
      description="Find faculty and staff by name, role, college, or specialization."
      headingRef={heading}
      headingId="staff-directory-heading"
      wide
    >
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
          color="inherit"
          disableElevation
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
              color="inherit"
              disableElevation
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

      <PublicDirectorySearch
        label="Search staff"
        value={draftSearch}
        onChange={setDraftSearch}
        placeholder="Name, title, affiliation or specialization"
        clearEnabled={hasFilters || Boolean(draftSearch.trim())}
        onClear={() => navigate({ clear: true })}
        onSubmit={() =>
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
          })
        }
      >
        <TextField select label="Category" value={draftCategory} onChange={(e) => setDraftCategory(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All categories</MenuItem>
          {(filters?.categories ?? []).map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label || staffCategoryLabel(row.value)}</MenuItem>
          ))}
        </TextField>
        {optionalSelect(filters?.colleges, draftCollege) ? <TextField select label="College" value={draftCollege} onChange={(e) => setDraftCollege(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All colleges</MenuItem>
          {(filters?.colleges ?? []).map((row) => (
            <MenuItem key={row.id} value={String(row.id)}>{row.name}</MenuItem>
          ))}
        </TextField> : null}
        {optionalSelect(filters?.departments, draftDepartment) ? <TextField select label="Department" value={draftDepartment} onChange={(e) => setDraftDepartment(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All departments</MenuItem>
          {(filters?.departments ?? []).map((row) => (
            <MenuItem key={row.id} value={String(row.id)}>{row.name}</MenuItem>
          ))}
        </TextField> : null}
        {optionalSelect(filters?.ranks, draftRank) ? <TextField select label="Academic rank" value={draftRank} onChange={(e) => setDraftRank(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All ranks</MenuItem>
          {(filters?.ranks ?? []).map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label || row.value}</MenuItem>
          ))}
        </TextField> : null}
        {optionalSelect(filters?.specializations, draftSpecialization) ? <TextField select label="Specialization" value={draftSpecialization} onChange={(e) => setDraftSpecialization(e.target.value)} size="small" fullWidth>
          <MenuItem value="">All specializations</MenuItem>
          {(filters?.specializations ?? []).map((row) => (
            <MenuItem key={row.value} value={row.value}>{row.label || row.value}</MenuItem>
          ))}
        </TextField> : null}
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
      </PublicDirectorySearch>

      {organization ? (
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <Typography variant="body2" color="text.secondary">Showing staff in</Typography>
          <Chip
            label={organizationName}
            onDelete={() => navigate({ organization: "", page: 1 })}
            aria-label={`Showing staff in ${organizationName}. Remove this filter`}
          />
        </Box>
      ) : null}

      {loading ? <PublicDirectoryLoading label="Loading staff…" rows={3} presentation={presentation} /> : null}
      {current?.phase === "disabled" ? (
        <Typography role="status">The staff directory is not available on this site.</Typography>
      ) : null}
      {current?.phase === "error" ? (
        <PublicDirectoryError
          message={current.message}
          onRetry={() => { focusAfterLoad.current = true; setAttempt((value) => value + 1); }}
        />
      ) : null}

      {current?.phase === "ready" && data ? (
        <>
          {data.count === 0 ? (
            <PublicDirectoryEmpty
              title={letter ? `No staff for “${letter}”` : hasFilters ? "No matching staff" : "No published staff yet"}
              description={
                letter || hasFilters
                  ? "Try another letter, clear filters, or broaden your search."
                  : "Published staff profiles for this site will appear here."
              }
            />
          ) : (
            <>
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap" }}>
                <Typography variant="body2" color="text.secondary" role="status">
                  {data.count} {data.count === 1 ? "person" : "people"}
                </Typography>
                <PublicDirectoryViewToggle
                  value={presentation}
                  onChange={(next) => navigate({ layout: next, page: pageNumber })}
                />
              </Box>
              <PublicDirectoryResults label="Published staff" presentation={presentation}>
                {data.results.map((row) => {
                  const name = row.display_name || row.full_name;
                  const affiliation = primaryStaffAffiliation(row);
                  const title = (row.professional_title || "").trim();
                  // Position and rank often repeat the job title; show each detail once.
                  const extras = [affiliation?.rank, affiliation?.position]
                    .map((value) => (value || "").trim())
                    .filter((value) => value && value.toLowerCase() !== title.toLowerCase());
                  const meta = [affiliation?.organization_name || affiliation?.organization_code, ...new Set(extras)]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <PublicDirectoryItem
                      key={row.id}
                      presentation={presentation}
                      href={`/staff/${encodeURIComponent(row.slug)}`}
                      eyebrow={staffCategoryLabel(row.category) || undefined}
                      title={name}
                      description={title || undefined}
                      meta={meta || undefined}
                      media={<StaffAvatar name={name} src={row.photo_url} alt={row.photo_alt_text || name} size={presentation === "cards" ? 72 : 56} decorative />}
                    />
                  );
                })}
              </PublicDirectoryResults>
            </>
          )}

          <PublicDirectoryPagination
            page={pageNumber}
            count={data.count}
            pageSize={effectivePageSize}
            label="Staff directory pagination"
            onPageChange={(nextPage) =>
              navigate({ page: nextPage, search, category, college, department, organization, rank, specialization, sort, letter })
            }
          />
        </>
      ) : null}
    </PublicDirectoryPage>
  );
}
