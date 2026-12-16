"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  publicFetchInit,
  usePublicSiteBranding,
  PublicDirectoryPage,
  PublicDirectoryTabs,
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
import { usePublicBreadcrumbTitle } from "@/public-menus";

type CatalogProgram = {
  code: string;
  slug: string;
  title: string;
  summary?: string;
  academic_level?: string;
  degree_award?: string;
  duration_value?: number | null;
  duration_unit?: string;
  overview?: string;
  objectives?: string;
  admission_requirements?: string;
  graduation_requirements?: string;
  career_opportunities?: string;
  learning_outcomes?: Array<{ text?: string }>;
  delivery_language?: string;
  study_modes?: string[];
};

type CatalogCourse = {
  code: string;
  slug: string;
  title: string;
  description?: string;
  contact_hours?: Record<string, number>;
  learning_outcomes?: Array<{ text?: string }>;
  relationships?: Array<{ kind: string; code: string; title: string; notes?: string }>;
  syllabus?: string;
};

type ListResponse<T> = {
  count: number;
  next: number | null;
  previous: number | null;
  page_size?: number;
  results: T[];
};

const PAGE_SIZE = 20;

function isList<T>(value: unknown): value is ListResponse<T> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.count === "number" && Array.isArray(row.results);
}

function stripTags(html: string | undefined) {
  if (!html) return "";
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function durationLabel(program: CatalogProgram) {
  if (!program.duration_value || !program.duration_unit) return null;
  return `${program.duration_value} ${program.duration_unit.toLowerCase()}`;
}

function contactHoursLabel(hours?: Record<string, number>) {
  if (!hours) return null;
  const parts = [
    hours.lecture ? `${hours.lecture} lecture` : null,
    hours.lab ? `${hours.lab} lab` : null,
    hours.tutorial ? `${hours.tutorial} tutorial` : null,
    hours.practical ? `${hours.practical} practical` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function PublicAcademicsPage() {
  const site = usePublicSiteBranding();
  const router = useRouter();
  const searchParams = useSearchParams();
  const heading = useRef<HTMLHeadingElement>(null);
  usePublicBreadcrumbTitle("Academics");

  const view = searchParams.get("view") === "courses" ? "courses" : "programs";
  const query = searchParams.get("search")?.trim() ?? "";
  const level = searchParams.get("level")?.trim() ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const presentation = parsePublicDirectoryPresentation(searchParams.get("layout"), "cards");

  const [draftSearch, setDraftSearch] = useState(query);
  const [draftLevel, setDraftLevel] = useState(level);
  const [attempt, setAttempt] = useState(0);
  const [counts, setCounts] = useState<{ courses: number | null; programs: number | null }>({
    courses: null,
    programs: null,
  });
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    error: string;
    count: number;
    pageSize: number;
    courses: CatalogCourse[];
    programs: CatalogProgram[];
  }>({
    key: "",
    loading: true,
    error: "",
    count: 0,
    pageSize: PAGE_SIZE,
    courses: [],
    programs: [],
  });

  const identity = `${site.id}:${view}:${query}:${level}:${page}:${attempt}`;

  useEffect(() => {
    setDraftSearch(query);
    setDraftLevel(level);
  }, [query, level]);

  useEffect(() => {
    if (!site.id) return;
    const controller = new AbortController();
    let cancelled = false;
    setState((current) => ({ ...current, key: identity, loading: true, error: "" }));

    async function load() {
      try {
        const params = new URLSearchParams({
          view,
          page: String(page),
          page_size: String(PAGE_SIZE),
        });
        if (query) params.set("search", query);
        if (view === "programs" && level) params.set("level", level);

        const listUrl = `/api/v1/sites/public/${site.id}/course-catalog/?${params}`;
        const otherView = view === "courses" ? "programs" : "courses";
        const countParams = new URLSearchParams({
          view: otherView,
          page: "1",
          page_size: "1",
        });
        if (query) countParams.set("search", query);

        const [listResponse, countResponse] = await Promise.all([
          fetch(listUrl, { ...publicFetchInit(), signal: controller.signal }),
          fetch(`/api/v1/sites/public/${site.id}/course-catalog/?${countParams}`, {
            ...publicFetchInit(),
            signal: controller.signal,
          }),
        ]);

        const listPayload = await listResponse.json().catch(() => null);
        const countPayload = await countResponse.json().catch(() => null);
        if (cancelled) return;

        if (!listResponse.ok || !isList(listPayload)) {
          throw new Error("Course catalog is temporarily unavailable.");
        }

        const courses = view === "courses" ? (listPayload.results as CatalogCourse[]) : [];
        const programs = view === "programs" ? (listPayload.results as CatalogProgram[]) : [];

        const otherCount =
          countResponse.ok && isList(countPayload) ? countPayload.count : null;
        setCounts({
          courses: view === "courses" ? listPayload.count : otherCount,
          programs: view === "programs" ? listPayload.count : otherCount,
        });

        setState({
          key: identity,
          loading: false,
          error: "",
          count: listPayload.count,
          pageSize: typeof listPayload.page_size === "number" ? listPayload.page_size : PAGE_SIZE,
          courses,
          programs,
        });
      } catch (error) {
        if (cancelled || (error as { name?: string })?.name === "AbortError") return;
        setState({
          key: identity,
          loading: false,
          error: error instanceof Error ? error.message : "Course catalog is temporarily unavailable.",
          count: 0,
          pageSize: PAGE_SIZE,
          courses: [],
          programs: [],
        });
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [site.id, identity, view, query, level, page]);

  function navigate(next: {
    view?: string;
    search?: string;
    level?: string;
    page?: number;
    layout?: string;
    clear?: boolean;
  }) {
    const params = new URLSearchParams();
    if (!next.clear) {
      const nextView = next.view ?? view;
      const nextSearch = next.search ?? query;
      const nextLevel = next.level ?? level;
      const nextLayout = next.layout ?? presentation;
      const nextPage = next.page ?? 1;
      if (nextView === "courses") params.set("view", "courses");
      if (nextSearch.trim()) params.set("search", nextSearch.trim());
      if (nextView === "programs" && nextLevel) params.set("level", nextLevel);
      if (nextLayout === "list") params.set("layout", "list");
      if (nextPage > 1) params.set("page", String(nextPage));
    } else if (presentation === "list") {
      params.set("layout", "list");
      if ((next.view ?? view) === "courses") params.set("view", "courses");
    }
    router.push(params.size ? `/academics?${params}` : "/academics", { scroll: false });
    requestAnimationFrame(() => heading.current?.focus());
  }

  const current = state.key === identity ? state : null;
  const loading = !current || current.loading;
  const hasFilters = Boolean(query || level);
  const results = view === "courses" ? current?.courses ?? [] : current?.programs ?? [];
  const filteredCount = current?.count ?? 0;

  return (
    <PublicDirectoryPage
      title="Academics"
      description="Browse published programmes and courses for this campus site."
      headingRef={heading}
      headingId="academics-heading"
      wide
    >
      <PublicDirectoryTabs
        ariaLabel="Academic catalog views"
        value={view}
        onChange={(next) => navigate({ view: next, search: draftSearch, level: next === "programs" ? draftLevel : "", page: 1 })}
        tabs={[
          { value: "programs", label: "Programmes", count: counts.programs },
          { value: "courses", label: "Courses", count: counts.courses },
        ]}
      />

      <PublicDirectorySearch
        label={view === "courses" ? "Search courses" : "Search programmes"}
        value={draftSearch}
        onChange={setDraftSearch}
        placeholder={view === "courses" ? "Code, title or description" : "Code, title or summary"}
        clearEnabled={hasFilters || Boolean(draftSearch.trim())}
        onClear={() => {
          setDraftSearch("");
          setDraftLevel("");
          navigate({ clear: true, view });
        }}
        onSubmit={() =>
          navigate({
            view,
            search: draftSearch,
            level: view === "programs" ? draftLevel : "",
            page: 1,
          })
        }
      >
        {view === "programs" ? (
          <TextField
            select
            label="Level"
            size="small"
            value={draftLevel}
            onChange={(event) => setDraftLevel(event.target.value)}
            fullWidth
          >
            <MenuItem value="">All levels</MenuItem>
            <MenuItem value="UNDERGRADUATE">Undergraduate</MenuItem>
            <MenuItem value="POSTGRADUATE">Postgraduate</MenuItem>
          </TextField>
        ) : null}
      </PublicDirectorySearch>

      {!loading && !current?.error && results.length > 0 ? (
        <PublicDirectoryViewToggle
          value={presentation}
          onChange={(next) => navigate({ layout: next, page })}
        />
      ) : null}

      {loading ? (
        <PublicDirectoryLoading
          label={view === "courses" ? "Loading courses…" : "Loading programmes…"}
          presentation={presentation}
        />
      ) : null}
      {current?.error ? (
        <PublicDirectoryError message={current.error} onRetry={() => setAttempt((value) => value + 1)} />
      ) : null}
      {!loading && !current?.error && filteredCount === 0 ? (
        <PublicDirectoryEmpty
          title={hasFilters ? "No matching results" : view === "courses" ? "No published courses yet" : "No published programmes yet"}
          description={
            hasFilters
              ? "Try a different search term or clear filters to see the full catalog."
              : "Published catalog records for this site will appear here."
          }
          action={
            hasFilters ? (
              <Link component="button" type="button" onClick={() => navigate({ clear: true, view })}>
                Clear filters
              </Link>
            ) : undefined
          }
        />
      ) : null}

      {!loading && !current?.error && results.length > 0 ? (
        <PublicDirectoryResults
          label={view === "courses" ? "Published courses" : "Published programmes"}
          presentation={presentation}
        >
          {view === "courses"
            ? (results as CatalogCourse[]).map((course) => (
                <PublicDirectoryItem
                  key={course.slug}
                  presentation={presentation}
                  href={`/academics/courses/${encodeURIComponent(course.slug)}`}
                  eyebrow={course.code}
                  title={course.title}
                  description={course.description}
                  meta={contactHoursLabel(course.contact_hours) ?? undefined}
                />
              ))
            : (results as CatalogProgram[]).map((program) => (
                <PublicDirectoryItem
                  key={program.slug}
                  presentation={presentation}
                  href={`/academics/programs/${encodeURIComponent(program.slug)}`}
                  eyebrow={[program.code, program.academic_level, durationLabel(program)]
                    .filter(Boolean)
                    .join(" · ")}
                  title={program.title}
                  description={program.summary}
                  meta={program.degree_award}
                />
              ))}
        </PublicDirectoryResults>
      ) : null}

      {!loading && !current?.error ? (
        <PublicDirectoryPagination
          page={page}
          count={filteredCount}
          pageSize={current?.pageSize ?? PAGE_SIZE}
          label="Academics pagination"
          onPageChange={(nextPage) =>
            navigate({
              view,
              search: query,
              level: view === "programs" ? level : "",
              page: nextPage,
            })
          }
        />
      ) : null}
    </PublicDirectoryPage>
  );
}

function DetailSection({ title, html }: { title: string; html?: string }) {
  const text = stripTags(html);
  if (!text) return null;
  return (
    <Box sx={{ py: 2, borderBottom: 1, borderColor: "divider" }}>
      <Typography component="h2" variant="h6" sx={{ fontWeight: 650, mb: 1 }}>
        {title}
      </Typography>
      <Typography color="text.secondary" sx={{ lineHeight: 1.7 }}>
        {text}
      </Typography>
    </Box>
  );
}

export function PublicProgramDetailPage({ slug }: { slug: string }) {
  const site = usePublicSiteBranding();
  usePublicBreadcrumbTitle("Programme");
  const [error, setError] = useState<string | null>(null);
  const [program, setProgram] = useState<CatalogProgram | null>(null);

  useEffect(() => {
    if (!site.id) return;
    let cancelled = false;
    (async () => {
      setError(null);
      try {
        const response = await fetch(
          `/api/v1/sites/public/${site.id}/course-catalog/programs/${encodeURIComponent(slug)}/`,
          publicFetchInit(),
        );
        const payload = await response.json().catch(() => null);
        if (cancelled) return;
        if (!response.ok || !payload || typeof payload !== "object") {
          setError("Programme was not found.");
          setProgram(null);
          return;
        }
        setProgram(payload as CatalogProgram);
      } catch {
        if (!cancelled) {
          setError("Could not load this programme.");
          setProgram(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [site.id, slug]);

  if (error) {
    return (
      <PublicDirectoryPage title="Programme">
        <PublicDirectoryError message={error} />
        <Link href="/academics?view=programs">Back to programmes</Link>
      </PublicDirectoryPage>
    );
  }
  if (!program) {
    return (
      <PublicDirectoryPage title="Programme">
        <PublicDirectoryLoading label="Loading programme…" rows={3} />
      </PublicDirectoryPage>
    );
  }

  return (
    <PublicDirectoryPage title={program.title}>
      <Typography color="text.secondary" sx={{ mt: -1.5 }}>
        {[program.code, program.academic_level, durationLabel(program), program.degree_award]
          .filter(Boolean)
          .join(" · ")}
      </Typography>
      {program.summary ? (
        <Typography sx={{ lineHeight: 1.7 }}>{program.summary}</Typography>
      ) : null}
      <DetailSection title="Overview" html={program.overview} />
      <DetailSection title="Objectives" html={program.objectives} />
      <DetailSection title="Admission requirements" html={program.admission_requirements} />
      <DetailSection title="Graduation requirements" html={program.graduation_requirements} />
      <DetailSection title="Career opportunities" html={program.career_opportunities} />
      {(program.learning_outcomes || []).length ? (
        <Box sx={{ py: 2, borderBottom: 1, borderColor: "divider" }}>
          <Typography component="h2" variant="h6" sx={{ fontWeight: 650, mb: 1 }}>
            Learning outcomes
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {program.learning_outcomes!.map((outcome, index) => (
              <Typography component="li" key={index} color="text.secondary" sx={{ mb: 0.75, lineHeight: 1.6 }}>
                {stripTags(outcome.text)}
              </Typography>
            ))}
          </Box>
        </Box>
      ) : null}
      <Link href="/academics?view=programs" underline="hover">
        Back to programmes
      </Link>
    </PublicDirectoryPage>
  );
}

export function PublicCourseDetailPage({ slug }: { slug: string }) {
  const site = usePublicSiteBranding();
  usePublicBreadcrumbTitle("Course");
  const [error, setError] = useState<string | null>(null);
  const [course, setCourse] = useState<CatalogCourse | null>(null);

  useEffect(() => {
    if (!site.id) return;
    let cancelled = false;
    (async () => {
      setError(null);
      try {
        const response = await fetch(
          `/api/v1/sites/public/${site.id}/course-catalog/courses/${encodeURIComponent(slug)}/`,
          publicFetchInit(),
        );
        const payload = await response.json().catch(() => null);
        if (cancelled) return;
        if (!response.ok || !payload || typeof payload !== "object") {
          setError("Course was not found.");
          setCourse(null);
          return;
        }
        setCourse(payload as CatalogCourse);
      } catch {
        if (!cancelled) {
          setError("Could not load this course.");
          setCourse(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [site.id, slug]);

  if (error) {
    return (
      <PublicDirectoryPage title="Course">
        <PublicDirectoryError message={error} />
        <Link href="/academics">Back to courses</Link>
      </PublicDirectoryPage>
    );
  }
  if (!course) {
    return (
      <PublicDirectoryPage title="Course">
        <PublicDirectoryLoading label="Loading course…" rows={3} />
      </PublicDirectoryPage>
    );
  }

  return (
    <PublicDirectoryPage title={course.title}>
      <Typography color="text.secondary" sx={{ mt: -1.5 }}>
        {[course.code, contactHoursLabel(course.contact_hours)].filter(Boolean).join(" · ")}
      </Typography>
      {course.description ? (
        <Typography sx={{ lineHeight: 1.7 }}>{course.description}</Typography>
      ) : null}
      <DetailSection title="Syllabus" html={course.syllabus} />
      {(course.learning_outcomes || []).length ? (
        <Box sx={{ py: 2, borderBottom: 1, borderColor: "divider" }}>
          <Typography component="h2" variant="h6" sx={{ fontWeight: 650, mb: 1 }}>
            Learning outcomes
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {course.learning_outcomes!.map((outcome, index) => (
              <Typography component="li" key={index} color="text.secondary" sx={{ mb: 0.75, lineHeight: 1.6 }}>
                {stripTags(outcome.text)}
              </Typography>
            ))}
          </Box>
        </Box>
      ) : null}
      {(course.relationships || []).length ? (
        <Box sx={{ py: 2, borderBottom: 1, borderColor: "divider" }}>
          <Typography component="h2" variant="h6" sx={{ fontWeight: 650, mb: 1 }}>
            Related courses
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {course.relationships!.map((row) => (
              <Typography component="li" key={`${row.kind}-${row.code}`} color="text.secondary" sx={{ mb: 0.75 }}>
                {row.kind}: {row.code} — {row.title}
                {row.notes ? ` (${row.notes})` : ""}
              </Typography>
            ))}
          </Box>
        </Box>
      ) : null}
      <Link href="/academics" underline="hover">
        Back to courses
      </Link>
    </PublicDirectoryPage>
  );
}
