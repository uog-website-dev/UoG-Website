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
  program: 7,
  number: 1,
  status: "DRAFT",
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
      total_ects: "0.00",
      classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
      validation_messages: ["No Courses are assigned."],
    }],
    total_ects: "0.00",
    classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
    validation_messages: ["No Courses are assigned."],
  }],
  total_ects: "0.00",
  classification_ects: {CORE: "0.00", ELECTIVE: "0.00"},
  validation_messages: ["No Courses are assigned."],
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
});
