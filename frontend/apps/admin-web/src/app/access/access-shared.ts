import type { Organization, Site } from "@uog/types";

import type { ApiErrorPayload } from "@/organizations/contract";

import type { AssignmentDefinition, PermissionDefinition, RoleDefinition } from "./actions";

export type AccessScope = "PLATFORM" | "ORGANIZATION" | "SITE";

/** Roles that can be held on a single Site (enforced again by the API). */
export const SITE_ROLE_CODES = new Set(["site-administrator", "editor", "publisher", "reviewer", "whoswho-reviewer", "whoswho-approver", "whoswho-publisher", "event-manager", "payments-officer", "payments-administrator", "gebeya-administrator", "gebeya-product-manager", "gebeya-auditor", "viewer"]);

/** Roles the API only accepts at one kind of scope. */
const SCOPE_BOUND_ROLES: Record<string, AccessScope> = {
  "platform-administrator": "PLATFORM",
  "organization-administrator": "ORGANIZATION",
  "site-administrator": "SITE",
};

/** Active roles that the API accepts for an assignment at `scope`. */
export function rolesForScope(roles: RoleDefinition[], scope: AccessScope): RoleDefinition[] {
  return roles.filter((role) => {
    if (!role.is_active) return false;
    const bound = SCOPE_BOUND_ROLES[role.code];
    if (bound) return bound === scope;
    if (scope === "SITE") return SITE_ROLE_CODES.has(role.code);
    return true;
  });
}

function detailText(details: unknown): string | null {
  if (typeof details === "string" && details.trim()) return details.trim();
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const detail = (details as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  const sentences = Object.values(details as Record<string, unknown>).flatMap((value) => {
    const items = Array.isArray(value) ? value : [value];
    return items.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
  });
  return sentences.length ? sentences.join(" ") : null;
}

/** The API's own explanation, with the support reference when there is one. */
export function failureText(error: ApiErrorPayload): string {
  const specific = detailText(error.details);
  const message = specific && specific !== error.message ? `${error.message} ${specific}` : error.message;
  return error.requestId ? `${message} Reference ${error.requestId}.` : message;
}

export function personName(person: { first_name?: string; last_name?: string; username?: string }): string {
  return [person.first_name, person.last_name].filter(Boolean).join(" ") || person.username || "Unknown user";
}

export function assignmentPerson(assignment: AssignmentDefinition): string {
  return personName({
    first_name: assignment.user_first_name,
    last_name: assignment.user_last_name,
    username: assignment.user_name,
  });
}

export interface PlaceNames {
  organizations: Map<number, Organization>;
  sites: Map<number, Site>;
}

/** Where an assignment applies, in words. */
export function placeLabel(assignment: Pick<AssignmentDefinition, "scope" | "organization" | "site">, names: PlaceNames): string {
  if (assignment.scope === "PLATFORM") return "Whole platform";
  if (assignment.scope === "SITE" && assignment.site !== null) {
    return names.sites.get(assignment.site)?.name ?? `Site #${assignment.site}`;
  }
  if (assignment.organization !== null) {
    return names.organizations.get(assignment.organization)?.name ?? `Organization #${assignment.organization}`;
  }
  return "Unknown place";
}

export function isActiveAssignment(assignment: AssignmentDefinition, now = Date.now()): boolean {
  if (assignment.revoked_at) return false;
  return !assignment.expires_at || new Date(assignment.expires_at).getTime() > now;
}

/** "content" → "Content", "platform_users" → "Platform users". */
export function areaLabel(module: string): string {
  const words = module.replace(/[_.-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "General";
}

export function groupPermissions(permissions: PermissionDefinition[]): [string, PermissionDefinition[]][] {
  const groups = new Map<string, PermissionDefinition[]>();
  for (const permission of permissions) {
    const area = areaLabel(permission.module);
    groups.set(area, [...(groups.get(area) ?? []), permission]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([area, items]) => [area, [...items].sort((a, b) => a.name.localeCompare(b.name))]);
}

export function riskTone(risk: string): "error" | "warning" | "default" {
  const value = risk.toLowerCase();
  if (value === "critical" || value === "high") return "error";
  if (value === "medium" || value === "elevated") return "warning";
  return "default";
}

/** Lower-case role code from a name; null when the name cannot make one. */
export function roleCodeFromName(name: string): string | null {
  const code = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(code) ? code : null;
}
