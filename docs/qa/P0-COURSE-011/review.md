# P0-COURSE-011 implementation and QA record

Date: 2026-12-09

## Acceptance evidence

| Criterion | Evidence |
| --- | --- |
| AC01 College Organization hierarchy scope | `test_college_directory_scopes_to_organization_descendants_and_ignores_scope_overrides` |
| AC02 University Main aggregation and stable UUID detail | `test_main_directory_aggregates_only_opted_in_sites_and_detail_uses_stable_id`; queryset is distinct across eligible source Sites |
| AC03 Name/code keyword search | `test_directory_search_combined_filters_and_stable_pagination` exercises title and code matches |
| AC04 Combined filters | `test_directory_search_combined_filters_and_stable_pagination` combines College, Department, degree level, and study mode |
| AC05 Stable sorting and pagination | Same backend test checks code ordering and adjacent page contents with page size one |
| AC06 Publication and curriculum policy | `test_public_directory_excludes_drafts_archived_and_missing_current_curriculum` |
| AC07 Query cannot override resolved Site | College scope test passes bogus `site` and foreign `organization` parameters; cache partition test compares two Hosts |
| AC08 Correct detail link | `public-programs.test.tsx` checks the stable UUID detail component; AC09 browser evidence presses Enter on a card link and verifies the detail route |
| AC09 Responsive and keyboard access | `ac09-browser-results.json` records PASS at 1440, 768, and 390 px and keyboard navigation to detail; screenshots are saved beside this report |

## Verification run

- Backend directory API: `pytest apps/sites/tests/test_public_course_catalog_directory.py -q` — 5 passed.
- Public-web tests: `pnpm --filter @uog/public-web test -- src/public-programs.test.tsx` — 2 passed.
- Public-web typecheck: `pnpm --filter @uog/public-web typecheck` — passed.
- AC09 browser run: see `ac09-browser-results.json` and `ac09-desktop.png`, `ac09-tablet.png`, `ac09-mobile.png`.

## Scope and deployment notes

The directory adds host-scoped read endpoints and Next.js Program routes. It
introduces no database migration. Public cache entries use the existing
Site-scoped cache helper and five-minute TTL; HTTP responses vary by Host and
require revalidation. The public API contract and Site administration steps are
in [public-academic-program-directory.md](../../api/public-academic-program-directory.md).

Admin authorization, audit logging, Program/curriculum publication workflows,
and storage/document privacy remain enforced by the existing Course Catalog
administration and resource APIs from P0-COURSE-001/002/003/009. This story's
anonymous directory exposes only eligible public Program metadata and uses
resolved Host scoping for list and detail reads.
