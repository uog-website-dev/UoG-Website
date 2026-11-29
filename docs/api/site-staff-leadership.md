# Site Staff leadership assignments

Site Administrators assign leadership positions (Dean, Director, Department Head, and related roles) to canonical Staff profiles within authorized Organizations.

## Admin endpoints

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/sites/{site_id}/staff-profiles/{profile_id}/leadership/` | List assignments for the profile. |
| POST | `/api/v1/sites/{site_id}/staff-profiles/{profile_id}/leadership/` | Create assignment. |
| GET | `/api/v1/sites/{site_id}/staff-profiles/{profile_id}/leadership/{assignment_id}/` | Retrieve one assignment (`ETag`). |
| PATCH | `/api/v1/sites/{site_id}/staff-profiles/{profile_id}/leadership/{assignment_id}/` | Update (`If-Match` required). |
| DELETE | `/api/v1/sites/{site_id}/staff-profiles/{profile_id}/leadership/{assignment_id}/` | Remove assignment (`If-Match` required). |

## Fields

- `organization` — must be in the Site's Staff Directory Organization scope (mapped unit + descendants). Cross-Site Organizations are rejected.
- `role` — `DEAN`, `VICE_DEAN`, `DIRECTOR`, `DEPARTMENT_HEAD`, `CHAIR`, `COORDINATOR`, `OTHER`.
- `role_title` — optional public display label; defaults to the role label.
- `starts_on` / `ends_on` — effective dates; end must be on or after start when both set.
- `is_public` — when false, omitted from public leadership listings.
- `is_exclusive` — when true, overlapping appointments for the same Organization and role are rejected. Defaults to true for Dean, Director, Department Head and Chair.
- `sort_order` — listing order.

A Staff profile may hold multiple simultaneous roles when they do not violate exclusive overlap rules.

## Authorization and audit

Requires authenticated Site Admin with Staff Directory module activation. Mutations are audited as `STAFF_LEADERSHIP_CREATED` / `UPDATED` / `DELETED` on `cms.staff_leadership_assignment`. Leadership routes inherit the same profile-visibility guard as affiliations: a foreign published profile UUID alone is not enough to bootstrap a new cross-Site leadership relationship.

## Public listing

See [public-staff-leadership.md](./public-staff-leadership.md).

## Migration

`cms.0065_staff_leadership_assignment` creates `StaffLeadershipAssignment` with version/audit triggers. Reverse drops the table and trigger functions.
