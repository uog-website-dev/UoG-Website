"use client";

/**
 * Access control: who holds which role, where, and what each role allows.
 * Every change goes through the authorization API, which re-checks the
 * caller's own authority; the buttons shown here only reflect it.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import PersonAddAlt1OutlinedIcon from "@mui/icons-material/PersonAddAlt1Outlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { ConfirmDialog, DataTable, Pagination, SelectFilter, TextFilter } from "@uog/ui";
import type { Organization, Site } from "@uog/types";
import { ApiError } from "@uog/api-client";

import { getAccessControlData, revokeRoleAssignment } from "@/app/access/actions";
import type { AccessControlData, AssignmentDefinition, PermissionDefinition, RoleDefinition, UserIdentity } from "@/app/access/actions";
import { getOrganizationTree } from "@/app/organizations/actions";
import { listAllSites } from "@/app/sites/actions";
import { DateCell, RowActions, StatusChip, TitleCell } from "@/admin/list-table";
import { SiteUserCreate } from "@/sites/site-user-create";

import {
  areaLabel,
  assignmentPerson,
  failureText,
  isActiveAssignment,
  placeLabel,
  riskTone,
} from "./access-shared";
import type { PlaceNames } from "./access-shared";
import { AssignRoleDialog } from "./assign-role-dialog";
import { RoleDialog } from "./role-dialog";

const PAGE_SIZE = 25;

type TabKey = "people" | "roles" | "permissions";

interface Person {
  id: number;
  name: string;
  username: string;
  email: string;
  assignments: AssignmentDefinition[];
  since: string;
}

function PanelHeader({ title, summary, actions }: { title: string; summary: string; actions?: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5, px: { xs: 2, sm: 3 }, py: 2 }}>
      <Box>
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary" aria-live="polite">{summary}</Typography>
      </Box>
      {actions ? <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", justifyContent: "flex-end" }}>{actions}</Box> : null}
    </Box>
  );
}

function Filters({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ borderTop: 1, borderColor: "divider", p: { xs: 1.5, sm: 2.5 }, display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr 1fr" }, alignItems: "start" }}>
      {children}
    </Box>
  );
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function AccessControlManager() {
  const [data, setData] = useState<AccessControlData | null>(null);
  const [tab, setTab] = useState<TabKey>("people");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [sites, setSites] = useState<Site[]>([]);

  const refresh = useCallback(async () => {
    setData(await getAccessControlData({ scope: "PLATFORM" }));
  }, []);

  useEffect(() => {
    void refresh();
    // Names for organizations and sites. Without view access these stay empty
    // and places fall back to their numbers; nothing else depends on them.
    void getOrganizationTree().then((result) => { if (result.ok) setOrganizations(result.data.results); });
    void listAllSites().then((result) => { if (result.ok) setSites(result.data); });
  }, [refresh]);

  const roles = useMemo(() => (data?.roles.status === "ready" ? data.roles.data : []), [data]);
  const permissions = useMemo(() => (data?.permissions.status === "ready" ? data.permissions.data : []), [data]);
  const assignments = useMemo(() => (data?.assignments.status === "ready" ? data.assignments.data : []), [data]);
  const effective = useMemo(() => (data?.effective.status === "ready" ? data.effective.data : []), [data]);
  const callerUserId = data?.callerUserId ?? null;

  // What the signed-in administrator may attempt: a platform-wide grant, or a
  // role they hold anywhere. The API decides whether the exact change is allowed.
  const can = useMemo(() => {
    const held = new Set<string>(effective);
    const roleById = new Map(roles.map((role) => [role.id, role]));
    for (const assignment of assignments) {
      if (assignment.user !== callerUserId || !isActiveAssignment(assignment)) continue;
      for (const code of roleById.get(assignment.role)?.permissions ?? []) held.add(code);
    }
    return (code: string) => held.has(code);
  }, [effective, roles, assignments, callerUserId]);
  const canAssign = can("platform.users.assign_roles");
  const canAssignPlatform = effective.includes("platform.users.assign_roles");

  const names: PlaceNames = useMemo(() => ({
    organizations: new Map(organizations.map((item) => [item.id, item])),
    sites: new Map(sites.map((item) => [item.id, item])),
  }), [organizations, sites]);

  const [assigning, setAssigning] = useState<{ person: UserIdentity | null } | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDefinition | "new" | null>(null);

  function done(message: string) {
    setNotice({ tone: "success", text: message });
    void refresh();
  }

  const header = (
    <Tabs
      value={tab}
      onChange={(_, value: TabKey) => setTab(value)}
      aria-label="Access control sections"
      sx={{ px: { xs: 1, sm: 2 }, borderBottom: 1, borderColor: "divider" }}
    >
      <Tab value="people" label="People" />
      <Tab value="roles" label="Roles" />
      <Tab value="permissions" label="Permissions" />
    </Tabs>
  );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
      {notice ? (
        <Alert severity={notice.tone} onClose={() => setNotice(null)} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.text}
        </Alert>
      ) : null}
      {data?.effective.status === "error" ? (
        <Alert severity="warning">Your own access could not be checked, so changes are hidden. {failureText(data.effective.error)}</Alert>
      ) : null}

      <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 3 }}>
        {header}
        {tab === "people" ? (
          <PeoplePanel
            data={data}
            roles={roles}
            assignments={assignments}
            names={names}
            callerUserId={callerUserId}
            canAssign={canAssign}
            onGive={(person) => setAssigning({ person })}
            onCreateUser={() => setCreatingUser(true)}
            onChanged={done}
          />
        ) : null}
        {tab === "roles" ? (
          <RolesPanel
            data={data}
            roles={roles}
            assignments={assignments}
            canCreate={can("platform.roles.create")}
            onOpen={(role) => setEditingRole(role)}
            onCreate={() => setEditingRole("new")}
            canEdit={can("platform.roles.update") || can("platform.roles.assign_permissions")}
          />
        ) : null}
        {tab === "permissions" ? <PermissionsPanel data={data} permissions={permissions} roles={roles} /> : null}
      </Paper>

      {assigning ? (
        <AssignRoleDialog
          roles={roles}
          assignments={assignments}
          organizations={organizations}
          sites={sites}
          person={assigning.person}
          canAssignPlatform={canAssignPlatform}
          callerUserId={callerUserId}
          onClose={() => setAssigning(null)}
          onAssigned={(message) => { setAssigning(null); done(message); }}
        />
      ) : null}
      {creatingUser ? (
        <SiteUserCreate
          sites={sites}
          onClose={() => setCreatingUser(false)}
          onCreated={(username, siteName) => { setCreatingUser(false); done(`Created ${username} with access to ${siteName}.`); }}
        />
      ) : null}
      {editingRole ? (
        <RoleDialog
          role={editingRole === "new" ? null : editingRole}
          permissions={permissions}
          canCreate={can("platform.roles.create")}
          canUpdate={can("platform.roles.update")}
          canSetPermissions={can("platform.roles.assign_permissions")}
          onClose={() => setEditingRole(null)}
          onSaved={(message) => { setEditingRole(null); done(message); }}
        />
      ) : null}
    </Box>
  );
}

function sectionError(section: { status: string; error?: Parameters<typeof failureText>[0] } | undefined) {
  return section?.status === "error" && section.error ? (
    <Box sx={{ borderTop: 1, borderColor: "divider", p: { xs: 2, sm: 3 } }}>
      <Alert severity="error">{failureText(section.error)}</Alert>
    </Box>
  ) : null;
}

function PeoplePanel({
  data,
  roles,
  assignments,
  names,
  callerUserId,
  canAssign,
  onGive,
  onCreateUser,
  onChanged,
}: {
  data: AccessControlData | null;
  roles: RoleDefinition[];
  assignments: AssignmentDefinition[];
  names: PlaceNames;
  callerUserId: number | null;
  canAssign: boolean;
  onGive: (person: UserIdentity | null) => void;
  onCreateUser: () => void;
  onChanged: (message: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [placeFilter, setPlaceFilter] = useState("");
  const [page, setPage] = useState(1);
  const [removing, setRemoving] = useState<AssignmentDefinition | null>(null);
  const [removeError, setRemoveError] = useState<ApiError | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const people = useMemo(() => {
    const byUser = new Map<number, Person>();
    for (const assignment of assignments) {
      if (!isActiveAssignment(assignment)) continue;
      const person = byUser.get(assignment.user) ?? {
        id: assignment.user,
        name: assignmentPerson(assignment),
        username: assignment.user_name,
        email: assignment.user_email ?? "",
        assignments: [],
        since: assignment.assigned_at,
      };
      person.assignments.push(assignment);
      if (assignment.assigned_at < person.since) person.since = assignment.assigned_at;
      byUser.set(assignment.user, person);
    }
    return [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [assignments]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return people.filter((person) => {
      if (term && ![person.name, person.username, person.email].some((value) => value.toLowerCase().includes(term))) return false;
      if (roleFilter && !person.assignments.some((item) => String(item.role) === roleFilter)) return false;
      if (placeFilter && !person.assignments.some((item) => item.scope === placeFilter)) return false;
      return true;
    });
  }, [people, search, roleFilter, placeFilter]);
  useEffect(() => setPage(1), [search, roleFilter, placeFilter]);
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      const result = await revokeRoleAssignment(removing.id);
      if (!result.ok) { setRemoveError(new ApiError(failureText(result.error), result.error.status)); return; }
      const message = `${assignmentPerson(removing)} no longer has ${removing.role_name} on ${placeLabel(removing, names)}.`;
      setRemoving(null);
      onChanged(message);
    } catch {
      setRemoveError(new ApiError("Could not confirm the change. Refresh the page before trying again.", 0));
    } finally {
      setRemoveBusy(false);
    }
  }

  const loading = data === null;
  const summary = loading ? "Loading people…" : `${filtered.length} ${filtered.length === 1 ? "person" : "people"} with access`;

  return (
    <>
      <PanelHeader
        title="People with access"
        summary={summary}
        actions={canAssign ? (
          <>
            <Button variant="outlined" startIcon={<PersonAddAlt1OutlinedIcon />} onClick={onCreateUser}>Create user</Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => onGive(null)}>Give access</Button>
          </>
        ) : undefined}
      />
      <Filters>
        <TextFilter label="Search" value={search} onChange={setSearch} placeholder="Name, email or username" />
        <SelectFilter
          label="Role"
          value={roleFilter}
          onChange={setRoleFilter}
          allLabel="Any role"
          options={roles.map((role) => ({ value: String(role.id), label: role.name }))}
        />
        <SelectFilter
          label="Where"
          value={placeFilter}
          onChange={setPlaceFilter}
          allLabel="Anywhere"
          options={[
            { value: "PLATFORM", label: "Whole platform" },
            { value: "ORGANIZATION", label: "Organizations" },
            { value: "SITE", label: "Sites" },
          ]}
        />
      </Filters>
      {sectionError(data?.assignments)}
      {data?.assignments.status === "error" ? null : (
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<Person>
            caption="People with access"
            loading={loading}
            rows={rows}
            getRowKey={(row) => row.id}
            emptyState={
              <Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>
                {people.length === 0 ? "No one has been given access yet." : "No one matches these filters."}
              </Typography>
            }
            columns={[
              {
                field: "name",
                header: "Person",
                wrap: true,
                minWidth: 220,
                render: (row) => (
                  <TitleCell
                    title={row.name}
                    secondary={<span>{[row.email, row.username !== row.name ? row.username : null].filter(Boolean).join(" · ")}</span>}
                    badges={row.id === callerUserId ? <Chip size="small" label="You" variant="outlined" /> : null}
                  />
                ),
              },
              {
                field: "access",
                header: "Roles",
                wrap: true,
                minWidth: 300,
                render: (row) => (
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
                    {row.assignments.map((assignment) => {
                      const place = placeLabel(assignment, names);
                      const removable = canAssign && row.id !== callerUserId;
                      const label = `${assignment.role_name} · ${place}`;
                      return (
                        <Tooltip key={assignment.id} title={assignment.expires_at ? `Ends ${new Date(assignment.expires_at).toLocaleDateString()}` : ""}>
                          <Chip
                            size="small"
                            label={label}
                            color={assignment.scope === "PLATFORM" ? "primary" : "default"}
                            variant={assignment.scope === "PLATFORM" ? "filled" : "outlined"}
                            onDelete={removable ? () => { setRemoveError(null); setRemoving(assignment); } : undefined}
                            aria-label={removable ? `${label}. Remove` : label}
                          />
                        </Tooltip>
                      );
                    })}
                  </Box>
                ),
              },
              {
                field: "since",
                header: "Since",
                render: (row) => <DateCell value={row.since} />,
              },
            ]}
            renderActions={canAssign ? (row) => (
              <RowActions
                title={row.name}
                primary={
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddIcon />}
                    disabled={row.id === callerUserId}
                    onClick={() => onGive({
                      id: row.id,
                      username: row.username,
                      email: row.email,
                      first_name: row.assignments[0]?.user_first_name ?? "",
                      last_name: row.assignments[0]?.user_last_name ?? "",
                    })}
                  >
                    Add role
                  </Button>
                }
                secondary={null}
              />
            ) : undefined}
          />
          {filtered.length > PAGE_SIZE ? (
            <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
              <Pagination page={page} count={filtered.length} pageSize={PAGE_SIZE} onPageChange={setPage} label="People pages" />
            </Box>
          ) : null}
        </Box>
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this role?"
        description={removing ? `${assignmentPerson(removing)} will lose ${removing.role_name} on ${placeLabel(removing, names)}. Their account and other roles stay as they are.` : ""}
        confirmLabel="Remove role"
        confirmColor="error"
        pending={removeBusy}
        error={removeError}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}

interface RoleRow extends RoleDefinition {
  holders: number;
}

function RolesPanel({
  data,
  roles,
  assignments,
  canCreate,
  canEdit,
  onOpen,
  onCreate,
}: {
  data: AccessControlData | null;
  roles: RoleDefinition[];
  assignments: AssignmentDefinition[];
  canCreate: boolean;
  canEdit: boolean;
  onOpen: (role: RoleDefinition) => void;
  onCreate: () => void;
}) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");

  const rows: RoleRow[] = useMemo(() => {
    const holders = new Map<number, Set<number>>();
    for (const assignment of assignments) {
      if (!isActiveAssignment(assignment)) continue;
      const set = holders.get(assignment.role) ?? new Set<number>();
      set.add(assignment.user);
      holders.set(assignment.role, set);
    }
    const term = search.trim().toLowerCase();
    return roles
      .filter((role) => !term || role.name.toLowerCase().includes(term) || role.description.toLowerCase().includes(term))
      .filter((role) => !kind || (kind === "builtin" ? role.is_system : !role.is_system))
      .filter((role) => !status || (status === "active" ? role.is_active : !role.is_active))
      .map((role) => ({ ...role, holders: holders.get(role.id)?.size ?? 0 }));
  }, [roles, assignments, search, kind, status]);

  return (
    <>
      <PanelHeader
        title="Roles"
        summary={data === null ? "Loading roles…" : `${plural(rows.length, "role")}. A role is a named set of permissions.`}
        actions={canCreate ? <Button variant="contained" startIcon={<AddIcon />} onClick={onCreate}>New role</Button> : undefined}
      />
      <Filters>
        <TextFilter label="Search" value={search} onChange={setSearch} placeholder="Role name or description" />
        <SelectFilter label="Type" value={kind} onChange={setKind} allLabel="Any type" options={[{ value: "builtin", label: "Built-in" }, { value: "custom", label: "Custom" }]} />
        <SelectFilter label="Status" value={status} onChange={setStatus} allLabel="Any status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
      </Filters>
      {sectionError(data?.roles)}
      {data?.roles.status === "error" ? null : (
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<RoleRow>
            caption="Roles"
            loading={data === null}
            rows={rows}
            getRowKey={(row) => row.id}
            emptyState={<Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>No roles match these filters.</Typography>}
            columns={[
              {
                field: "name",
                header: "Role",
                wrap: true,
                minWidth: 260,
                render: (row) => <TitleCell title={row.name} secondary={row.description || undefined} />,
              },
              {
                field: "type",
                header: "Type",
                render: (row) => <Typography variant="body2">{row.is_system ? "Built-in" : "Custom"}</Typography>,
              },
              {
                field: "status",
                header: "Status",
                render: (row) => <StatusChip label={row.is_active ? "Active" : "Inactive"} tone={row.is_active ? "success" : "default"} />,
              },
              {
                field: "permissions",
                header: "Permissions",
                align: "right",
                render: (row) => <Typography variant="body2">{row.permissions.length}</Typography>,
              },
              {
                field: "holders",
                header: "People",
                align: "right",
                render: (row) => <Typography variant="body2">{row.holders}</Typography>,
              },
            ]}
            renderActions={(row) => {
              const editable = !row.is_system && canEdit;
              return (
                <RowActions
                  title={row.name}
                  primary={
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={editable ? <EditOutlinedIcon /> : <VisibilityOutlinedIcon />}
                      onClick={() => onOpen(row)}
                    >
                      {editable ? "Edit" : "View"}
                    </Button>
                  }
                  secondary={null}
                />
              );
            }}
          />
        </Box>
      )}
    </>
  );
}

function PermissionsPanel({ data, permissions, roles }: { data: AccessControlData | null; permissions: PermissionDefinition[]; roles: RoleDefinition[] }) {
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [risk, setRisk] = useState("");
  const [page, setPage] = useState(1);

  const holders = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const role of roles) for (const code of role.permissions) map.set(code, [...(map.get(code) ?? []), role.name]);
    return map;
  }, [roles]);
  const areas = useMemo(
    () => [...new Set(permissions.map((permission) => permission.module))].sort().map((value) => ({ value, label: areaLabel(value) })),
    [permissions],
  );
  const risks = useMemo(
    () => [...new Set(permissions.map((permission) => permission.risk))].map((value) => ({ value, label: value.charAt(0) + value.slice(1).toLowerCase() })),
    [permissions],
  );
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return permissions
      .filter((permission) => permission.is_active)
      .filter((permission) => !term || permission.name.toLowerCase().includes(term) || permission.description.toLowerCase().includes(term))
      .filter((permission) => !area || permission.module === area)
      .filter((permission) => !risk || permission.risk === risk)
      .sort((a, b) => areaLabel(a.module).localeCompare(areaLabel(b.module)) || a.name.localeCompare(b.name));
  }, [permissions, search, area, risk]);
  useEffect(() => setPage(1), [search, area, risk]);
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <PanelHeader
        title="Permissions"
        summary={data === null ? "Loading permissions…" : `${plural(filtered.length, "permission")}. Permissions are fixed; group them into roles to give them to people.`}
      />
      <Filters>
        <TextFilter label="Search" value={search} onChange={setSearch} placeholder="What the permission allows" />
        <SelectFilter label="Area" value={area} onChange={setArea} allLabel="Any area" options={areas} />
        <SelectFilter label="Risk" value={risk} onChange={setRisk} allLabel="Any risk" options={risks} />
      </Filters>
      {sectionError(data?.permissions)}
      {data?.permissions.status === "error" ? null : (
        <Box sx={{ borderTop: 1, borderColor: "divider", overflowX: "auto" }}>
          <DataTable<PermissionDefinition>
            caption="Permissions"
            loading={data === null}
            rows={rows}
            getRowKey={(row) => row.code}
            emptyState={<Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>No permissions match these filters.</Typography>}
            columns={[
              {
                field: "name",
                header: "Permission",
                wrap: true,
                minWidth: 280,
                render: (row) => <TitleCell title={row.name} secondary={row.description || undefined} />,
              },
              { field: "area", header: "Area", render: (row) => <Typography variant="body2">{areaLabel(row.module)}</Typography> },
              {
                field: "risk",
                header: "Risk",
                render: (row) => <StatusChip label={row.risk.charAt(0) + row.risk.slice(1).toLowerCase()} tone={riskTone(row.risk)} />,
              },
              {
                field: "roles",
                header: "Included in",
                wrap: true,
                minWidth: 200,
                render: (row) => {
                  const names = holders.get(row.code) ?? [];
                  return names.length
                    ? <Typography variant="body2">{names.join(", ")}</Typography>
                    : <Typography variant="body2" color="text.secondary">No role yet</Typography>;
                },
              },
            ]}
          />
          {filtered.length > PAGE_SIZE ? (
            <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: "divider" }}>
              <Pagination page={page} count={filtered.length} pageSize={PAGE_SIZE} onPageChange={setPage} label="Permission pages" />
            </Box>
          ) : null}
        </Box>
      )}
    </>
  );
}
