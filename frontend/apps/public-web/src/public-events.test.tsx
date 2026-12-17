import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const { replace, site } = vi.hoisted(() => ({
  replace: vi.fn(),
  site: { id: 11, displayName: "Main", modules: { events: true } },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: replace }),
  useSearchParams: () => new URLSearchParams("year=2026&month=12&on_date=2026-12-17"),
}));
vi.mock("@uog/ui", async () => ({
  ...await vi.importActual<typeof import("@uog/ui")>("@uog/ui"),
  usePublicSiteBranding: () => site,
}));

import { PublicEventsPage } from "./public-events";

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("exposes native keyboard date buttons with selected state and no incomplete grid roles", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes("/calendar/") ? { days: [] } : { count: 0, results: [], next: null, previous: null },
  })));
  render(<PublicEventsPage />);
  const calendar = await screen.findByRole("group", { name: "December 2026 event calendar" });
  const day = within(calendar).getByRole("button", { name: "17 December 2026, no events" });
  expect(day.getAttribute("aria-pressed")).toBe("true");
  expect(within(calendar).queryByRole("gridcell")).toBeNull();
  expect(within(calendar).getAllByRole("button")).toHaveLength(31);
  day.focus();
  expect(document.activeElement).toBe(day);
  fireEvent.click(day);
  expect(replace).toHaveBeenCalledWith(expect.not.stringContaining("on_date="), { scroll: false });
});
