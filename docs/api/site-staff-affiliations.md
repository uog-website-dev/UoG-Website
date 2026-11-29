# Site Staff Affiliations API

Organization affiliations link a canonical `StaffProfile` to colleges, departments, research centers and offices without cloning the profile.

Nested under `/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/affiliations/`. Requires Keycloak bearer authentication, Site-scoped `sites.update`, and an enabled `STAFF_DIRECTORY` module.

## Resources

| Method | Path | Notes |
| --- | --- | --- |
| GET | `.../affiliations/` | All affiliations for the profile. |
| POST | `.../affiliations/` | Create within Site Organization scope. |
| GET | `.../affiliations/{id}/` | Strong ETag. |
| PATCH | `.../affiliations/{id}/` | Requires `If-Match`. Org must remain in Site scope. |
| DELETE | `.../affiliations/{id}/` | Removes one affiliation only; profile and siblings remain. |

## Fields

- `organization` — Organization unit ID; must be in the calling Site's authorized directory scope (mapped org + descendants). Direct ID substitution outside scope is rejected.
- `is_primary` — at most one *active* primary affiliation per Staff profile
- `position`, `rank`, `affiliation_type`, `starts_on`, `ends_on`, `visibility` (`PUBLIC`/`HIDDEN`), `sort_order`

Active = date window includes today. Public eligibility additionally requires `visibility=PUBLIC`.

## Authorization

Only Site Administrators may call these endpoints. Steward Sites may manage their own profiles; non-steward Sites may manage affiliation rows only for profiles already visible through their authorized scope. Supplying a foreign profile UUID alone does not create a new cross-Site relationship, and Organization IDs outside Site scope are rejected.

## Public eligibility

A profile appears on a public Site directory when:

1. `STAFF_DIRECTORY` is active on the Host Site
2. The canonical profile is `PUBLISHED`
3. At least one affiliation is active, public, and its Organization is inside the Site's directory organization scope

University Main listings deduplicate by canonical Staff profile ID while returning multiple affiliation labels. Cross-Site research-center affiliations do not grant Media/asset edit rights or canonical field edit.

## Migration / rollback

Migration `cms.0060_staff_affiliation` creates the table, uniqueness/date constraints, version guard and audit triggers. Rolling back drops affiliations only; `StaffProfile` rows remain.
