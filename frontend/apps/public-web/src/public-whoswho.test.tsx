import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_SITE, PublicSiteBrandingProvider } from "@uog/ui";
import { PublicWhoWhoHome } from "./public-whoswho";

vi.mock("@/public-menus", () => ({ usePublicBreadcrumbTitle: () => undefined }));

const profile = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Hana Bekele",
  slug: "hana-bekele",
  professional_title: "Professor",
  category: "academic",
  category_label: "Distinguished academic",
  affiliation: "College of Medicine",
  headline: "Community health researcher",
  short_biography: "Leads community health research.",
  biography: "Professor Hana Bekele has served the university.",
  achievements: "",
  contributions: "",
  featured: true,
  href: "/whoswho/hana-bekele",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PublicWhoWhoHome", () => {
  it("shows featured and published biographies from the public directory", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/profiles/")) {
        return { ok: true, json: async () => ({ count: 1, results: [profile] }) };
      }
      return { ok: true, json: async () => ({ featured: [profile], recent: [profile], categories: [] }) };
    }));

    render(
      <PublicSiteBrandingProvider site={{ ...EMPTY_SITE, id: 102, name: "Addis Ababa University", displayName: "Addis Ababa University", modules: { ...EMPTY_SITE.modules, whoswho: true } }}>
        <PublicWhoWhoHome />
      </PublicSiteBrandingProvider>,
    );

    expect((await screen.findAllByRole("heading", { name: "Hana Bekele" })).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Published directory" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "View the biography of Hana Bekele" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "How recognition works" })).toBeTruthy();
  });

  it("pages the published directory nine biographies at a time", async () => {
    const people = Array.from({ length: 12 }, (_, index) => ({
      ...profile,
      id: `11111111-1111-4111-8111-1111111111${String(index).padStart(2, "0")}`,
      full_name: `Person ${String(index + 1).padStart(2, "0")}`,
      slug: `person-${index + 1}`,
      featured: false,
    }));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/profiles/")) return { ok: true, json: async () => ({ count: people.length, results: people }) };
      return { ok: true, json: async () => ({ featured: [], recent: people.slice(0, 3), categories: [] }) };
    }));

    render(
      <PublicSiteBrandingProvider site={{ ...EMPTY_SITE, id: 102, name: "Addis Ababa University", displayName: "Addis Ababa University", modules: { ...EMPTY_SITE.modules, whoswho: true } }}>
        <PublicWhoWhoHome />
      </PublicSiteBrandingProvider>,
    );

    expect(await screen.findByRole("link", { name: "View the biography of Person 09" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "View the biography of Person 10" })).toBeNull();
    expect(screen.getByText("Showing 1–9 of 12 biographies")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    expect(await screen.findByRole("link", { name: "View the biography of Person 12" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "View the biography of Person 01" })).toBeNull();
    expect(screen.getByText("Showing 10–12 of 12 biographies")).toBeTruthy();
  });
});
