import { fireEvent } from "@testing-library/react";
import { render, screen, waitFor } from "@/test/render";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loadAuditEvents = vi.fn();
const loadAuditAccess = vi.fn();
const loadAuditIntegrity = vi.fn();
const exportAuditHistory = vi.fn();

vi.mock("@/app/audit/actions", () => ({
  loadAuditEvents: (...args: unknown[]) => loadAuditEvents(...args),
  loadAuditAccess: (...args: unknown[]) => loadAuditAccess(...args),
  loadAuditIntegrity: () => loadAuditIntegrity(),
  exportAuditHistory: (...args: unknown[]) => exportAuditHistory(...args),
}));

import { AuditWorkspace } from "./audit-workspace";

describe("AuditWorkspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadAuditEvents.mockResolvedValue({
      ok: true,
      data: {
        count: 1,
        next: null,
        previous: null,
        results: [{
          id: 4,
          timestamp: "2026-12-29T08:00:00Z",
          actor_kind: "USER",
          actor_id: "12",
          action: "PAGE_PUBLISHED",
          entity_type: "cms.page",
          entity_id: "page-1",
          site_id: 7,
          site_name: "College of Informatics",
          request_id: null,
          ip: null,
          before: { status: "DRAFT" },
          after: { status: "PUBLISHED" },
          changed_fields: ["status"],
          prev_hash: "0".repeat(64),
          entry_hash: "a".repeat(64),
        }],
      },
    });
    loadAuditAccess.mockResolvedValue({ ok: true, data: { count: 0, next: null, previous: null, results: [] } });
    loadAuditIntegrity.mockResolvedValue({
      ok: true,
      data: {
        ok: true,
        monitor: { daily: { checked_at: new Date().toISOString(), ok: true, archive: "not configured" },
          access: { checked_at: new Date().toISOString(), ok: true, flagged: 2, notification: "log" } },
        changes: { ok: true, checked: 1, broken_id: null, detail: "The audit chain is intact." },
        access: { ok: true, checked: 0, broken_id: null, detail: "The access audit chain is intact." },
      },
    });
  });

  it("shows the sealed change and the integrity result", async () => {
    render(<AuditWorkspace canExport />);
    expect(await screen.findByText("PAGE PUBLISHED")).toBeTruthy();
    expect(screen.getByText("College of Informatics")).toBeTruthy();
    expect(screen.queryByText("Site ID")).toBeNull();
    expect(loadAuditIntegrity).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Verify integrity" }));
    expect(await screen.findByText(/history was intact/i)).toBeTruthy();
    expect(screen.getByText(/Archive not configured/)).toBeTruthy();
    expect(screen.getByText(/2 groups flagged/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeTruthy();
    await waitFor(() => expect(loadAuditEvents).toHaveBeenCalled());
  });
  it("isolates Site navigation and ignores late results", async () => {
    let finish!: (value: unknown) => void;
    loadAuditEvents.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<AuditWorkspace siteId={1} canExport={false} />);
    await waitFor(() => expect(loadAuditEvents).toHaveBeenCalled());
    view.rerender(<AuditWorkspace siteId={7} canExport={false} />);
    expect(await screen.findByText("PAGE PUBLISHED")).toBeTruthy();
    finish({ ok: true, data: { results: [], count: 0 } });
    await waitFor(() => expect(screen.getByText("PAGE PUBLISHED")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Verify integrity" })).toBeNull();
    expect(loadAuditIntegrity).not.toHaveBeenCalled();
  });

  it("filters and inspects access decisions and traces a request", async () => {
    const request = "d6b767f5-7a8b-4e18-980c-ce1eb7436c26";
    loadAuditAccess.mockResolvedValue({ ok: true, data: { count: 1, results: [{
      id: 1, timestamp: "2026-12-29T08:00:00Z", action: "PERMISSION_CHECKED", outcome: "DENY",
      actor_id: "12", site_id: "7", site_name: "College of Informatics", permission_code: "pages.edit", scope: "SITE", request_id: request, details: {},
    }] } });
    render(<AuditWorkspace siteId={7} canExport />);
    fireEvent.click(screen.getByRole("tab", { name: "Access" }));
    expect(await screen.findByText("DENY")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    fireEvent.click(await screen.findByRole("button", { name: "Trace this request" }));
    await waitFor(() => expect(loadAuditAccess).toHaveBeenLastCalledWith(expect.objectContaining({ request_id: request }), 7));
    fireEvent.click(await screen.findByRole("tab", { name: "Changes" }));
    await waitFor(() => expect(loadAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ request_id: request }), 7));
  });
});
