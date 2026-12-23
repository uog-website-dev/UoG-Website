import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "@uog/ui";
import type { SiteEventRecord } from "@uog/types";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  events: [] as SiteEventRecord[],
  push: vi.fn(),
}));

const actions = vi.hoisted(() => ({
  listEventStarters: vi.fn(),
  createStarterEvent: vi.fn(),
  listEventManagerDirectory: vi.fn(),
  listEventManagers: vi.fn(),
  assignEventManager: vi.fn(),
  removeEventManager: vi.fn(),
  fetchSessionRoster: vi.fn(),
  checkInToSession: vi.fn(),
  undoSessionCheckIn: vi.fn(),
  listEventSessions: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: state.push, replace: vi.fn() }),
  usePathname: () => "/sites/17/admin/events",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/sites/site-admin-frame", () => ({
  useSiteAdmin: () => ({ site: { id: 17, name: "Demo" }, permissions: state.permissions, enabledModuleCodes: ["EVENTS"] }),
}));
vi.mock("@/data/query-cache", () => ({
  useSiteQuery: (_site: number, key: string) => ({
    data: key === "events"
      ? { count: state.events.length, next: null, previous: null, results: state.events }
      : key === "event-categories" ? [] : null,
    error: null,
    isLoading: false,
  }),
}));
vi.mock("@/data/use-debounced-value", () => ({ useDebouncedValue: <T,>(value: T) => value }));
vi.mock("@/app/sites/event-actions", () => ({ listSiteEventCategories: async () => ({ ok: true, data: [] }) }));
vi.mock("@/app/sites/event-record-actions", () => ({
  eventWorkflow: vi.fn(),
  listSiteEvents: async () => ({ ok: true, data: { count: state.events.length, next: null, previous: null, results: state.events } }),
  updateSiteEvent: vi.fn(),
}));
vi.mock("@/app/sites/event-manager-actions", () => actions);
vi.mock("@/app/sites/event-session-actions", () => ({ listEventSessions: actions.listEventSessions }));
vi.mock("./site-event-editor", () => ({ SiteEventEditorPage: () => null }));

import { SiteEventsList } from "./site-events-list";
import { SiteEventsNav } from "./site-events-nav";
import { SiteEventSessionCheckIn } from "./site-event-session-checkin";
import { SiteEventManagersPanel } from "./site-event-managers";

function event(overrides: Partial<SiteEventRecord> = {}): SiteEventRecord {
  return {
    id: "e1", site: 17, title: "Research Week", slug: "research-week", summary: "", description: "",
    category: null, category_name: null, organizer_name: "", status: "PUBLISHED", lifecycle: "UPCOMING",
    starts_at: "2027-02-01T08:00:00Z", ends_at: "2027-02-01T16:00:00Z", timezone: "Africa/Addis_Ababa",
    venue: "Main Hall", format: "PHYSICAL", online_url: "", banner_asset: null, banner_url: null,
    registration_required: true, registration_capacity: 40, registration_open: true, accepts_registration: true,
    registration_summary: { confirmed: 12, waitlisted: 0 }, cancellation_notice: "", is_featured: true,
    published_at: null, cancelled_at: null, version: 3, created_at: "", updated_at: "",
    ...overrides,
  };
}

const ADMIN = ["sites.update", "events.manage_assigned"];
const MANAGER = ["sites.view", "events.manage_assigned"];

beforeEach(() => {
  Object.values(actions).forEach((fn) => fn.mockReset());
  state.push.mockReset();
  state.events = [];
});

describe("Events navigation by role", () => {
  it("shows Event Managers only their own events", () => {
    state.permissions = MANAGER;
    render(<SiteEventsNav title="My Events" />);
    const nav = screen.getByRole("navigation", { name: "Events" });
    expect(within(nav).getByRole("link", { name: "My Events" })).toBeTruthy();
    expect(within(nav).queryByRole("link", { name: "Add New Event" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Event Managers" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Event Settings" })).toBeNull();
  });

  it("gives Site Administrators the managers page", () => {
    state.permissions = ADMIN;
    render(<SiteEventsNav title="All Events" />);
    expect(screen.getByRole("link", { name: "Event Managers" }).getAttribute("href")).toBe("/sites/17/admin/events/managers");
  });
});

