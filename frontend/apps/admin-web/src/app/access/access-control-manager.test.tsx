import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessControlData, AssignmentDefinition, PermissionDefinition, RoleDefinition } from "./actions";

const getAccessControlData = vi.fn();
const assignRole = vi.fn();
const revokeRoleAssignment = vi.fn();
const searchUsers = vi.fn();
const createRole = vi.fn();
const updateRole = vi.fn();
const replaceRolePermissions = vi.fn();

vi.mock("@/app/access/actions", () => ({
  getAccessControlData: (...args: unknown[]) => getAccessControlData(...args),
  assignRole: (...args: unknown[]) => assignRole(...args),
  revokeRoleAssignment: (...args: unknown[]) => revokeRoleAssignment(...args),
  searchUsers: (...args: unknown[]) => searchUsers(...args),
  createRole: (...args: unknown[]) => createRole(...args),
  updateRole: (...args: unknown[]) => updateRole(...args),
  replaceRolePermissions: (...args: unknown[]) => replaceRolePermissions(...args),
  getUserEffectivePermissions: vi.fn(),
}));
vi.mock("@/app/organizations/actions", () => ({
  getOrganizationTree: async () => ({
    ok: true,
    data: { count: 1, results: [{ id: 7, name: "College of Informatics", status: "ACTIVE", parent: null }] },
  }),
}));
vi.mock("@/app/sites/actions", () => ({
  listAllSites: async () => ({
    ok: true,
    data: [{ id: 11, name: "Informatics Site", organization_unit: 7, status: "ACTIVE" }],
  }),
}));
vi.mock("@/app/sites/user-actions", () => ({
  getSiteRoles: vi.fn(async () => []),
  createSiteUser: vi.fn(),
}));

import { AccessControlManager } from "./access-control-manager";

const EDITOR: RoleDefinition = {
  id: 4, code: "editor", name: "Editor", description: "Create and edit content.",
  is_system: true, is_active: true, permissions: ["content.pages.update"],
};
const ORG_ADMIN: RoleDefinition = {
  id: 2, code: "organization-administrator", name: "Organization Administrator", description: "",
  is_system: true, is_active: true, permissions: ["platform.users.assign_roles"],
};
const CUSTOM: RoleDefinition = {
  id: 9, code: "news-desk", name: "News desk", description: "Writes news.",
  is_system: false, is_active: true, permissions: ["content.pages.update"],
};
const PERMISSIONS: PermissionDefinition[] = [
  { id: 1, code: "content.pages.update", name: "Edit pages", description: "Change page content.", module: "content", resource_type: "page", action: "update", risk: "LOW", delegable: true, is_system: true, is_active: true },
  { id: 2, code: "content.pages.publish", name: "Publish pages", description: "Make pages public.", module: "content", resource_type: "page", action: "publish", risk: "HIGH", delegable: true, is_system: true, is_active: true },
];

function assignment(overrides: Partial<AssignmentDefinition> = {}): AssignmentDefinition {
  return {
    id: 101, user: 20, user_name: "abebe", user_email: "abebe@uog.edu.et", user_first_name: "Abebe", user_last_name: "Kebede",
    role: 4, role_name: "Editor", scope: "SITE", organization: 7, site: 11,
    assigned_at: "2026-01-02T00:00:00Z", expires_at: null, revoked_at: null,
    ...overrides,
  };
}

function loaded(overrides: Partial<AccessControlData> = {}): AccessControlData {
  return {
    permissions: { status: "ready", data: PERMISSIONS },
    roles: { status: "ready", data: [EDITOR, ORG_ADMIN, CUSTOM] },
    assignments: { status: "ready", data: [assignment()] },
    effective: {
      status: "ready",
      data: ["platform.users.view", "platform.users.assign_roles", "platform.roles.create", "platform.roles.update", "platform.roles.assign_permissions"],
    },
    callerUserId: 3,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getAccessControlData.mockResolvedValue(loaded());
});

