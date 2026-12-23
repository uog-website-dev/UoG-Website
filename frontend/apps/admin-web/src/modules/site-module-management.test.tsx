import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@uog/ui";

import type { ModuleActivationSummary, SiteActivationRow } from "./bulk-contract";

const listSiteModuleActivation = vi.fn();
const previewModuleOperation = vi.fn();
const getOrganizationTree = vi.fn();

vi.mock("@/app/modules/actions", () => ({
  listSiteModuleActivation: (...args: unknown[]) => listSiteModuleActivation(...args),
  previewModuleOperation: (...args: unknown[]) => previewModuleOperation(...args),
  applyModuleOperation: vi.fn(),
}));
vi.mock("@/app/organizations/actions", () => ({
  getOrganizationTree: (...args: unknown[]) => getOrganizationTree(...args),
}));

import { SiteModuleManagement } from "./site-module-management";

const MODULES: ModuleActivationSummary[] = ["PAGES", "POSTS"].map((code, index): ModuleActivationSummary => ({
  id: index + 1, code, name: code, description: "", status: "IMPLEMENTED", implementation_status: "AVAILABLE",
  is_shipped: true, platform_enabled: true, enabled_sites: 1, disabled_sites: 0, eligible_sites: 3, total_sites: 3,
  requires: [], required_by: [], updated_at: "2026-11-04T00:00:00Z",
})).concat([{
  id: 9, code: "EVENTS", name: "Events", description: "", status: "PLANNED", implementation_status: "PLANNED",
  is_shipped: false, platform_enabled: false, enabled_sites: 0, disabled_sites: 0, eligible_sites: 0, total_sites: 3,
  requires: [], required_by: [], updated_at: "2026-11-04T00:00:00Z",
}]);

function site(id: number, code: string, modules: SiteActivationRow["modules"] = {}): SiteActivationRow {
  return { id, code, name: `${code} Site`, status: "ACTIVE", organization: { id: 6, code: "CI", name: "Informatics" }, modules };
}

const ROWS = [site(2, "INF", { PAGES: "ENABLED" }), site(3, "MED", { PAGES: "ENABLED", POSTS: "DISABLED" })];

function page(results: SiteActivationRow[], count = results.length) {
  return { ok: true, data: { count, next: null, previous: null, results } };
}

function renderScreen() {
  const props = { modules: MODULES, onApplied: vi.fn(), onShowHistory: vi.fn() };
  render(
    <ToastProvider>
      <SiteModuleManagement {...props} />
    </ToastProvider>,
  );
  return props;
}

