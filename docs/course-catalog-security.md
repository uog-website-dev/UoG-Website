# Course Catalog security and permission matrix

All catalog administration routes are scoped to `/api/v1/sites/{site}/course-catalog/`. They require an authenticated actor with `sites.update` access to that Site. Program, curriculum and resource operations additionally constrain records to the Site's authorized Organization subtree. A Site identifier in the URL selects the requested Site; object queries still verify the object's Site and Organization before returning or mutating it.

| Actor / Site | Read and write boundary |
| --- | --- |
| College Site Administrator | Can administer Programs and curriculum in the Site's authorized Organization subtree. Canonical Course changes are subject to owner/stewardship scope; a borrowing Program does not grant write authority over another Organization's Course. |
| University Main Site Administrator | Can administer records in the Main Site's authorized Organization scope. Main aggregation of opted-in College Sites is a public-read feature; it does not grant write access to those Sites' records (`aggregation_write_access` is false). |
| Administrator of another Site | Cannot read or change private administration records through a different Site's URL. Record lookup and authorization are rechecked for nested and bulk operations. |
| Public visitor | Can read only eligible published Programs, Courses, published curriculum versions and published assignments within the Host-resolved Site scope (including explicitly enabled Main aggregation). Draft and unpublished records are omitted or return not found. |
| Document download visitor | Download is delegated to the Document module's file authorization policy. Public catalog association alone does not grant access to a restricted, login-required or otherwise unauthorized Document. |

## Security controls

- Administration views require authentication and use the common Site authorization gate before querying records.
- Program and curriculum writes validate Organization ownership; Course assignments validate the Course against the actor's authorized scope. Course stewardship is retained when Programs borrow a canonical Course.
- Resource association, reorder and direct-resource operations recheck the parent record, Site and Organization scope. Public resource file endpoints resolve eligibility first and then invoke the Document file authorization service.
- Public serializers limit responses to published, Site-eligible projections. Current and historical curriculum reads require a published version and published Program; draft assignments and draft-only resources are excluded.
- Program and Course rich text passes through the shared CMS `sanitize_rich_text` sanitizer on model save. External references are restricted to HTTP(S).
- Public catalog responses vary by Host. Directory caches are keyed by resolved Site and query parameters, so the same URL on different Sites produces isolated records.
- Sensitive create, update, publish, archive, resource and settings operations write audit events. Denied academic-scope edits record a denial decision.
- Mutations use authenticated API access, input serializers, transaction boundaries and optimistic version checks where the resource supports them.

## Negative authorization regression coverage

The automated regression suites are:

- `apps/sites/tests/test_course_catalog.py`: Site Administrator isolation, denied-scope audit, foreign Course assignment rejection, curriculum Program scope, stale-write and immutable-publication behavior.
- `apps/sites/tests/test_course_catalog_resources.py`: cross-Site Document sharing authorization, draft/restricted direct-file access, resource Organization scope and strict input validation.
- `apps/sites/tests/test_public_course_catalog_directory.py`: Host visibility, query-parameter scope override rejection, cross-Site cache isolation, draft-only association exclusion and public widget Site/module gates.

Run them from `backend/` with:

```text
pytest apps/sites/tests/test_course_catalog.py apps/sites/tests/test_course_catalog_resources.py apps/sites/tests/test_public_course_catalog_directory.py -q
```