describe("Access control", () => {
  it("shows a backend failure with its reference instead of an empty list", async () => {
    getAccessControlData.mockResolvedValue(loaded({
      assignments: { status: "error", error: { status: 500, code: "api_error", message: "Assignments failed.", details: null, requestId: "req-9" } },
    }));
    render(<AccessControlManager />);
    expect(await screen.findByText("Assignments failed. Reference req-9.")).toBeTruthy();
    expect(screen.queryByText("No one has been given access yet.")).toBeNull();
  });

  it("lists each person once with their roles and places by name, hiding removed roles", async () => {
    getAccessControlData.mockResolvedValue(loaded({
      assignments: {
        status: "ready",
        data: [
          assignment(),
          assignment({ id: 102, role: 2, role_name: "Organization Administrator", scope: "ORGANIZATION", site: null }),
          assignment({ id: 103, role: 9, role_name: "News desk", revoked_at: "2026-02-01T00:00:00Z" }),
        ],
      },
    }));
    render(<AccessControlManager />);
    expect(await screen.findByText("Abebe Kebede")).toBeTruthy();
    expect(await screen.findByText("Editor · Informatics Site")).toBeTruthy();
    expect(screen.getByText("Organization Administrator · College of Informatics")).toBeTruthy();
    expect(screen.queryByText(/News desk ·/)).toBeNull();
    expect(screen.getByText("1 person with access")).toBeTruthy();
  });

  it("gives a site role to a person found by name", async () => {
    getAccessControlData.mockResolvedValue(loaded({ assignments: { status: "ready", data: [] } }));
    searchUsers.mockResolvedValue({ ok: true, data: [{ id: 30, username: "sara", email: "sara@uog.edu.et", first_name: "Sara", last_name: "Bekele" }] });
    assignRole.mockResolvedValue({ ok: true, data: assignment({ user: 30 }) });
    render(<AccessControlManager />);

    fireEvent.click(await screen.findByRole("button", { name: "Give access" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Person" }), { target: { value: "sara" } });
    fireEvent.click(await screen.findByRole("option", { name: /Sara Bekele/ }));
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Site" }), { target: { value: "Inform" } });
    fireEvent.click(await screen.findByRole("option", { name: "Informatics Site" }));
    fireEvent.mouseDown(within(dialog).getByRole("combobox", { name: "Role" }));
    // Only roles valid on a single site are offered.
    expect(screen.queryByRole("option", { name: /Organization Administrator/ })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: /Editor/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Give access" }));

    await waitFor(() => expect(assignRole).toHaveBeenCalledWith({ user: 30, role: 4, scope: "SITE", site: 11, organization: 7 }));
    expect(await screen.findByText("Sara Bekele is now Editor on Informatics Site.")).toBeTruthy();
    expect(getAccessControlData).toHaveBeenCalledTimes(2);
  });

  it("keeps the dialog open and shows the API's reason when a grant is refused", async () => {
    searchUsers.mockResolvedValue({ ok: true, data: [{ id: 30, username: "sara", email: "", first_name: "", last_name: "" }] });
    assignRole.mockResolvedValue({ ok: false, error: { status: 403, code: "permission_denied", message: "You can only give roles within the organizations and sites you manage.", details: null, requestId: null } });
    render(<AccessControlManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Give access" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Person" }), { target: { value: "sara" } });
    fireEvent.click(await screen.findByRole("option", { name: /sara/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "An organization" }));
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Organization" }), { target: { value: "Coll" } });
    fireEvent.click(await screen.findByRole("option", { name: "College of Informatics" }));
    fireEvent.mouseDown(within(dialog).getByRole("combobox", { name: "Role" }));
    fireEvent.click(screen.getByRole("option", { name: /Organization Administrator/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Give access" }));

    expect(await within(dialog).findByText("You can only give roles within the organizations and sites you manage.")).toBeTruthy();
    expect(assignRole).toHaveBeenCalledWith({ user: 30, role: 2, scope: "ORGANIZATION", organization: 7 });
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("removes a role after confirmation", async () => {
    revokeRoleAssignment.mockResolvedValue({ ok: true, data: assignment({ revoked_at: "2026-03-01T00:00:00Z" }) });
    render(<AccessControlManager />);
    const chip = await screen.findByRole("button", { name: "Editor · Informatics Site. Remove" });
    fireEvent.click(within(chip).getByTestId("CancelIcon"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Abebe Kebede will lose Editor on Informatics Site/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove role" }));
    await waitFor(() => expect(revokeRoleAssignment).toHaveBeenCalledWith(101));
    expect(await screen.findByText("Abebe Kebede no longer has Editor on Informatics Site.")).toBeTruthy();
  });

  it("hides changes from an administrator without assign rights", async () => {
    getAccessControlData.mockResolvedValue(loaded({ effective: { status: "ready", data: ["platform.users.view"] } }));
    render(<AccessControlManager />);
    expect(await screen.findByText("Abebe Kebede")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Give access" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove$/ })).toBeNull();
  });

  it("shows built-in roles read-only and saves a custom role's permissions", async () => {
    replaceRolePermissions.mockResolvedValue({ ok: true, data: { permissions: [] } });
    render(<AccessControlManager />);
    fireEvent.click(await screen.findByRole("tab", { name: "Roles" }));

    fireEvent.click(within(screen.getByRole("group", { name: "Actions for Editor" })).getByRole("button", { name: "View" }));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/built-in role/)).toBeTruthy();
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(within(screen.getByRole("group", { name: "Actions for News desk" })).getByRole("button", { name: "Edit" }));
    dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Publish pages/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(replaceRolePermissions).toHaveBeenCalledWith("news-desk", ["content.pages.update", "content.pages.publish"]));
    expect(updateRole).not.toHaveBeenCalled();
    expect(await screen.findByText('Role "News desk" saved.')).toBeTruthy();
  });

  it("creates a role from its name without asking for a code", async () => {
    createRole.mockResolvedValue({ ok: true, data: { ...CUSTOM, id: 12, code: "web-team", name: "Web team" } });
    replaceRolePermissions.mockResolvedValue({ ok: true, data: { permissions: ["content.pages.update"] } });
    render(<AccessControlManager />);
    fireEvent.click(await screen.findByRole("tab", { name: "Roles" }));
    fireEvent.click(screen.getByRole("button", { name: "New role" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Role name/ }), { target: { value: "Web Team" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Edit pages/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create role" }));
    await waitFor(() => expect(createRole).toHaveBeenCalledWith({ code: "web-team", name: "Web Team", description: "" }));
    expect(replaceRolePermissions).toHaveBeenCalledWith("web-team", ["content.pages.update"]);
  });

  it("explains permissions in words and which roles include them", async () => {
    render(<AccessControlManager />);
    fireEvent.click(await screen.findByRole("tab", { name: "Permissions" }));
    expect(screen.getByText("Edit pages")).toBeTruthy();
    expect(screen.getByText("Editor, News desk")).toBeTruthy();
    expect(screen.getByText("No role yet")).toBeTruthy();
  });
});
