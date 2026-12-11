import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigationMocks.routerPush }),
  useSearchParams: () => navigationMocks.searchParams,
}));

const navigationMocks = vi.hoisted(() => ({routerPush: vi.fn(), searchParams: new URLSearchParams()}));

vi.mock("@uog/ui", async () => {
  const actual = await vi.importActual<typeof import("@uog/ui")>("@uog/ui");
  return {
    ...actual,
    usePublicSiteBranding: () => ({
      id: 21,
      displayName: "College of Informatics",
      canonicalDomain: "informatics.uog.edu.et",
      modules: { courseCatalog: true },
      courseCatalog: {
        publicListPath: "/academics",
        publicDetailPath: "/academics",
      },
    }),
    publicFetchInit: () => ({ cache: "no-store" as RequestCache }),
  };
});

vi.mock("@/public-menus", () => ({
  usePublicBreadcrumbTitle: vi.fn(),
}));

import { PublicCourseDetailPage, PublicProgramDetailPage, type ProgramDetailRecord } from "./public-programs";

const program: ProgramDetailRecord = {
  stable_id: "11111111-1111-1111-1111-111111111111",
  slug: "computer-science",
  code: "CS101",
  title: "Computer Science",
  summary: "A published undergraduate Program.",
  academic_level: "UNDERGRADUATE",
  degree_award: "Bachelor of Science",
  duration_unit: "YEARS",
  duration_value: 4,
  study_modes: ["FULL_TIME"],
  organization: {
    id: 4,
    code: "CS",
    name: "Computer Science",
    type: "DEPARTMENT",
  },
  overview: "Build software and computational systems.",
  curriculum: {
    stable_id: "22222222-2222-2222-2222-222222222222",
    version: 1,
    label: "Curriculum 2026",
    effective_academic_year: "2026/27",
    required_total_ects: "240.00",
    core_ects: "210.00",
    required_elective_ects: "30.00",
    available_elective_ects: "48.00",
    current: true,
    years: [{
      title: "Year 1", position: 1, required_total_ects: "60.00", terms: [{
        title: "Semester 1", position: 1, required_total_ects: "30.00",
        elective_groups: [{name: "Humanities", required_selection_count: 1, required_ects: "6.00"}],
        assignments: [
          {code: "CS101", title: "Introduction to Computing", slug: "intro-computing", canonical_url: "/academics/courses/intro-computing", ects: "6.00", classification: "CORE", elective_group: null},
          {code: "EL101", title: "Humanities Option A", slug: "humanities-a", canonical_url: "/academics/courses/humanities-a", ects: "6.00", classification: "ELECTIVE", elective_group: "Humanities"},
        ],
      }],
    }],
  },
};

describe("Public Program pages", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    navigationMocks.routerPush.mockClear();
    navigationMocks.searchParams = new URLSearchParams();
  });

  it("renders stable-link detail content and a keyboard-accessible back link", () => {
    render(
      <PublicProgramDetailPage
        stableId={program.stable_id}
        initialProgram={program}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Computer Science" })).toBeTruthy();
    expect(screen.getByText(/Owned by Computer Science/)).toBeTruthy();
    expect(screen.getByText(/Curriculum 2026/)).toBeTruthy();
    expect(screen.getByText(/Required total: 240.00 ECTS/)).toBeTruthy();
    expect(screen.getByText(/available elective options: 48.00 ECTS/)).toBeTruthy();
    expect(screen.getByText(/choose 1 option\(s\) for 6.00 ECTS/)).toBeTruthy();
    expect(screen.getByRole("link", {name: "Introduction to Computing"}).getAttribute("href"))
      .toBe("/academics/courses/intro-computing");
    expect(screen.getByRole("link", { name: "Back to Academic Programs" }).getAttribute("href"))
      .toBe("/academics");
  });

  it("preserves Program letter state and resets pagination when a letter is selected", async () => {
    navigationMocks.searchParams = new URLSearchParams("college=7&page=4&search=biology");
    vi.mocked(fetch).mockResolvedValue({ok: true, status: 200, json: async () => ({
      count: 0, page: 1, page_size: 20, next: null, previous: null, results: [],
      filters: {colleges: [], departments: [], degree_levels: [], study_modes: [], sorts: []},
    })} as Response);
    const {PublicProgramsDirectoryPage} = await import("./public-programs");
    render(<PublicProgramsDirectoryPage />);
    const letterButton = await screen.findByRole("button", {name: "E", pressed: false});
    fireEvent.click(letterButton);
    expect(navigationMocks.routerPush).toHaveBeenCalledWith(expect.stringContaining("letter=E"), {scroll: false});
    expect(navigationMocks.routerPush.mock.calls[0][0]).toContain("college=7");
    expect(navigationMocks.routerPush.mock.calls[0][0]).toContain("search=biology");
    expect(navigationMocks.routerPush.mock.calls[0][0]).not.toContain("page=4");
  });

  it("exports the directory component for frontend module loading", async () => {
    const mod = await import("./public-programs");
    expect(typeof mod.PublicProgramsDirectoryPage).toBe("function");
  });

  it("renders public Course relationships and version-specific Program ECTS", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        stable_id: "33333333-3333-3333-3333-333333333333",
        slug: "shared-course", code: "SHARED201", title: "Shared Course",
        owner: {id: 4, code: "CS", name: "Computer Science", type: "DEPARTMENT"},
        contact_hours: {lecture: 2, lab: 1, tutorial: 0},
        relationships: [{kind: "PREREQUISITE", course: {
          stable_id: "44444444-4444-4444-4444-444444444444",
          code: "PREREQ101", title: "Prerequisite Course", slug: "prerequisite-101",
          canonical_url: "/academics/courses/prerequisite-101",
        }}],
        program_associations: [
          {program: {stable_id: "55555555-5555-5555-5555-555555555555", code: "PROGA", title: "Program A", slug: "program-a", canonical_url: "/academics/programs/55555555-5555-5555-5555-555555555555", organization: "Computer Science"}, curriculum: {stable_id: "66666666-6666-6666-6666-666666666666", version: 1, label: "Old plan", effective_academic_year: "2025/26", current: false}, ects: "4.00", classification: "CORE", term: "Semester 1", year: "Year 1"},
          {program: {stable_id: "55555555-5555-5555-5555-555555555555", code: "PROGA", title: "Program A", slug: "program-a", canonical_url: "/academics/programs/55555555-5555-5555-5555-555555555555", organization: "Computer Science"}, curriculum: {stable_id: "77777777-7777-7777-7777-777777777777", version: 2, label: "New plan", effective_academic_year: "2026/27", current: true}, ects: "6.00", classification: "ELECTIVE", term: "Semester 2", year: "Year 1"},
        ],
      }),
    } as Response);
    render(<PublicCourseDetailPage slug="shared-course" />);
    expect(await screen.findByRole("heading", {level: 1, name: "Shared Course"})).toBeTruthy();
    expect(screen.getByText(/Owned by Computer Science/)).toBeTruthy();
    expect(screen.getByRole("link", {name: "PREREQ101 - Prerequisite Course"}).getAttribute("href"))
      .toBe("/academics/courses/prerequisite-101");
    expect(screen.getByText("4.00")).toBeTruthy();
    expect(screen.getByText("6.00")).toBeTruthy();
    expect(screen.getByText(/2025\/26/)).toBeTruthy();
    expect(screen.getByText(/2026\/27/)).toBeTruthy();
  });
});
