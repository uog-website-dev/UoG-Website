import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VacancyCategoryRecord } from "@uog/types";

vi.mock("next/navigation", () => ({
  usePathname: () => "/sites/14/admin/job-notices/categories",
}));

vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({
    site: { id: 14, name: "College of Informatics" },
    enabledModuleCodes: ["JOB_NOTICE_BOARD"],
    permissions: ["sites.update"],
  }),
}));

const listCategoriesMock = vi.fn();
const createCategoryMock = vi.fn();
const updateCategoryMock = vi.fn();
const deleteCategoryMock = vi.fn();
const seedDefaultsMock = vi.fn();

vi.mock("@/app/sites/job-vacancy-actions", () => ({
  listSiteVacancyCategories: (...args: unknown[]) => listCategoriesMock(...args),
  createSiteVacancyCategory: (...args: unknown[]) => createCategoryMock(...args),
  updateSiteVacancyCategory: (...args: unknown[]) => updateCategoryMock(...args),
  deleteSiteVacancyCategory: (...args: unknown[]) => deleteCategoryMock(...args),
  seedDefaultSiteVacancyCategories: (...args: unknown[]) => seedDefaultsMock(...args),
}));

import { SiteJobVacancyCategories } from "./site-job-vacancy-categories";

const ACADEMIC: VacancyCategoryRecord = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  site: 14,
  code: "JOB_ACADEMIC",
  name: "Academic",
  slug: "academic",
  description: "Teaching and faculty",
  position: 10,
  is_active: true,
  vacancy_count: 2,
  created_at: "2026-12-01T08:00:00Z",
  updated_at: "2026-12-01T08:00:00Z",
};

const RESEARCH: VacancyCategoryRecord = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  site: 14,
  code: "JOB_RESEARCH",
  name: "Research",
  slug: "research",
  description: "Research staff",
  position: 20,
  is_active: true,
  vacancy_count: 0,
  created_at: "2026-12-01T08:00:00Z",
  updated_at: "2026-12-01T08:00:00Z",
};

describe("SiteJobVacancyCategories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists categories, creates a custom category, and keeps slug stable on rename", async () => {
    listCategoriesMock.mockResolvedValue({ ok: true, data: [ACADEMIC, RESEARCH] });
    createCategoryMock.mockResolvedValue({
      ok: true,
      data: {
        ...RESEARCH,
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        name: "Clinical",
        slug: "clinical",
      },
    });
    updateCategoryMock.mockResolvedValue({
      ok: true,
      data: { ...ACADEMIC, name: "Academic & Faculty" },
    });

    render(<SiteJobVacancyCategories />);

    await waitFor(() => {
      expect(screen.getByText("Academic")).toBeTruthy();
    });
    expect(screen.getByText("Research")).toBeTruthy();

    // Create a custom category
    fireEvent.change(screen.getByLabelText(/Category name/i), {
      target: { value: "Clinical" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create category" }));
    await waitFor(() => {
      expect(createCategoryMock).toHaveBeenCalledWith(14, {
        name: "Clinical",
        description: "",
        position: 0,
      });
    });

    // Rename Academic without changing slug -> slug NOT sent in PATCH payload (AC03)
    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[0]);
    const dialogInputs = screen.getAllByLabelText(/Category name/i);
    fireEvent.change(dialogInputs[dialogInputs.length - 1], {
      target: { value: "Academic & Faculty" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save category" }));

    await waitFor(() => {
      expect(updateCategoryMock).toHaveBeenCalledWith(14, ACADEMIC.id, {
        name: "Academic & Faculty",
        description: "Teaching and faculty",
        position: 10,
      });
    });
  });

  it("requires reassignment before deleting a referenced category", async () => {
    listCategoriesMock.mockResolvedValue({ ok: true, data: [ACADEMIC, RESEARCH] });

    render(<SiteJobVacancyCategories />);

    await waitFor(() => {
      expect(screen.getByText("Academic")).toBeTruthy();
    });

    const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
    fireEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(screen.getByText(/is referenced by/i)).toBeTruthy();
    });
    const confirmBtn = screen.getByRole("button", { name: "Reassign and delete" });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);
  });
});
