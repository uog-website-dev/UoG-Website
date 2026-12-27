import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EMPTY_SITE, PublicSiteBrandingProvider } from "@uog/ui";
import { PublicWhoWhoTrack } from "./public-whoswho-track";

vi.mock("@/public-menus", () => ({ usePublicBreadcrumbTitle: () => undefined }));

afterEach(() => vi.unstubAllGlobals());

it("shows status only even with an older server response", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    reference_number: "UOG-WW-2026-000001", status: "IN_REVIEW", status_label: "In review",
    full_name: "Private applicant", documents: [{ original_filename: "private.pdf" }],
  })));
  render(
    <PublicSiteBrandingProvider site={{ ...EMPTY_SITE, id: 11, modules: { ...EMPTY_SITE.modules, whoswho: true } }}>
      <PublicWhoWhoTrack />
    </PublicSiteBrandingProvider>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: /Application number/ }), { target: { value: "UOG-WW-2026-000001" } });
  fireEvent.change(screen.getByRole("textbox", { name: /Email/ }), { target: { value: "applicant@example.org" } });
  fireEvent.click(screen.getByRole("button", { name: /Check status/ }));
  expect(await screen.findByText(/Current status: In review/)).toBeTruthy();
  expect(screen.queryByText(/Private applicant|private.pdf|Print application/)).toBeNull();
});
