import {render, screen} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({push: vi.fn()}),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@uog/ui", async () => {
  const actual = await vi.importActual<typeof import("@uog/ui")>("@uog/ui");
  return {
    ...actual,
    usePublicSiteBranding: () => ({id: 41, displayName: "College of Informatics", modules: {courseCatalog: true}, courseCatalog: {publicListPath: "/academics"}}),
    publicFetchInit: () => ({cache: "no-store" as RequestCache}),
  };
});
vi.mock("@/public-menus", () => ({usePublicBreadcrumbTitle: vi.fn()}));

import {PublicCoursesDirectoryPage} from "./public-courses";

const directory = {
  count: 1, page: 1, page_size: 20, next: null, previous: null,
  results: [{
    stable_id: "11111111-1111-1111-1111-111111111111", code: "CS101",
    title: "Introduction to Computing", summary: "Foundational computing.",
    slug: "introduction-to-computing", canonical_url: "/academics/courses/introduction-to-computing",
    owner: {id: 7, code: "CS", name: "Computer Science", type: "DEPARTMENT"},
    is_owned: false, is_used_in_published_program: true, visibility_reason: "USED_IN_PROGRAM",
    programs: [{stable_id: "22222222-2222-2222-2222-222222222222", code: "SE101", title: "Software Engineering", canonical_url: "/academics/programs/22222222-2222-2222-2222-222222222222", department: "Computer Science", classifications: ["CORE"]}],
  }],
  filters: {departments: [], programs: [], classifications: [{value: "CORE", label: "Core"}], sorts: [{value: "CODE_ASC", label: "Code Asc"}]},
};

describe("Public Courses directory", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ok: true, status: 200, json: async () => directory})));

  it("shows owner, eligible Program use, and canonical Course link", async () => {
    render(<PublicCoursesDirectoryPage />);
    expect(await screen.findByRole("heading", {name: "Courses"})).toBeTruthy();
    expect(screen.getByText("Owned by Computer Science (department)")).toBeTruthy();
    expect(screen.getByText("Used in published Programs")).toBeTruthy();
    expect(screen.getByRole("link", {name: "Introduction to Computing"}).getAttribute("href"))
      .toBe("/academics/courses/introduction-to-computing");
    expect(screen.getByRole("link", {name: "Software Engineering"}).getAttribute("href"))
      .toBe("/academics/programs/22222222-2222-2222-2222-222222222222");
  });
});
