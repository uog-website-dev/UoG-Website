# Job Notice Board — Site-scoped authorization & privacy (P0-JOB-013)

Job Notice Board uses the existing **Site Administrator** role (`sites.update` on the Site) plus the **JOB_NOTICE_BOARD** module gate. There are no Job-specific management roles. Frontend navigation may hide controls, but every write and private read is enforced server-side.

This module publishes vacancy notices and optional external apply links only. It **never** collects applications, CVs, or applicant personal data.

## Central access helpers

| Helper | Module | Behavior |
| --- | --- | --- |
| `require_job_notice_admin` | `apps.cms.job_vacancy_domain` | Actor has `sites.update` and `JOB_NOTICE_BOARD` is enabled; denials audit `VACANCY_PERMISSION_CHECK` / `JOB_NOTICE_MODULE_GATE` |
| `admin_vacancy_only` / `load_site` | `apps.cms.job_vacancy_access` | Admin gate + Vacancy owned by `{site_pk}` (foreign UUID → 404) |
| `allowed_organization_ids_for_vacancy_site` | domain | Organization FK must remain inside the owning Site subtree |
| `authorize_document_for_vacancy_attach` | `apps.cms.job_document_domain` | Cross-Site document attach denied unless explicitly allowed public READY docs |
| `public_vacancies_for_site` / `public_vacancy_by_slug` | access | Host-resolved Site, module on, published + scheduled-visible only |

All management APIs (vacancies, lifecycle, categories, notices, documents, overview, export, settings) call these helpers. Nested parent–child identifier substitution fails closed (404). Reorder and export endpoints use the **same** authorization as single-object routes.

## RBAC matrix

| Actor | Management CRUD / export | Public published vacancy | Draft / private child | Cross-Site ID |
| --- | --- | --- | --- | --- |
| Anonymous | 401/403 | Public-safe serializers only | 404 | 404 |
| Authenticated non-admin (`editor`/`publisher`/`reviewer`/`viewer`) | 403 | Same as anonymous | 404 | 403/404 |
| Site Admin (Site A) | Allowed on Site A | Allowed | Allowed on Site A | Site B private data denied |
| Site Admin (Site B) | Allowed on Site B | Host-scoped | Site A denied | Site A IDs denied |
| University Main Site Admin | Main-owned vacancies only | May aggregate eligible public children read-only | No implied college write rights | Child Site management denied |
| Module `JOB_NOTICE_BOARD` disabled | Writes/list/overview/export 403 | Public routes 404 (no metadata leak) | N/A | N/A |

## Public-safe serializers & caching

- Public list/detail omit `created_by`, `updated_by`, `scheduled_publish_at`, draft notices, restricted documents, and raw editorial secrets.
- Draft, future-scheduled, and never-published archived vacancies are not publicly enumerable or detail-resolvable.
- Public jobs responses use `Cache-Control: private, no-store` and `Vary: Host`.
- Admin APIs use `Cache-Control: private, no-store`.
- Loop Grid `source=jobs` only serializes public-safe cards; module disable suppresses output.

## Files & object URLs

- Vacancy attachments reuse Documents/Media with MIME/extension checks and READY gates.
- Serving uses app-mediated download routes with `DocumentFileThrottle` (60/hour per Site+caller) and `Cache-Control: private, no-store`.
- Restricted, draft, hidden, or login-gated documents are not publicly downloadable even when UUID is guessed.
- Detach unlinks the vacancy reference without deleting the shared Document/MediaAsset.

## Abuse controls

- `JobNoticePublicThrottle`: 120/min per Host Site + visitor IP on public categories/list/detail.
- `DocumentFileThrottle` on vacancy and notice file delivery.
- External apply URLs require `https://` (or allow-listed `http://` hosts); `javascript:`, `data:`, and other unsafe schemes are rejected.
- Rich text (`description`, `duties`, `requirements`, instructions, notice bodies) is sanitized server-side.

## Applicant personal data — policy

| Decision | Choice |
| --- | --- |
| Collected fields | None — no applicant, CV, resume, or in-CMS application submission |
| Evaluation / scoring | Out of scope — no candidate, shortlist score, or interview-schedule models/routes |
| Public exposure | Vacancy metadata and public attachments only |
| CSV export columns | Fixed allowlist of vacancy metadata; formula-injection neutralized; no applicant/email/phone/CV columns |
| Export audit | `VACANCY_OVERVIEW_CSV_EXPORTED` with Site, filename, bytes, filters, row_count |

## Audit

| Action | Source |
| --- | --- |
| `VACANCY_CREATED` / `VACANCY_UPDATED` / `VACANCY_DELETED` | PostgreSQL trigger `cms_vacancy_audit` |
| Publish / cancel / close / deadline amend | `VacancyRevision` event types (`PUBLISHED`, `CANCELLED`, `DEADLINE_AMENDED`, …) plus row audit |
| Document attach / update / reorder / detach | `VACANCY_DOCUMENT_ATTACHED`, `VACANCY_DOCUMENT_UPDATED`, `VACANCY_DOCUMENT_REORDERED`, `VACANCY_DOCUMENT_DETACHED` via `record_event` |
| CSV export | `VACANCY_OVERVIEW_CSV_EXPORTED` |
| Auth denials | `AuthorizationAuditEvent` (`VACANCY_PERMISSION_CHECK`, `JOB_NOTICE_MODULE_GATE`, document attach denials) |

## Module disablement

Disabling `JOB_NOTICE_BOARD` blocks management lists/writes/overview/export (403) and hides public Job surfaces (404) without deleting stored Vacancy, notice, or attachment rows. Re-enabling restores access under the same Site Admin + publication rules.

## Related evidence

- Automated matrix: `apps/cms/tests/test_job_security_matrix.py`
- Per-feature suites: `tests/test_job_vacancies_api.py`, `test_job_lifecycle_api.py`, `test_job_documents_api.py`, `test_job_follow_up_notices_api.py`, `test_job_public_*`, `test_job_vacancy_overview_api.py`, `apps/cms/tests/test_job_navigation_widgets.py`
- QA pack: `docs/qa/P0-JOB-013/acceptance-results.json`
