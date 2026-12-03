# Cache, Publication, and Backup/Recovery Smoke Checklist

| Check | Expected | Status |
| --- | --- | --- |
| Publish vacancy | Public College and eligible University Main boards return vacancy immediately; `Cache-Control: private, no-store`, `Vary: Host` | Covered by `test_job_release_pilot.py` and public listing/detail suites |
| Draft / scheduled / archived | Public detail `404`; active lists omit drafts/archived; archive tab respects settings | Covered by release pilot + lifecycle/public suites |
| Close / cancel / deadline amend | Application status and Apply CTA update immediately; revisions audited | Covered by `test_job_lifecycle_api.py` and security matrix |
| Follow-up notice publish/withdraw | Only published notices appear publicly; drafts/withdrawn hidden | Covered by `test_job_follow_up_notices_api.py` |
| Document attach/detach | Public attachments respect visibility/READY; detach does not delete Document | Covered by `test_job_documents_api.py` |
| Disable `JOB_NOTICE_BOARD` | Public jobs fail closed (`404`); menus/widgets hide; admin writes blocked; DB rows retained | Covered by release pilot + security matrix |
| Main aggregation eligibility toggle | Setting `public_aggregation_eligible=false` removes Site from Main without deleting vacancies | Covered by settings + listing suites |
| Staging DB backup/restore smoke (infra) | Restore recent PostgreSQL snapshot to staging clone; verify public jobs list/detail, one draft save/publish, and overview export on restored dataset | **Pending Infrastructure** (`RX-JOB-014-01`) — attach timestamped result before production cutover |
