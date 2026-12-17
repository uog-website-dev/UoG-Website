import {render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

import type {CourseCatalogCurriculum} from "@/app/sites/course-catalog-actions";

const mocks = vi.hoisted(() => ({
  listCurricula: vi.fn(),
  getCurriculum: vi.fn(),
  createCurriculum: vi.fn(),
  listCourses: vi.fn(),
  publishCurriculum: vi.fn(),
  saveCurriculum: vi.fn(),
}));

vi.mock("@/app/sites/course-catalog-actions", () => ({
  createCourseCatalogCurriculum: (...args: unknown[]) => mocks.createCurriculum(...args),
  getCourseCatalogCurriculum: (...args: unknown[]) => mocks.getCurriculum(...args),
  listCourseCatalogCourses: (...args: unknown[]) => mocks.listCourses(...args),
  listCourseCatalogCurricula: (...args: unknown[]) => mocks.listCurricula(...args),
  publishCourseCatalogCurriculum: (...args: unknown[]) => mocks.publishCurriculum(...args),
  saveCourseCatalogCurriculum: (...args: unknown[]) => mocks.saveCurriculum(...args),
}));

vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({site: {id: 5}}),
}));

import {SiteCourseCatalogAssignmentPanel} from "./site-course-catalog-assignment-panel";

const draft: CourseCatalogCurriculum = {
  id: 11,
  stable_id: "c18110aa-7a8e-45c1-8c37-1dd359c3a810",
  program: 7,
  number: 1,
  label: "Initial curriculum",
  effective_academic_year: "2026/27",
  based_on: null,
  status: "DRAFT",
  is_current: false,
  revision: 2,
  published_at: null,
  years: [{
    id: 21,
    title: "Year 1",
    position: 1,
    terms: [{
      id: 31,
      title: "Autumn",
      position: 1,
      assignments: [],
      elective_groups: [],
      total_ects: "0.00",
      required_total_ects: "0.00",
      core_ects: "0.00",
      required_elective_ects: "0.00",
      available_elective_ects: "0.00",
      classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
      validation_messages: ["No Courses are assigned."],
      validation_results: [],
    }],
    total_ects: "0.00",
    required_total_ects: "0.00",
    core_ects: "0.00",
    required_elective_ects: "0.00",
    available_elective_ects: "0.00",
    classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
    validation_messages: ["No Courses are assigned."],
    validation_results: [],
  }],
  total_ects: "0.00",
  required_total_ects: "0.00",
  core_ects: "0.00",
  required_elective_ects: "0.00",
  available_elective_ects: "0.00",
  target_ects: null,
  ects_tolerance: "0.00",
  ects_mismatch_policy: "BLOCK",
  classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
  validation_messages: ["No Courses are assigned."],
  validation_results: [],
};

