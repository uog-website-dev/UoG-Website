# P0-COURSE-018 E2E follow-up

Date: 2026-12-10

## Browser evidence

- Visited the disposable pilot Site through the normal Nginx ingress at `p018-e2e.localhost`.
- Program detail displayed Site branding, breadcrumbs, approved overview/outcomes/admission sections and a curriculum table with course link, requirement and ECTS.
- Selected the historical published curriculum version using the version selector. The URL retained the selected version and the displayed 2025/26 curriculum total and course ECTS were 5. The current 2026/27 version displayed 6 ECTS.
- Opened the canonical Course detail directly. Its accessible page structure exposed skip link, header, main region, breadcrumbs, labeled Description and Programs using this Course sections, and semantic table headers. Both published associations linked to the canonical Program URL and displayed their own 5/6 ECTS and historical/current labels.
- Browser viewport was approximately 563px wide. The responsive program table was visually checked; keyboard selection of the historical version succeeded. This is a manual responsive/keyboard check, not an axe or screen-reader certification.

## Test evidence from this QA run

- Backend course catalog/resource/directory/widget runtime suite: 57 passed. A warning reported the local `backend/staticfiles/` directory was absent.
- UI suite: 31 files, 324 tests passed.
- Public web suite: 6 files, 27 tests passed.
- UI and public-web type checks passed.
- Performance bundle script tests: 2 passed.
- Django system check passed; migration check reported no pending model migrations after adding CMS migration 0081.
- No claim is made here that an automated browser E2E suite, automated axe run, performance benchmark, or complete security suite was run.

## AC result

| AC | Result | Evidence / remaining gap |
|---|---|---|
| AC01 | Pass | College A/B and University Main scoped catalog pilot test passed; directories showed scoped eligible Programs/Courses. |
| AC02 | Pass | Pilot verified Main aggregation without duplicate canonical Courses. |
| AC03 | Pass | Pilot verified one shared canonical Course with different ECTS values in two published curricula. |
| AC04 | Pass | Elective/credit arithmetic coverage passed in the backend suite; no optional offerings counted as required credits. |
| AC05 | Pass | Browser selected historical published version; direct URL reflected the selected version and 5 ECTS while current showed 6. |
| AC06 | Pass | Catalog eligibility/publication API regression tests passed, including draft and cross-Site exclusions. |
| AC07 | Fail | Program and Course routes passed browser checks and widget/menu runtime tests passed, but a live end-to-end menu-to-route and rendered-widget browser journey was not completed. |
| AC08 | Pass | Resource authorization/runtime tests passed; approved/restricted document policy is covered by the automated suite. No external release deployment was exercised. |
| AC09 | Pass (manual scope) | Cross-Site automated negative tests passed; browser confirmed narrow viewport usability, semantic table headers, skip link, main landmark, breadcrumbs and keyboard version selection. Automated axe/screen-reader and full security suite were not run. |
| AC10 | Pass | Available security/functional regression tests passed, including cross-Site negative cases. This is limited to suites listed above; no complete release security suite was run. |
| AC11 | Pass | Existing QA documentation includes migration/readiness, operational rollback and test evidence. |
| AC12 | Fail | Product Owner Go/No-Go decision is external signoff and has not been recorded. It cannot be inferred from test results. |

## Cleanup limitation

The temporary fixture script was removed from the workspace. The command to deactivate/delete its disposable database fixture hung without returning output and was interrupted; database cleanup could not be confirmed. Check the local `p018-e2e.localhost` Site/domain state and remove or suspend it before reusing the local environment. Do not treat the local pilot records as production data.

## Release gate

Do not mark the story fully accepted. AC07 needs live browser validation of CMS menu and widget journeys, and AC12 needs the Product Owner's recorded decision. Run the automated accessibility and full release security suites before calling the Definition of Done complete.
