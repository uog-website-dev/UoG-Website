# Staff Directory Release Gate (P0-STAFF-014)

Validates the end-to-end Staff Directory workflow across **University Main**, two **pilot Colleges**, descendant **Departments**, and one **Research Center** prior to P0 release.

## Pilot Rehearsal Seeding

Use the `seed_staff_pilot` management command on staging or local rehearsal environments to seed a multi-affiliated canonical profile (`pilot-ada-lovelace`) with qualifications, research keywords, publication, and `DEAN` leadership role alongside an unpublished draft (`pilot-draft-faculty`):

```bash
python manage.py seed_staff_pilot --site-code <COLLEGE_CODE> --secondary-org-code <RESEARCH_CODE> --publish --actor-username <SITE_ADMIN>
```

Automated release gate suite: `apps/cms/tests/test_staff_release_pilot.py`.

## Acceptance Coverage

| AC | Criterion | Verification |
| --- | --- | --- |
| AC01 | College directories show only eligible organizational staff | `test_staff_release_pilot.py`, `test_staff_affiliations.py` |
| AC02 | University Main aggregates eligible profiles without duplicates | `test_staff_release_pilot.py`, `test_public_staff_directory.py` |
| AC03 | Multi-affiliated staff use one canonical profile | `test_staff_release_pilot.py`, `test_staff_affiliations.py` |
| AC04 | A-Z combines with search and college/department filters | `test_staff_release_pilot.py`, `test_staff_directory_alphabet.py` |
| AC05 | Profile detail and leadership pages show approved data | `test_staff_release_pilot.py`, `test_staff_leadership.py`, `test_staff_credentials.py`, `test_staff_research.py` |
| AC06 | Menu (`/staff`) and widgets (`staff`, `leadership`) work on Main and pilot College | `test_staff_release_pilot.py`, `test_staff_navigation_widgets.py` |
| AC07 | Unauthorized and cross-Site writes fail closed | `test_staff_authorization_security.py`, `test_staff_release_pilot.py` |
| AC08 | Private contacts and draft/archived profiles never leak | `test_staff_release_pilot.py`, `test_staff_profile_media.py` |
| AC09 | Accessibility and responsive UI checks pass | `public-staff-ui-tests.txt`, `admin-staff-ui-tests.txt`, `public-typecheck.txt` |
| AC10 | Representative load meets query and latency targets | `test_staff_directory_representative_load_performance_smoke` (40 profiles, <= 25 SQL queries, < 2s) |
| AC11 | No critical/high Staff Directory release blockers remain | 5 pilot defects fixed (`acceptance-results.json`) |
| AC12 | Evidence, rollback plan, and Go/No-Go decision recorded | `docs/qa/P0-STAFF-014/` |

## Related API Documentation

- [site-staff-directory.md](site-staff-directory.md)
- [site-staff-profiles.md](site-staff-profiles.md)
- [site-staff-affiliations.md](site-staff-affiliations.md)
- [site-staff-credentials.md](site-staff-credentials.md)
- [site-staff-research.md](site-staff-research.md)
- [site-staff-leadership.md](site-staff-leadership.md)
- [public-staff-directory.md](public-staff-directory.md)
- [public-staff-profiles.md](public-staff-profiles.md)
- [public-staff-leadership.md](public-staff-leadership.md)
- [staff-menu-widgets.md](staff-menu-widgets.md)

## Evidence Pack

See `docs/qa/P0-STAFF-014/` for Go/No-Go sign-off, rollback notes, cache/backup checklist, and collected test logs.