describe("Program curriculum editor accessibility and responsive layout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listCurricula.mockResolvedValue({ok: true, data: [draft]});
    mocks.getCurriculum.mockResolvedValue({
      ok: true,
      data: {data: draft, etag: '"course-curriculum-11-r2"'},
    });
  });

  it("supports keyboard navigation through labeled editor controls", async () => {
    const user = userEvent.setup();
    render(<SiteCourseCatalogAssignmentPanel programId={7} programTitle="Computer Science" />);

    const search = await screen.findByRole("textbox", {name: "Search Courses"});
    search.focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("combobox", {name: "Assign to term"}));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", {name: "Search"}));
    await user.tab();
    const addYear = screen.getByRole("button", {name: "Add year"});
    expect(document.activeElement).toBe(addYear);

    await user.keyboard("{Enter}");
    expect(await screen.findByRole("textbox", {name: "Academic year 2"})).toBeTruthy();
  });

  it("emits responsive grid rules for narrow and wide layouts", async () => {
    render(<SiteCourseCatalogAssignmentPanel programId={7} programTitle="Computer Science" />);
    await screen.findByRole("heading", {name: "Program Curriculum: Computer Science"});

    const css = Array.from(document.querySelectorAll("style"))
      .map((style) => style.textContent ?? "")
      .join("\n");
    expect(css).toContain("grid-template-columns:1fr");
    expect(css).toMatch(/@media\s*\(min-width:900px\)/);
    expect(css).toContain("grid-template-columns:2fr 1fr auto auto");
  });

  it("displays server warnings and requires explicit acknowledgment before publishing", async () => {
    const user = userEvent.setup();
    const warning = {
      code: "program_target_mismatch",
      severity: "WARNING" as const,
      scope: "program" as const,
      message: "Required curriculum total is 65.00 ECTS; target is 68.00 ECTS.",
      fix: "Adjust core/group requirements or update the target policy.",
      year_id: null,
      year: null,
      term_id: null,
      term: null,
      group_id: null,
      group: null,
      course_id: null,
      course: null,
    };
    const warned = {...draft, validation_results: [warning]};
    mocks.listCurricula.mockResolvedValue({ok: true, data: [warned]});
    mocks.getCurriculum.mockResolvedValue({
      ok: true,
      data: {data: warned, etag: '"course-curriculum-11-r2"'},
    });
    mocks.publishCurriculum.mockResolvedValue({ok: true, data: {...warned, status: "PUBLISHED"}});

    render(<SiteCourseCatalogAssignmentPanel programId={7} programTitle="Computer Science" />);
    expect(await screen.findByText(warning.message)).toBeTruthy();
    const publish = screen.getByRole("button", {name: "Publish curriculum"});
    expect(publish).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("checkbox", {
      name: "I reviewed these policy warnings and acknowledge the mismatch.",
    }));
    expect(publish).toHaveProperty("disabled", false);
    await user.click(publish);
    expect(mocks.publishCurriculum).toHaveBeenCalledWith(
      5, 7, 11, '"course-curriculum-11-r2"', true,
    );
  });

  it("creates an elective group from eligible elective Course assignments", async () => {
    const user = userEvent.setup();
    const offered = {
      ...draft,
      years: draft.years.map((year) => ({
        ...year,
        terms: year.terms.map((term) => ({
          ...term,
          assignments: [{
            id: 41,
            course_id: 501,
            code: "HUM101",
            title: "Humanities",
            contact_hours: {lecture: 0, lab: 0, tutorial: 0, practical: 0, other: 0},
            ects: "4.00",
            classification: "ELECTIVE" as const,
            elective_group: "",
            elective_group_id: null,
            local_notes: "",
            position: 1,
          }],
        })),
      })),
    };
    mocks.listCurricula.mockResolvedValue({ok: true, data: [offered]});
    mocks.getCurriculum.mockResolvedValue({
      ok: true,
      data: {data: offered, etag: '"course-curriculum-11-r2"'},
    });
    mocks.saveCurriculum.mockResolvedValue({
      ok: true,
      data: {data: offered, etag: '"course-curriculum-11-r3"'},
    });

    render(<SiteCourseCatalogAssignmentPanel programId={7} programTitle="Computer Science" />);
    await screen.findByRole("heading", {name: "Program Curriculum: Computer Science"});
    await user.click(screen.getByRole("button", {name: "Add elective group"}));
    await user.click(screen.getByRole("button", {name: "Save draft"}));

    expect(mocks.saveCurriculum).toHaveBeenCalledWith(
      5,
      7,
      11,
      '"course-curriculum-11-r2"',
      expect.objectContaining({
        years: [expect.objectContaining({
          terms: [expect.objectContaining({
            elective_groups: [{
              name: "Group 1",
              required_selection_count: 1,
              required_ects: null,
              eligible_course_ids: [501],
            }],
            assignments: [expect.objectContaining({
              elective_group: "Group 1",
              classification: "ELECTIVE",
            })],
          })],
        })],
      }),
    );
  });
});
