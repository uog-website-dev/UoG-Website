# P0-JOB-014 — Job Notice Board Release Validation Evidence

End-to-end release gate for University Main + pilot Colleges + Department Job Notice Board.

## Artifacts

| File | Purpose |
| --- | --- |
| [GO-NO-GO.md](GO-NO-GO.md) | Formal Go/No-Go decision, AC01–AC11 gate table, training notes, and sign-off |
| [ROLLBACK.md](ROLLBACK.md) | Module disable, aggregation cutoff, cache, and migration rollback plan |
| [cache-recovery-smoke.md](cache-recovery-smoke.md) | Publication/cache invalidation and backup/restore smoke checklist |
| [acceptance-results.json](acceptance-results.json) | Machine-readable AC01–AC11 results and risk exceptions |
| [backend-tests.txt](backend-tests.txt) | Captured release pilot + security/regression pytest output |
| [admin-job-ui-tests.txt](admin-job-ui-tests.txt) | Admin Job Notices Vitest evidence |
| [public-job-ui-tests.txt](public-job-ui-tests.txt) | Public Job Board Vitest accessibility/landmark evidence |
| [public-typecheck.txt](public-typecheck.txt) | `public-web` TypeScript typecheck |
| [admin-typecheck.txt](admin-typecheck.txt) | `admin-web` TypeScript typecheck |

## How to Reproduce

```bash
# Backend release pilot + security + core Jobs regression
docker compose exec -T backend pytest \
  apps/cms/tests/test_job_release_pilot.py \
  apps/cms/tests/test_job_security_matrix.py \
  apps/cms/tests/test_job_navigation_widgets.py \
  tests/test_site_job_notice_settings_api.py \
  tests/test_job_vacancies_api.py \
  tests/test_job_categories_and_attributes_api.py \
  tests/test_job_applications_and_deadlines_api.py \
  tests/test_job_lifecycle_api.py \
  tests/test_job_documents_api.py \
  tests/test_job_follow_up_notices_api.py \
  tests/test_job_public_listing_and_search_api.py \
  tests/test_job_public_detail_api.py \
  tests/test_job_public_alphabet_api.py \
  tests/test_job_vacancy_overview_api.py -v --tb=short --reuse-db

# Frontend Jobs UI tests and typechecks
docker compose exec -T frontend-public sh -c "pnpm --filter @uog/public-web exec vitest run src/public-jobs.test.tsx"
docker compose exec -T frontend-admin sh -c "pnpm --filter @uog/admin-web exec vitest run src/sites/site-job-notices-nav.test.tsx src/sites/site-job-vacancies.test.tsx src/sites/site-job-vacancy-categories.test.tsx src/sites/site-job-vacancy-overview.test.tsx"

# Optional staging/rehearsal pilot seed
docker compose exec -T backend python manage.py seed_job_pilot --site-code <COLLEGE_CODE> --publish --aggregation-eligible --replace
```

API release gate summary: [job-release-gate.md](../../api/job-release-gate.md).

## Linked Work

- Dependencies: `P0-JOB-001` through `P0-JOB-013`
- Base tip: `P0-JOB-013` (`444a1cf`)
- Release branch: `P0-JOB-014`
