# P0-STAFF-014 - Staff Directory Release Validation Evidence

End-to-end release gate for University Main + pilot Colleges, descendant Departments, and Research Center Staff Directory.

## Artifacts

| File | Purpose |
| --- | --- |
| [GO-NO-GO.md](GO-NO-GO.md) | Formal Go/No-Go decision, AC01-AC12 gate table, and sign-off |
| [ROLLBACK.md](ROLLBACK.md) | Module disable, unpublish/archive, cache, media, and migration rollback plan |
| [cache-recovery-smoke.md](cache-recovery-smoke.md) | Publication/cache invalidation and backup/restore smoke checklist |
| [acceptance-results.json](acceptance-results.json) | Machine-readable AC01-AC12 results, defects fixed, and risk exceptions |
| [backend-tests.txt](backend-tests.txt) / [backend-tests.xml](backend-tests.xml) | Consolidated 11-module Staff Directory backend suite (43 tests) |
| [admin-staff-ui-tests.txt](admin-staff-ui-tests.txt) | Admin Staff Directory navigation, RBAC, and research editor UI tests (4 tests) |
| [public-staff-ui-tests.txt](public-staff-ui-tests.txt) | Public Staff Directory and Leadership UI accessibility/landmark tests (2 tests) |
| [public-typecheck.txt](public-typecheck.txt) | `public-web` TypeScript typecheck (PASS, 0 errors) |
| [admin-typecheck.txt](admin-typecheck.txt) | `admin-web` TypeScript typecheck (0 Staff Directory errors; pre-existing Event errors logged) |

## Pilot Defects Caught and Fixed During P0-STAFF-014

1. **Public Staff Directory N+1 query explosion (`backend/apps/cms/staff_directory_public.py`, `backend/apps/cms/api/staff_profiles.py`, `backend/apps/cms/api/public_staff.py`)**: Representative-load smoke testing caught 276 SQL queries on a 20-card University Main directory page because `serialize_public_staff_profile()` bypassed prefetches and `resolve_directory_organization_scope()` was recomputed roughly 10 times per request. Prefetching all five public relations via explicit `to_attr` caches and resolving Site scope/settings once per request reduced query count to <= 25 queries per request.
2. **Public Leadership build/runtime theme crash (`frontend/apps/public-web/src/public-leadership.tsx`)**: Replaced nonexistent `site.colors?.primary` reference with `"primary.main"` and removed unused branding hook.
3. **Public Staff alphabet fallback typing (`frontend/apps/public-web/src/public-staff.tsx`)**: Typed fallback A-Z letter rows explicitly as `LetterOption`.
4. **Admin Staff sidebar registration (`frontend/apps/admin-web/src/sidebar.tsx`) and menu helper (`frontend/apps/admin-web/src/sites/menu-items.tsx`)**: Added missing `"staff-directory"` icon/description entries and removed unreachable duplicate `"staff"` branch.
5. **Admin Staff form error summary crash and field-error slicing (`frontend/apps/admin-web/src/sites/staff-error.ts` and all 7 `site-staff-*.tsx` editors)**: Fixed broken `<FormErrorSummary error={...} />` prop usage and `fields.x?.[0]` first-character string slicing via typed `normalizeStaffApiError()` / `staffFieldErrors()` helpers.

## How to Reproduce

```bash
# Backend consolidated release + security + performance pilot suite (43 tests)
docker compose exec -T backend pytest \
  apps/cms/tests/test_staff_release_pilot.py \
  apps/cms/tests/test_staff_profiles_api.py \
  apps/cms/tests/test_staff_profile_media.py \
  apps/cms/tests/test_staff_authorization_security.py \
  apps/cms/tests/test_staff_affiliations.py \
  apps/cms/tests/test_staff_credentials.py \
  apps/cms/tests/test_staff_research.py \
  apps/cms/tests/test_staff_leadership.py \
  apps/cms/tests/test_public_staff_directory.py \
  apps/cms/tests/test_staff_navigation_widgets.py \
  apps/cms/tests/test_staff_directory_alphabet.py -v --tb=short --reuse-db

# Frontend Staff Directory UI tests and typechecks
docker compose run --rm --no-deps --entrypoint sh frontend-public -c "pnpm --filter @uog/public-web typecheck && pnpm --filter @uog/public-web exec vitest run src/public-staff.test.tsx src/public-leadership.test.tsx"
docker compose run --rm --no-deps --entrypoint sh frontend-admin -c "pnpm --filter @uog/admin-web exec vitest run src/sites/site-staff-directory-nav.test.tsx src/sites/site-staff-research-editor.test.tsx"

# Optional staging/rehearsal pilot seed
docker compose exec -T backend python manage.py seed_staff_pilot --site-code <COLLEGE_CODE> --secondary-org-code <RESEARCH_CODE> --publish --actor-username <USERNAME>
```

API release gate summary: [staff-release-gate.md](../../api/staff-release-gate.md).

## Linked Work

- Dependencies: `P0-STAFF-001` through `P0-STAFF-013`
- Base branch: `P0-STAFF-013` (`b3e6e02`)
- Release branch: `P0-STAFF-014`
