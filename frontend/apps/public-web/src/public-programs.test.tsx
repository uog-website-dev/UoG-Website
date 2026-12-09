import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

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

import { PublicProgramDetailPage, type ProgramDetailRecord } from "./public-programs";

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
    label: "Curriculum 2026",
    effective_academic_year: "2026/27",
    total_ects: "240",
    current: true,
  },
};

describe("Public Program pages", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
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
    expect(screen.getByRole("link", { name: "Back to Academic Programs" }).getAttribute("href"))
      .toBe("/academics");
  });

  it("exports the directory component for frontend module loading", async () => {
    const mod = await import("./public-programs");
    expect(typeof mod.PublicProgramsDirectoryPage).toBe("function");
  });
});
