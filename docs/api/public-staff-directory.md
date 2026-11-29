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
| `letter` | Latin `A`–`Z` initial of the normalized public display name; omit or `all` for the full directory |
| `sort` | `NAME_ASC`, `NAME_DESC`, `TITLE_ASC`, `DEPARTMENT_ASC` (defaults from Site settings) |
| `page`, `page_size` | Pagination (default page size from Site settings, max 100) |

Response includes `filters` (allowed colleges/departments/ranks/specializations/categories/sorts/letters for this Host), `letter` (active initial or `null`), and public `settings` (`page_size`, `default_sort`, `presentation`, …). Letter facets expose `available` and eligible-only `count` values so hidden/out-of-scope profiles never inflate A–Z counts.

## Alphabetical browsing

Public listing uses `display_name` when set, otherwise `full_name`. Leading honorifics (`Dr`, `Prof`, `Mr`, `Mrs`, `Ms`, `Miss`, `Eng`, `Rev`, `Sir`, `Lady`, `Lord`, with optional period) and leading punctuation are stripped; Unicode letters are NFC-normalized and casefolded for the sort key. The A–Z control matches only Latin initials A–Z. Names whose first letter is a non-Latin script character, digit or symbol appear under **All** only. Secondary sort is always the canonical Staff profile id.

## Public UI

The Next.js `/staff` directory reads and writes the same query parameters (including `letter`) so search/filter/letter state survives refresh and is shareable. Changing letter or other filters resets pagination to page 1. Empty, loading and mobile layouts are supported; the A–Z control is keyboard-accessible and wraps/scrolls on small screens. Cards vs list follows Site `presentation`.

## Migration / rollback

`cms.0063_staff_directory_public_indexes` adds affiliation rank lookup indexes.  
`cms.0064_staff_directory_alphabet` adds `directory_sort_key` / `directory_letter` with backfill. Rollback drops those columns and indexes only.
