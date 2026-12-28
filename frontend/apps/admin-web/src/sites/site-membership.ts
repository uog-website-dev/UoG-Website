/** Roles a Site may grant through its own Users screen. */
export const SITE_MEMBERSHIP_ROLE_CODES = [
  "site-administrator",
  "editor",
  "publisher",
  "reviewer",
  "whoswho-reviewer", "whoswho-approver", "whoswho-publisher", "event-manager",
  "payments-officer", "payments-administrator",
  "gebeya-administrator", "gebeya-product-manager", "gebeya-auditor",
  "viewer",
] as const;

export function isSiteMembershipRole(code: string): boolean {
  return (SITE_MEMBERSHIP_ROLE_CODES as readonly string[]).includes(code);
}

