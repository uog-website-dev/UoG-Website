# Job Notice Board P0 — Rollback and Recovery Plan

## Application-Level Rollback (Primary Recovery Path)

1. **Per-Site Module Disable**: Disable `JOB_NOTICE_BOARD` on any affected Site.
   - Effect: Public `/api/v1/site-context/jobs/*` and jobs widgets return `404`/empty; Job menu links hide; admin vacancy/overview/export routes fail closed (`403`); Vacancy, notice, document attachment, and audit rows are retained.
2. **University Main Aggregation Cutoff**: Set `public_aggregation_eligible = false` on a College/Department Site’s Job Notice settings to remove that Site from Main aggregation without taking down the College’s own board.
3. **Vacancy-Level Rollback**: Unpublish, close, cancel, or archive a vacancy to withdraw Apply CTAs and public listing according to lifecycle rules.
4. **Notice/Document Hotfix**: Withdraw follow-up notices or detach document references without deleting shared Document/Media assets.

## Database and Migrations

- Job Notice Board migrations through `P0-JOB-013` are additive.
- Do **not** run destructive schema down-migrations on production as a first response; prefer module disablement or lifecycle transitions so audit history remains intact.
- If a full point-in-time database rollback is required during cutover, restore the pre-cutover PostgreSQL snapshot per infrastructure runbook and re-verify `python manage.py showmigrations cms sites`.

## Cache and Revalidation

- Public Job Notice Board list/detail endpoints return `Cache-Control: private, no-store` and `Vary: Host`.
- Lifecycle, settings, document, and notice changes invalidate Job Notice public/widget/search caches (`invalidate_job_notice_cache`).
- Menu cache invalidation runs when `public_list_path` changes or the module is enabled/disabled.
