# P0-COURSE-018 pilot readiness review

## Evidence status

- Added a multi-Site automated pilot case in `apps/sites/tests/test_public_course_catalog_directory.py`. It creates University Main and two College/Department Sites, checks each College's scoped Program/Course directory, checks Main aggregation and canonical Course deduplication, and asserts per-Program ECTS of 6.00 and 9.00.
- Existing regression coverage includes Main canonical Course deduplication, Unicode A–Z and combined filters, immutable published curriculum and historical versions, elective-credit validation, public Program/Course projections, menu/widget providers, resource authorization, audit and cross-Site authorization.
- The catalog migration path is exercised while the backend test database is created. A data-import mapping/validation plan and operational deploy/rollback runbook are attached beside this review.

## Acceptance results

| AC | Result | Evidence / remaining gap |
| --- | --- | --- |
| AC01 | PASS | Multi-Site pilot test verifies College A and College B each see only their scoped Program and Course. |
| AC02 | PASS | University Main returns both eligible College Programs and one deduplicated canonical Course. |
| AC03 | PASS | Main Course detail reports the shared Course at 6.00 and 9.00 ECTS for the two Programs. |
| AC04 | PASS | Credit-policy tests assert required total `65.00` ECTS (60 core + 5 required elective credits); optional 4/6/8 ECTS offerings are not summed. |
| AC05 | PASS | Published curriculum immutability and current/historical published version access are tested. |
| AC06 | PASS | Backend tests cover Program/Course A–Z normalization and combined filters. |
| AC07 | FAIL | Public Program/Course component tests (27), API integration tests, CMS widget runtime tests and both public route HTTP smoke checks pass. Interactive browser E2E could not be completed: Chrome shows “No Site is configured for this hostname” at `localhost:3000`, and the Host-scoped API returns no pilot records. End-to-end menu-to-page/widget behavior with pilot data is not demonstrated. |
| AC08 | PASS | Resource tests cover public eligibility, restricted/login-required documents and direct-file authorization. |
| AC09 | FAIL | Cross-Site/security and functional regressions pass, and the public layout XSS/accessibility fixture builds. Runtime accessibility/mobile checks could not be completed against a configured pilot Site, so the full accessibility gate is open. |
| AC10 | PASS | Defect triage found no critical/high-severity code defect in the executed backend, frontend, migration and runtime checks. Open browser/accessibility evidence and Product Owner signoff are tracked separately as release gates, not known code defects. |
| AC11 | PASS | Import mapping/validation and deploy/rollback steps are documented; production import was not run without approved legacy data. |
| AC12 | FAIL | Product Owner Go/No-Go decision is not recorded. |

## Automated checks

The relevant backend suites were run with:

```text
pytest apps/sites/tests/test_course_catalog.py apps/sites/tests/test_course_catalog_resources.py apps/sites/tests/test_public_course_catalog_directory.py apps/cms/tests/test_widget_runtime.py -q
```

Result: all four backend suites passed (57 tests), including the targeted multi-Site pilot test. The only emitted warnings were that `backend/staticfiles/` is absent in this test environment.

The full `@uog/ui` suite passed (31 files, 324 tests) and its TypeScript typecheck passed. The full public-web suite passed (6 files, 27 tests) and its TypeScript typecheck passed. Initial Windows `node_modules` workspace junctions were broken; local ignored dependency junctions were repaired for verification, with no package manifest or lockfile change.

`python manage.py check` passed. `makemigrations --check --dry-run` initially found pending CMS model state; migration `0081_remove_eventregistration_event_reg_active_email_uniq_and_more.py` was generated and reviewed, after which the migration drift check passed with “No changes detected.”

Both public catalog routes returned HTTP 200. The local Host-scoped catalog API returned HTTP 200 with an empty result set, so live page content could not be verified against pilot records. The public-layout accessibility/XSS harness built successfully (985 modules transformed); the bundle-budget script tests passed (2/2). No production bundle budget was claimed because a production application build was not run.

## Release blockers and decision

- No official legacy export, crosswalk, academic credit policy oracle, or College data-owner signoff was supplied; the mapping plan is prepared, but no production import was run.
- No Product Owner Go/No-Go decision is recorded. Production pilot deployment is not authorized by this evidence.
- Browser E2E and runtime accessibility/mobile checks remain open because `localhost` has no configured Site or published catalog fixtures, and no pilot Site hostname was available for interactive verification.
- No production bundle budget was claimed because no production app build was performed.

See [`data-import-plan.md`](data-import-plan.md), [`release-runbook.md`](release-runbook.md), and [`defect-triage.md`](defect-triage.md). Product Owner acceptance must be recorded before the pilot release gate can pass.
