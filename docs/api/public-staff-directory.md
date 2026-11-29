# Public Staff Directory search and filters

Host-resolved listing for visitors:

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/site-context/staff/` | Paginated, filtered directory. `Cache-Control: private, no-store`. |
| GET | `/api/v1/site-context/staff/{slug}/` | Published profile detail. |

## Scope

Site scope is resolved only from the trusted Host Site and mapped Organizations (College = mapped unit + descendants). University Main includes Organizations from Sites with `public_aggregation_eligible=true` and an enabled `STAFF_DIRECTORY` module; when none have opted in, Main falls back to its mapped Organization tree. Query parameters such as `site`, `site_id`, `organization_ids` or `aggregation_site_ids` are ignored and cannot widen scope.

## Eligibility and deduplication

Only `PUBLISHED` profiles with at least one active `PUBLIC` affiliation in scope are returned. Draft, archived, hidden and expired affiliations are excluded. Results are deduplicated by canonical Staff profile id before pagination and `count`.

## Query parameters

| Param | Notes |
| --- | --- |
| `search` / `q` | Name, title, slug, affiliation position/rank/org name, research keywords |
| `category` | Staff profile category |
| `college` | Organization id in Host scope (includes descendant departments) |
| `department` / `organization` | Organization id in Host scope |
| `rank` | Exact affiliation rank |
| `specialization` | Research keyword label |
| `sort` | `NAME_ASC`, `NAME_DESC`, `TITLE_ASC`, `DEPARTMENT_ASC` (defaults from Site settings) |
| `page`, `page_size` | Pagination (default page size from Site settings, max 100) |

Response includes `filters` (allowed colleges/departments/ranks/specializations/categories/sorts for this Host) and public `settings` (`page_size`, `default_sort`, `presentation`, …).

## Public UI

The Next.js `/staff` directory reads and writes the same query parameters so search/filter state survives refresh and is shareable. Empty, loading and mobile layouts are supported; cards vs list follows Site `presentation`.

## Migration / rollback

`cms.0063_staff_directory_public_indexes` adds affiliation rank lookup indexes. Rollback drops those indexes only.
