# Staff Directory P0 - Go / No-Go

**Decision: GO (conditional)** for P0 Staff Directory release on University Main and approved pilot College/Research Center Sites.

## Acceptance Criteria Gate Matrix

| ID | Gate | Result | Evidence |
| --- | --- | --- | --- |
| AC01 | College directories display only eligible organizational staff | PASS | `test_staff_release_pilot.py`, `test_staff_affiliations.py`, `test_public_staff_directory.py` |
| AC02 | University Main aggregates eligible profiles without duplicates | PASS | `test_staff_release_pilot.py`, `test_public_staff_directory.py` |
| AC03 | Multi-affiliated staff member uses one canonical profile | PASS | `test_staff_release_pilot.py`, `test_staff_affiliations.py` |
| AC04 | A-Z combines correctly with search and college/department filters | PASS | `test_staff_release_pilot.py`, `test_staff_directory_alphabet.py` |
| AC05 | Profile detail and leadership pages show correct approved data | PASS | `test_staff_release_pilot.py`, `test_staff_credentials.py`, `test_staff_research.py`, `test_staff_leadership.py` |
| AC06 | Menu destination (`/staff`) and `staff`/`leadership` widgets work on Main and pilot College | PASS | `test_staff_release_pilot.py`, `test_staff_navigation_widgets.py` |
| AC07 | Unauthorized and cross-Site modification attempts fail | PASS | `test_staff_authorization_security.py`, `test_staff_release_pilot.py` |
| AC08 | Private contacts and drafts/archived records never leak publicly | PASS | `test_staff_release_pilot.py`, `test_staff_profile_media.py`, `test_staff_authorization_security.py` |
| AC09 | Accessibility and responsive UI checks pass | PASS (automated component landmarks; live browser walkthrough optional) | `public-staff-ui-tests.txt`, `admin-staff-ui-tests.txt`, `public-typecheck.txt` |
| AC10 | Performance meets release targets on representative load | PASS (N+1 fixed: 276 -> <= 25 SQL queries, < 2s per request on 40 multi-affiliated profiles) | `test_staff_directory_representative_load_performance_smoke` |
| AC11 | No critical/high Staff Directory release blockers remain | PASS (5 pilot defects caught and resolved) | `acceptance-results.json` |
| AC12 | Evidence, rollback plan, and Go/No-Go decision recorded | PASS | `docs/qa/P0-STAFF-014/` |

## Known Non-Staff Workspace Observations (Tracked Outside Staff Directory)

1. `admin-typecheck.txt`: Zero Staff Directory errors remain; 11 pre-existing TypeScript errors remain in `src/app/sites/event-record-actions.ts` and `src/sites/site-event-*.tsx` (Event module).
2. `manage.py makemigrations --check --dry-run`: Zero Staff Directory migration drift; one pre-existing Event migration diff (`eventregistration` / `event`) exists on the base branch.

## Release Conditions

1. Infrastructure executes the staging PostgreSQL backup/restore smoke checklist in [cache-recovery-smoke.md](cache-recovery-smoke.md) before production cutover and records the outcome in `acceptance-results.json` (non-blocking exception `RX-STAFF-014-01`).
2. Product Owner and pilot Site Administrator complete human sign-off below (and request live browser screenshot walkthrough if desired for executive release notes, exception `RX-STAFF-014-02`).
3. PR `P0-STAFF-014` is reviewed and CI remains green (with pre-existing `admin-web` Event TS errors either fixed on the Event branch or tracked separately before a unified `admin-web` build).

## Sign-off

| Role | Name | Date | Decision |
| --- | --- | --- | --- |
| Product Owner | _pending_ | | |
| Site Administrator (pilot) | _pending_ | | |
| Engineering | Automated pilot + defect fixes | 2026-11-29 | Recommend GO (conditional) |
| Infrastructure | _pending restore smoke_ | | |
