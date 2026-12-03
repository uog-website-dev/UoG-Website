# Job Notice Board P0 — Go / No-Go

**Decision: GO (conditional)** for P0 Job Notice Board release on University Main and approved pilot College/Department Sites.

## Acceptance Criteria Gate Matrix

| ID | Gate | Result | Evidence |
| --- | --- | --- | --- |
| AC01 | Pilot College A sees its vacancies and not College B private data | PASS | `test_job_release_pilot.py`, `test_job_security_matrix.py` |
| AC02 | University Main aggregates eligible vacancies once | PASS | `test_job_release_pilot.py`, `test_job_public_listing_and_search_api.py`, `test_job_navigation_widgets.py` |
| AC03 | End-to-end vacancy publication and public browsing pass | PASS | `test_job_release_pilot.py`, lifecycle/public suites |
| AC04 | External Apply link and instructions behave correctly without collecting applications | PASS | `test_job_release_pilot.py`, `test_job_applications_and_deadlines_api.py` |
| AC05 | Documents and follow-up notices respect publication rules | PASS | `test_job_documents_api.py`, `test_job_follow_up_notices_api.py`, release pilot notice publish |
| AC06 | All status transitions and deadline boundaries pass | PASS | `test_job_lifecycle_api.py`, seeded draft/upcoming/open/closed/cancelled/archived in release pilot |
| AC07 | Filters, A–Z, widgets, dashboard and CSV work | PASS | release pilot + alphabet/widgets/overview suites |
| AC08 | Security tests including IDOR/BOLA and XSS pass | PASS | `test_job_security_matrix.py` |
| AC09 | Accessibility checks meet WCAG 2.1 AA target | PASS (automated landmarks/keyboard; live axe optional) | `public-jobs.test.tsx`, `public-job-ui-tests.txt` |
| AC10 | No critical/high release-blocking defects remain | PASS | release pilot + security matrix green; no open critical/high Jobs defects |
| AC11 | QA evidence, documentation and release decision are recorded | PASS | `docs/qa/P0-JOB-014/`, `docs/api/job-release-gate.md` |

## Training Instructions (Pilot Site Administrators)

1. Enable **Job Notice Board** on the Site; configure timezone (`Africa/Addis_Ababa` default) and archive visibility under **Job Notices → Settings**.
2. Create categories (**Academic / Administrative / …**) or seed defaults; assign categories on each vacancy.
3. Create a draft vacancy with organization, reference, title, application instructions and optional external HTTPS Apply URL; preview before publish.
4. Attach only READY public Documents; publish HR-approved follow-up notices separately after confirmation.
5. Use Overview for counts/CSV export (no applicant data). Place **Job Notice Board** menu destinations and Loop Grid `jobs` widgets as needed.
6. Prefer Close/Cancel/Archive transitions over destructive deletes; disable the module to withdraw public surfaces without deleting records.

## Release Notes (P0)

- Site-scoped Job Notice Board with University Main read-only aggregation of eligible child Sites.
- Public search, filters, A–Z browsing, detail SEO route, menus/widgets, admin overview/CSV.
- Security hardened Site Admin RBAC, IDOR/BOLA matrix, sanitized rich text, formula-safe export, no applicant/CV storage.

## Known Non-Jobs Observations

1. Staging PostgreSQL backup/restore smoke remains an infrastructure checklist item (`RX-JOB-014-01`) before production cutover.
2. Optional live browser WCAG axe walkthrough may be attached for executive notes (`RX-JOB-014-02`); automated landmark/keyboard coverage already passes.

## Release Conditions

1. Infrastructure completes [cache-recovery-smoke.md](cache-recovery-smoke.md) staging restore and records the outcome.
2. Product Owner and pilot Site Administrator complete human sign-off below.
3. PR `P0-JOB-014` is reviewed and CI remains green.

## Sign-off

| Role | Name | Date | Decision |
| --- | --- | --- | --- |
| Product Owner | _pending_ | | |
| Site Administrator (pilot) | _pending_ | | |
| Engineering | Automated pilot + JOB-001–013 regression | 2026-12-03 | Recommend GO (conditional) |
| Infrastructure | _pending restore smoke_ | | |
