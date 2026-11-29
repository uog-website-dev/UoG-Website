# Site Staff Profile API

Canonical Staff profiles are mounted under `/api/v1/sites/{site_pk}/staff-profiles/`. Requests require Keycloak bearer authentication, Site-scoped `sites.update`, and an enabled `STAFF_DIRECTORY` module. Profiles are professional records only — creation never provisions a Keycloak or CMS account.

## Resources

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/sites/{site_pk}/staff-profiles/` | Search, status/category filters, pagination. |
| POST | `/api/v1/sites/{site_pk}/staff-profiles/` | Create draft stewarded by this Site. |
| GET | `/api/v1/sites/{site_pk}/staff-profiles/{id}/` | Strong ETag. Includes duplicate warnings. |
| PATCH | `/api/v1/sites/{site_pk}/staff-profiles/{id}/` | Requires `If-Match`. Steward home Site only. |
| GET | `/api/v1/sites/{site_pk}/staff-profiles/{id}/preview/` | Authenticated preview. |
| POST | `/api/v1/sites/{site_pk}/staff-profiles/{id}/publish/` | Requires `If-Match`. Validates publishable fields and an active public affiliation. |
| POST | `/api/v1/sites/{site_pk}/staff-profiles/{id}/unpublish/` | Requires `If-Match`. Steward-only return from `PUBLISHED` to `DRAFT`. |
| POST | `/api/v1/sites/{site_pk}/staff-profiles/{id}/archive/` | Soft archive; retains row and audit history. |

## Canonical fields

- `institutional_identifier` — optional; unique when set
- `full_name`, `display_name`, `slug` — slug unique globally when non-empty; identical names are allowed
- `category` — `FACULTY`, `ACADEMIC_STAFF`, `ADMINISTRATIVE`, `RESEARCH`, `OTHER`
- `professional_title`
- `steward_organization` — must fall within the home Site's Organization scope
- `photo_asset`, `photo_alt_text` — Site-owned READY Media Library image; clearing the FK retains the asset
- `institutional_email`, `office_phone`, `office_location`, `professional_website`, `approved_external_links`
- `contact_visibility` — per-field public flags (`photo`, `institutional_email`, `office_phone`, `office_location`, `professional_website`, `approved_external_links`)

`home_site`, `status`, and `version` are server-managed. Optimistic concurrency uses ETag `"site-staff-profile-{home_site}-{id}-v{version}"` (428 without `If-Match`, 412 on stale).

Organization affiliations are documented in [site-staff-affiliations.md](./site-staff-affiliations.md). Leadership assignments are documented in [site-staff-leadership.md](./site-staff-leadership.md). Qualifications, experience and biography are documented in [site-staff-credentials.md](./site-staff-credentials.md). Research keywords, publications and research links are documented in [site-staff-research.md](./site-staff-research.md). Public directory behaviour is documented in [public-staff-profiles.md](./public-staff-profiles.md). Migration `cms.0059_staff_profile_photo_contacts` adds photo/contact columns; rollback drops those fields only.

## Stewardship

The creating Site becomes `home_site` and stewards the profile. Only that Site's administrators may change canonical fields, publish, unpublish, or archive. Other Sites with overlapping Organization scope may list/view related **published** profiles (`can_edit_canonical: false`) for affiliation workflows without mutating canonical data.

## Authorization matrix

- `site-administrator` with `STAFF_DIRECTORY` enabled: may administer Staff APIs, subject to steward-only canonical fields and Organization-scope checks on affiliations/leadership.
- Non-admin Site roles (`editor`, `publisher`, `reviewer`, `viewer`): rejected from Staff admin endpoints even if they can view other Site content.
- Steward Site: may see its own draft/published/archived profiles and manage canonical data.
- Non-steward related Site: may see only published profiles already related by steward Organization or in-scope affiliation; direct UUID guessing does not bootstrap a new relationship.
- Unrelated Site: receives `404`/empty results for foreign profile identifiers and cannot use nested/bulk routes to bypass scope.

## Publication workflow

Publishing revalidates canonical required fields and requires at least one active `PUBLIC` affiliation at request time, so stale drafts cannot be published after concurrent affiliation changes. Unpublishing is explicit and non-destructive: it moves `PUBLISHED` back to `DRAFT`, preserves affiliations/media/history, and records a `STAFF_PROFILE_UNPUBLISHED` audit event. Archived profiles cannot be re-published or unpublished in this story.

## Duplicates

Matching `full_name` values return `duplicate_warnings` on create/update responses. Warnings never auto-merge. Conflicting institutional identifiers are rejected as validation errors.

## Migration / rollback

Migration `cms.0058_staff_profile` creates `StaffProfile`, uniqueness constraints, and PostgreSQL guard/audit triggers. Rolling back drops the table and triggers; archive/history for profiles is removed with the table, so export before rollback in shared environments.
