# Site Job Notice Board — Activation & Settings API (P0-JOB-001)

Per-Site activation, typed configuration, Organization subtree resolution, read-only University Main aggregation, cache invalidation, and audit contracts for the `JOB_NOTICE_BOARD` module.

## Module Registry

- **Module code**: `JOB_NOTICE_BOARD`
- **Migration**: `apps/sites/migrations/0033_job_notice_board_module.py`
  - Ships `JOB_NOTICE_BOARD` into `sites_module_implementation` and promotes `Module(code="JOB_NOTICE_BOARD")` to `status="IMPLEMENTED"`, `is_enabled=True`.
  - Creates `SiteJobNoticeSettings` with database guard (`sites_job_notice_settings_guard`) and audit (`sites_job_notice_settings_audit`) triggers.
- **Activation / deactivation**:
  - `POST /api/v1/sites/{site_pk}/modules/` (`{"module": <id>}`)
  - `POST /api/v1/sites/{site_pk}/modules/{id}/enable/` (requires `If-Match`)
  - `POST /api/v1/sites/{site_pk}/modules/{id}/disable/` (requires `If-Match`)
  - Disabling retains `SiteModule` and `SiteJobNoticeSettings` rows without deleting records while hiding public routes, widgets, `site-context` metadata, and admin navigation.

## Admin Settings API

- `GET /api/v1/sites/{site_pk}/job-notice-settings/`
- `PATCH /api/v1/sites/{site_pk}/job-notice-settings/` (requires `If-Match` strong ETag)

### Authorization & Audit

- Requires `sites.update` scoped to `{site_pk}` and an enabled `JOB_NOTICE_BOARD` module.
- Unauthorized attempts return `403` and record `API_PERMISSION_CHECK` (`outcome="DENY"`).
- Disabled-module attempts return `403` and record `JOB_NOTICE_MODULE_GATE` (`outcome="DENY"`).
- Successful writes emit database audit events (`SITE_JOB_NOTICE_SETTINGS_CREATED` / `SITE_JOB_NOTICE_SETTINGS_UPDATED`).

### Settings Fields

| Field | Type | Default | Constraints |
| --- | --- | --- | --- |
| `page_size` | integer | `20` | `5..100` |
| `default_sort` | enum | `CLOSING_SOONEST` | `CLOSING_SOONEST`, `PUBLISHED_DESC`, `TITLE_ASC`, `DEPARTMENT_ASC` |
| `archive_visibility` | enum | `SHOW_CLOSED` | `SHOW_CLOSED`, `ARCHIVE_TAB`, `HIDE_CLOSED` |
| `timezone` | string (IANA) | `Africa/Addis_Ababa` | Valid `zoneinfo.ZoneInfo` name |
| `public_list_path` | string | `/jobs` | Lowercase same-site path matching `CUSTOM_PATH` (not `/`) |
| `public_aggregation_eligible` | boolean | `false` | Read-only University Main aggregation opt-in |

### Organization Scope & Read-Only University Main Aggregation

- **College / non-main Site**: `mode = "mapped_organization"`, `organization_ids` = Site's mapped Organization unit and its descendants only, `aggregation_site_ids = []`, `aggregation_write_access = false`.
- **University Main (`is_main=True`)**: When child Sites enable `JOB_NOTICE_BOARD` and set `public_aggregation_eligible = true`, `mode = "main_with_eligible_aggregation"` and `aggregation_site_ids` lists eligible child Sites. `aggregation_write_access` is always `false`; Main Site Admins cannot modify child-Site settings or vacancies.

## Public Routes, Widgets & Cache Invalidation

- `GET /api/v1/site-context/` includes `configuration.job_notice_board` and `"JOB_NOTICE_BOARD"` in `modules` only when enabled.
- `GET /api/v1/site-context/jobs/` returns `200` with `settings`, `scope_mode`, `X-Job-Notice-Settings-Version`, `Cache-Control: private, no-store`, `Vary: Host` when enabled, and `404` when disabled.
- `GET /api/v1/site-context/widgets/?source=jobs` returns `200` when enabled and `404` when disabled.
- Public settings cache (`uog:site:{site_id}:job_notice_board:public_context`) is invalidated immediately on `save_job_notice_settings()`, `enable_module_for_site()`, and `disable_module_for_site()`, along with menu cache invalidation when `public_list_path` or module enablement changes.

## Unified Admin Navigation

- Section: **Job Notices** (`/sites/{id}/admin/job-notices`) — gated on `JOB_NOTICE_BOARD` enabled + `sites.update`.
  - **All Vacancies**: `/sites/{id}/admin/job-notices`
  - **Add Vacancy**: `/sites/{id}/admin/job-notices/new`
  - **Categories**: `/sites/{id}/admin/job-notices/categories`
  - **Settings**: `/sites/{id}/admin/job-notices/settings`
- Public route: `/jobs` (`frontend/apps/public-web/src/app/jobs/page.tsx`).