describe("Events list", () => {
  it("lists events with featured and registration details, and creates from a template", async () => {
    const user = userEvent.setup();
    state.permissions = ADMIN;
    state.events = [event()];
    actions.listEventStarters.mockResolvedValue({ ok: true, data: [
      { key: "conference", label: "Conference or symposium", description: "Two days.", days: 2, sessions: 11 },
    ] });
    actions.createStarterEvent.mockResolvedValue({ ok: true, data: event({ id: "new-1", status: "DRAFT" }) });
    render(<ToastProvider><SiteEventsList /></ToastProvider>);
    expect(screen.getByText("Featured")).toBeTruthy();
    expect(screen.getByText("12 / 40 registered")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: "Start from a template" })[0]);
    await user.click(await screen.findByRole("button", { name: "Use the Conference or symposium template" }));
    await waitFor(() => expect(actions.createStarterEvent).toHaveBeenCalledWith(17, "conference"));
    await waitFor(() => expect(state.push).toHaveBeenCalledWith("/sites/17/admin/events/new-1/edit"));
  });

  it("hides creation for Event Managers and explains an empty assignment list", () => {
    state.permissions = MANAGER;
    render(<ToastProvider><SiteEventsList /></ToastProvider>);
    expect(screen.queryByRole("link", { name: "Add New Event" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start from a template" })).toBeNull();
    expect(screen.getByText(/No events have been assigned to you yet/)).toBeTruthy();
  });
});

describe("Session check-in", () => {
  it("checks a scanned badge in to the selected session and updates the roster", async () => {
    const user = userEvent.setup();
    state.permissions = MANAGER;
    actions.listEventSessions.mockResolvedValue({ ok: true, data: { results: [{
      id: "s1", event: "e1", day_date: "2099-01-01", starts_at: "2099-01-01T08:00:00Z", ends_at: "2099-01-01T09:00:00Z",
      title: "Opening plenary", description: "", session_type: "KEYNOTE", venue_room: "Main hall", track: "",
      sort_order: 0, visibility: "PUBLIC", status: "SCHEDULED", public_notes: "", speaker_labels: [], version: 1, updated_at: "",
    }], conflicts: { room_conflicts: [], speaker_warnings: [] } } });
    const roster = (checked: boolean) => ({ ok: true, data: {
      session: { id: "s1", title: "Opening plenary", starts_at: "", ends_at: "", venue_room: "", status: "SCHEDULED" },
      metrics: { eligible: 1, checked_in: checked ? 1 : 0 },
      results: [{ registration: "r1", participant_name: "Selam", organization: "CMHS", display_category: "PARTICIPANT", checked_in: checked, checked_in_at: checked ? "2099-01-01T08:05:00Z" : null, method: checked ? "QR" : null }],
    } });
    actions.fetchSessionRoster.mockResolvedValueOnce(roster(false)).mockResolvedValue(roster(true));
    actions.checkInToSession.mockResolvedValue({ ok: true, data: {
      id: "a1", session: "s1", registration: "r1", participant_name: "Selam", display_category: "PARTICIPANT",
      organization: "CMHS", checked_in_at: "2099-01-01T08:05:00Z", method: "QR", replayed: false,
    } });
    render(<SiteEventSessionCheckIn siteId={17} eventId="e1" />);
    expect(await screen.findByText("0 of 1 confirmed participants checked in (0%)")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Badge QR or code" }), "signed-qr-payload{Enter}");
    await waitFor(() => expect(actions.checkInToSession).toHaveBeenCalledWith(17, "e1", "s1", { token: "signed-qr-payload" }));
    expect(await screen.findByText("Selam is checked in.")).toBeTruthy();
    expect(await screen.findByText("1 of 1 confirmed participants checked in (100%)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo check-in for Selam" })).toBeTruthy();
  });
});

describe("Event managers panel", () => {
  it("points to Users when nobody holds the Event Manager role", async () => {
    actions.listEventManagers.mockResolvedValue({ ok: true, data: [] });
    actions.listEventManagerDirectory.mockResolvedValue({ ok: true, data: [] });
    render(<ToastProvider><SiteEventManagersPanel siteId={17} eventId="e1" /></ToastProvider>);
    expect(await screen.findByText(/No one has the Event Manager role on this site yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Users" }).getAttribute("href")).toBe("/sites/17/admin/users");
  });

  it("assigns an event manager", async () => {
    const user = userEvent.setup();
    const person = { user_id: 5, name: "Meron Alemu", email: "meron@example.com", username: "meron", events: [] };
    actions.listEventManagers.mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValue({ ok: true, data: [{ ...person, assigned_at: "2027-01-01T00:00:00Z" }] });
    actions.listEventManagerDirectory.mockResolvedValue({ ok: true, data: [person] });
    actions.assignEventManager.mockResolvedValue({ ok: true, data: { ...person, assigned_at: "2027-01-01T00:00:00Z" } });
    render(<ToastProvider><SiteEventManagersPanel siteId={17} eventId="e1" /></ToastProvider>);
    await user.click(await screen.findByRole("combobox", { name: "Add an event manager" }));
    await user.click(await screen.findByRole("option", { name: /Meron Alemu/ }));
    await user.click(screen.getByRole("button", { name: "Assign" }));
    await waitFor(() => expect(actions.assignEventManager).toHaveBeenCalledWith(17, "e1", 5));
    expect(await screen.findByRole("button", { name: "Remove Meron Alemu from this event" })).toBeTruthy();
  });
});
