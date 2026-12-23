import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const users = vi.fn();
const roleList = vi.fn();
vi.mock("@/app/sites/user-actions", () => ({
  createSiteUser: vi.fn(),
  assignSiteRole: vi.fn(),
  searchSiteUsers: vi.fn(async () => []),
  revokeSiteRole: vi.fn(),
}));
// Reads go through the same-origin GET client and return ActionResults.
vi.mock("@/data/read-client", () => ({
  loadSiteRoles: async (...args: unknown[]) => ({ ok: true, data: await roleList(...args) }),
  loadSiteUsers: async (...args: unknown[]) => ({ ok: true, data: await users(...args) }),
}));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "11" }) }));
vi.mock("@/sites/site-admin-frame", () => ({
  SiteSection: ({ children }: { children: React.ReactNode }) => children,
  useSiteAdmin: () => ({ site: { id: 11, name: "Informatics", organizationId: 7 } }),
}));
import SiteUsersPage from "../app/sites/[id]/admin/users/page";

const person = (id: number, name: string) => ({
  user: id, user_name: name, user_first_name: name.toUpperCase(), user_last_name: "", user_email: "", profile_picture: "",
  assignments: [{ id: id * 10, role_name: "Editor", assigned_at: "2026-01-01T00:00:00Z", user_name: name }],
});

beforeEach(() => {
  vi.clearAllMocks();
  roleList.mockResolvedValue([{ id: 2, code: "editor", name: "Editor", permissions: [], assignable: true }]);
  users.mockResolvedValue({ results: [person(1, "abebe")], count: 1 });
});

it("loads Site roles once and applies search after typing pauses", async () => {
  render(<SiteUsersPage />);
  expect(await screen.findByText("ABEBE")).toBeTruthy();
  expect(users).toHaveBeenCalledTimes(1);

  const field = screen.getByRole("textbox", { name: "Search" });
  vi.useFakeTimers();
  try {
    for (const value of ["a", "ab", "abe", "abeb", "abebe"]) fireEvent.change(field, { target: { value } });
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(users).toHaveBeenCalledTimes(1); // still typing
    await act(async () => { vi.advanceTimersByTime(250); });
  } finally {
    vi.useRealTimers();
  }
  await waitFor(() => expect(users).toHaveBeenCalledTimes(2));
  expect(users).toHaveBeenLastCalledWith(11, { search: "abebe", page: 1, role: "", ordering: "name" }, expect.any(AbortSignal));
  // Roles do not depend on the search, so typing never re-requests them.
  expect(roleList).toHaveBeenCalledTimes(1);
});

it("cancels a superseded directory read", async () => {
  render(<SiteUsersPage />);
  expect(await screen.findByText("ABEBE")).toBeTruthy();
  const signals: AbortSignal[] = [];
  users.mockImplementation((_site: number, _query: unknown, signal: AbortSignal) => { signals.push(signal); return new Promise(() => {}); });
  const field = screen.getByRole("textbox", { name: "Search" });
  fireEvent.change(field, { target: { value: "ab" } });
  await waitFor(() => expect(signals).toHaveLength(1));
  fireEvent.change(field, { target: { value: "" } });
  await waitFor(() => expect(signals).toHaveLength(2));
  expect(signals[0]!.aborted).toBe(true);
  expect(signals[1]!.aborted).toBe(false);
});

it("keeps the current rows visible while the next filter loads", async () => {
  render(<SiteUsersPage />);
  expect(await screen.findByText("ABEBE")).toBeTruthy();
  let finish!: (value: unknown) => void;
  users.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  fireEvent.change(screen.getByRole("textbox", { name: "Search" }), { target: { value: "k" } });
  await waitFor(() => expect(users).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole("table", { name: "Site users" }).closest("[aria-busy]")?.getAttribute("aria-busy")).toBe("true"));
  expect(screen.getByText("ABEBE")).toBeTruthy();
  expect(screen.queryByLabelText("Loading users")).toBeNull();
  await act(async () => { finish({ results: [person(2, "kebede")], count: 1 }); });
  expect(await screen.findByText("KEBEDE")).toBeTruthy();
  expect(screen.queryByText("ABEBE")).toBeNull();
});