async function chooseBulkModule(name: string) {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Module" }));
  fireEvent.click(await screen.findByRole("option", { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  listSiteModuleActivation.mockResolvedValue(page(ROWS));
  getOrganizationTree.mockResolvedValue({
    ok: true,
    data: {
      count: 2,
      results: [
        { id: 5, code: "UOG", name: "University", parent: null },
        { id: 6, code: "CI", name: "Informatics", parent: 5 },
      ],
    },
  });
  previewModuleOperation.mockResolvedValue({ ok: false, error: { status: 400, code: "x", message: "stop", details: null, requestId: null } });
});

describe("SiteModuleManagement", () => {
  it("shows each Site's modules as switches, with planned modules left out", async () => {
    renderScreen();
    const table = await screen.findByRole("table", { name: "Sites and module activation" });
    await within(table).findByText("INF Site");
    expect((screen.getByRole("checkbox", { name: "PAGES on MED Site" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "POSTS on MED Site" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("checkbox", { name: "POSTS on INF Site" }) as HTMLInputElement).checked).toBe(false);
    expect(within(table).queryByText("Events")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Events on/ })).toBeNull();
  });

  it("checks one module on one Site when its switch is flipped", async () => {
    renderScreen();
    await screen.findByText("INF Site");
    fireEvent.click(screen.getByRole("checkbox", { name: "POSTS on INF Site" }));
    await waitFor(() =>
      expect(previewModuleOperation).toHaveBeenCalledWith({
        action: "ENABLE", modules: ["POSTS"], scope: { type: "SITE", site_ids: [2] },
      }),
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("asks before turning a module off on a Site", async () => {
    renderScreen();
    await screen.findByText("INF Site");
    fireEvent.click(screen.getByRole("checkbox", { name: "PAGES on MED Site" }));
    await waitFor(() =>
      expect(previewModuleOperation).toHaveBeenCalledWith({
        action: "DISABLE", modules: ["PAGES"], scope: { type: "SITE", site_ids: [3] },
      }),
    );
  });

  it("changes a module on exactly the selected Sites", async () => {
    renderScreen();
    await screen.findByText("INF Site");
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select INF Site" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select MED Site" }));
    expect(screen.getByText("2 sites selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn on" })).toHaveProperty("disabled", true);
    await chooseBulkModule("POSTS");
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() =>
      expect(previewModuleOperation).toHaveBeenCalledWith({
        action: "ENABLE", modules: ["POSTS"], scope: { type: "SELECTED", site_ids: [2, 3] },
      }),
    );
  });

  it("uses one Site scope for a single selection", async () => {
    renderScreen();
    await screen.findByText("INF Site");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select MED Site" }));
    await chooseBulkModule("PAGES");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() =>
      expect(previewModuleOperation).toHaveBeenCalledWith({
        action: "DISABLE", modules: ["PAGES"], scope: { type: "SITE", site_ids: [3] },
      }),
    );
  });

  it("distinguishes the visible page from every matching Site", async () => {
    listSiteModuleActivation.mockResolvedValue(page(ROWS, 45));
    renderScreen();
    await screen.findByText("INF Site");
    fireEvent.change(screen.getByLabelText("Site"), { target: { value: "med" } });
    fireEvent.submit(screen.getByRole("search"));
    await waitFor(() => expect(listSiteModuleActivation).toHaveBeenLastCalledWith({ search: "med", page: 1 }));
    await screen.findByText("INF Site");

    fireEvent.click(screen.getByRole("checkbox", { name: "Select every site on this page" }));
    expect(screen.getByText("2 sites selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Select all 45 sites matching the filters" }));
    expect(screen.getByText(/All 45 sites matching the filters selected/)).toBeTruthy();

    await chooseBulkModule("POSTS");
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() =>
      expect(previewModuleOperation).toHaveBeenCalledWith({
        action: "ENABLE", modules: ["POSTS"], scope: { type: "FILTER", filters: { search: "med" } },
      }),
    );
  });

  it("targets an Organization and its sub-organizations through the filters", async () => {
    listSiteModuleActivation.mockResolvedValue(page(ROWS, 45));
    renderScreen();
    await screen.findByText("INF Site");
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Organization" }));
    fireEvent.click(await screen.findByRole("option", { name: /Informatics/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Include sub-organizations" }));
    fireEvent.submit(screen.getByRole("search"));
    await waitFor(() =>
      expect(listSiteModuleActivation).toHaveBeenLastCalledWith({ organization: 6, include_descendants: true, page: 1 }),
    );
    await screen.findByText("INF Site");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select every site on this page" }));
    fireEvent.click(screen.getByRole("button", { name: "Select all 45 sites matching the filters" }));
    await chooseBulkModule("POSTS");
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() =>
      expect(previewModuleOperation).toHaveBeenCalledWith({
        action: "ENABLE", modules: ["POSTS"], scope: { type: "FILTER", filters: { organization: 6, include_descendants: true } },
      }),
    );
  });

  it("shows a failed Site read with a retry", async () => {
    listSiteModuleActivation.mockResolvedValueOnce({ ok: false, error: { status: 500, code: "api_error", message: "Down.", details: null, requestId: "r" } });
    renderScreen();
    expect(await screen.findByText("Down.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("INF Site")).toBeTruthy();
  });
});
