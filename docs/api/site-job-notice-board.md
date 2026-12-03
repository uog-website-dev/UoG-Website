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
  - **Overview**: `/sites/{id}/admin/job-notices/overview`
  - **All Vacancies**: `/sites/{id}/admin/job-notices`
  - **Add Vacancy**: `/sites/{id}/admin/job-notices/new`
  - **Edit Vacancy**: `/sites/{id}/admin/job-notices/{vacancyId}/edit`
  - **Preview Vacancy**: `/sites/{id}/admin/job-notices/{vacancyId}/preview`
  - **Categories**: `/sites/{id}/admin/job-notices/categories`
  - **Settings**: `/sites/{id}/admin/job-notices/settings`
- Public routes: `/jobs` (`frontend/apps/public-web/src/app/jobs/page.tsx`) and `/jobs/[slug]` (`frontend/apps/public-web/src/app/jobs/[slug]/page.tsx`).

### Authorization, audit & privacy (`P0-JOB-013`)

- Site Administrator (`sites.update`) + `JOB_NOTICE_BOARD` on all admin APIs; nested/bulk/export use the same ownership checks.
- Dedicated document association audit actions, public `JobNoticePublicThrottle`, and no applicant/CV storage.
- See [job-security-privacy.md](./job-security-privacy.md) and `docs/qa/P0-JOB-013/`.

### Pilot verification & Go/No-Go (`P0-JOB-014`)

- Ops seed: `python manage.py seed_job_pilot --site-code <CODE> --publish --aggregation-eligible --replace`
- Release harness: `apps/cms/tests/test_job_release_pilot.py`
- Evidence pack: [job-release-gate.md](./job-release-gate.md) and `docs/qa/P0-JOB-014/`

### Vacancy Overview & CSV Export (`P0-JOB-012`)

- **Admin APIs** (owning-Site only; University Main does **not** aggregate college vacancies here):
  - `GET /api/v1/sites/{site_pk}/vacancies/overview/` — dashboard counts by editorial status, application status, organization, category, and closing-soon window, plus a searchable paginated metadata table.
  - `GET /api/v1/sites/{site_pk}/vacancies/export/` — formula-injection-safe CSV of non-sensitive vacancy metadata (no applicant fields); audited as `VACANCY_OVERVIEW_CSV_EXPORTED`.
- **Authorization**: `sites.update` + enabled `JOB_NOTICE_BOARD`. Cross-Site and disabled-module requests return `403` with deny audit. Counts and rows never include applicant volumes or PII.
- **Filters**: `search`, `status`, `application_status`, `organization`, `category`, employment facets, `date_from` / `date_to` (interpreted in Site Job Notice timezone), `date_field` (`updated_at`|`published_at`|`closes_at`|`created_at`), `closing_within_days` (metric window), `closing_soon`, `featured`, `ordering`, `page`, `page_size` (max 100). Export capped at 5000 rows.
- **Admin UI**: Overview nav item with metric cards, organization/category breakdowns, searchable table, and Export CSV (`SiteJobVacancyOverview`).

## Vacancy Records & Immutable History API (P0-JOB-002)

- **Models & Migration**: `apps/cms/job_vacancy_models.py` (`Vacancy`, `VacancyRevision`), `apps/cms/migrations/0068_job_vacancies.py`
  - Immutable UUID `id`, immutable owning `site`, `organization` constrained to owning Site's Organization subtree, per-Site case-insensitive unique `reference_number` (`cms_vacancy_site_ref_ci_uniq`), per-Site unique safe `slug`, nonnegative `positions_count`, sanitized rich text (`description`, `duties`, `requirements`), dates (`opens_at`, `closes_at`), status (`DRAFT`, `PUBLISHED`, `CLOSED`, `ARCHIVED`), server-managed `version`, and audit fields.
  - PostgreSQL triggers enforce immutability/constraints (`cms_vacancy_guard`), database audit logging (`cms_vacancy_audit`), and append-only revision history (`cms_vacancy_revision_immutable`).

### Admin Endpoints

All endpoints require `sites.update` scoped to `{site_pk}` and an enabled `JOB_NOTICE_BOARD` module. Cross-Site requests fail with `403` (audited in `AuthorizationAuditEvent`) or `404` (strict Site-scoped UUID lookup).

- `GET /api/v1/sites/{site_pk}/vacancies/` — Server-side search (`search`), filters (`status`, `include_archived`, `organization`, `employment_category`, `employment_type`), ordering, and pagination (`page`, `page_size`). Current listings exclude `ARCHIVED` by default unless `status=ARCHIVED` or `include_archived=true`.
- `POST /api/v1/sites/{site_pk}/vacancies/` — Create a new `DRAFT` vacancy (`201` + strong `ETag`).
- `GET /api/v1/sites/{site_pk}/vacancies/organizations/` — Allowed Organization units inside the Site's hierarchy.
- `GET /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/` — Retrieve vacancy with strong `ETag`.
- `PATCH /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/` — Conditional update requiring `If-Match` (`428` missing, `412` stale).
- `GET /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/preview/` — Safe server-sanitized preview for authorized Site Admins.
- `GET /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/history/` — Immutable `VacancyRevision` log of material edits and publication/archive events.
- `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/duplicate/` — Creates a brand-new `DRAFT` vacancy with a new UUID, unique copy reference number, and unique slug (`published_at=null`); never silently republishes.
- `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/{publish|unpublish|archive|restore}/` — Lifecycle transitions requiring `If-Match` strong ETag and recording an immutable `VacancyRevision`.

### Public Vacancy Endpoints

- `GET /api/v1/site-context/jobs/` — Paginated published, non-archived vacancies in the resolved Site's scope (including eligible child Sites on University Main), with sanitized rich text, applicable `categories` list, `default_sort`/`page_size` from `SiteJobNoticeSettings`, and filters (`category` by slug or UUID, `employment_type`, `workplace_mode`, `search`).
- `GET /api/v1/site-context/jobs/categories/` — Active, Site-applicable `JOBS` categories that have at least one published non-archived vacancy in the resolved Site's scope.
- `GET /api/v1/site-context/jobs/{slug}/` — Published, non-archived vacancy detail with sanitized HTML, categories, workplace mode, experience, and optional salary disclosure (figures omitted when `salary_disclosure = NOT_DISCLOSED`; `404` for drafts, archived, other-Site, or disabled module).
- `GET /api/v1/site-context/widgets/?source=jobs&category={slug_or_uuid}` — Site-scoped widget feed filtered by active `JOBS` category identifier.

## Site-Scoped Vacancy Categories & Employment Attributes (P0-JOB-003)

- **Shared Taxonomy Reuse**: Reuses `apps.api.models.Category` with `kind=Category.Kind.JOBS` (`apps/api/migrations/0011_job_category_kind.py`) and attaches via `Vacancy.categories` M2M (`apps/cms/migrations/0069_vacancy_categories_and_attributes.py`).
- **Admin Category Endpoints** (require `sites.update` + enabled `JOB_NOTICE_BOARD`):
  - `GET /api/v1/sites/{site_pk}/vacancy-categories/?include_inactive=true|false` — Ordered by `position, name` with `vacancy_count`.
  - `POST /api/v1/sites/{site_pk}/vacancy-categories/` — Create configurable category (`name`, optional `slug`, `description`, `position`, `is_active`); slug unique within Site.
  - `POST /api/v1/sites/{site_pk}/vacancy-categories/seed-defaults/` — Adds recommended starter categories (`Academic`, `Administrative`, `Technical`, `Research`) on demand without hardcoding.
  - `PATCH /api/v1/sites/{site_pk}/vacancy-categories/{category_id}/` — Rename (slug remains stable unless explicitly supplied), reorder (`position`), or toggle `is_active`. Deactivating prevents assignment to new vacancies while preserving existing vacancy history.
  - `DELETE /api/v1/sites/{site_pk}/vacancy-categories/{category_id}/?reassign_to={uuid}` — Blocks with `409 Conflict` (`category_in_use`, `vacancy_count`) when referenced without `reassign_to`; atomically reassigns referencing vacancies to the chosen active same-Site category (recording `VacancyRevision` entries) before deleting.
- **Structured Employment Attributes on `Vacancy`**:
  - `workplace_mode` (`ON_SITE`, `HYBRID`, `REMOTE`)
  - `experience_level` (`""`, `ENTRY`, `MID`, `SENIOR`, `LEAD`, `EXECUTIVE`, `ACADEMIC_RANK`), `experience_years_min`, `experience_years_max`
  - Optional salary disclosure: `salary_disclosure` (`NOT_DISCLOSED`, `RANGE`, `FIXED`, `NEGOTIABLE`, `INSTITUTIONAL_SCALE`), `salary_min`, `salary_max`, `salary_currency`, `salary_period` (`MONTHLY`, `ANNUAL`, `HOURLY`, `CONTRACT`), `salary_note`.

## Application Instructions, External Links & Deadlines (`P0-JOB-004`)

This platform publishes official vacancy notices and optional external links only. It **never** exposes application submission, CV upload, or applicant record endpoints and never proxies external forms.

### Application Modes & URL Safety
- `application_mode`:
  - `INSTRUCTIONS_ONLY`: How-to-apply instructions and office/contact details only; setting `external_apply_url` is rejected and no Apply button is ever rendered.
  - `EXTERNAL_LINK_ONLY`: Requires a validated `external_apply_url` (`https://` required by default; `http://` is only accepted when the host is explicitly listed in `settings.JOB_NOTICE_ALLOWED_HTTP_HOSTS`). Unsafe protocols (`javascript:`, `data:`, `vbscript:`, `file:`, `ftp:`, `mailto:`, relative paths, embedded credentials) and malformed URLs are rejected server-side (`400`).
  - `BOTH`: Combines sanitized `application_instructions` / `application_contact` with a validated `external_apply_url`.
- `application_instructions`: Rich text HTML sanitized server-side via `sanitize_rich_text()` (links automatically receive `rel="noopener noreferrer"`).
- `external_apply_label` + `external_apply_domain`: Public CTA defaults to `"Apply on External Website"`, explicitly indicates that applications occur on an external website, displays the destination domain, and opens new tabs with `rel="noopener noreferrer nofollow"`.

### Timezone-Aware Inclusive Deadlines & Lifecycle
- `opens_at` and `closes_at` are stored as timezone-aware UTC instants and formatted in the configured Site timezone (`SiteJobNoticeSettings.timezone`, or optional per-vacancy `application_timezone` override), including DST transitions (`closes_at_local`, `closes_at_display`, `effective_timezone`).
- Opening time must be strictly before closing deadline (`opens_at < closes_at`).
- A closing deadline (`closes_at`) is required before publishing (`POST .../publish/`) and cannot be cleared while published.
- **Inclusive deadline semantics**: A published notice accepts applications when `(opens_at is null or now >= opens_at)` and `now <= closes_at`. Strictly after `closes_at` (`now > closes_at`), or after explicit `POST .../close/` or `POST .../cancel/`, `application_state` becomes `CLOSED` / `CANCELLED`, `cta.apply_enabled` becomes `false`, and `cta.external_url` is withheld (`null`), while `/api/v1/site-context/jobs/<slug>/` retains vacancy details, deadline history, and instructions.

## Publication & Vacancy Lifecycle (`P0-JOB-005`)

- **Separated Editorial vs. Application Status**:
  - `editorial_status`: `DRAFT`, `PUBLISHED`, or `ARCHIVED`. Drafts and future-scheduled notices (`scheduled_publish_at > now`) return `404` on public APIs and guessed URLs. No destructive `DELETE` endpoint exists.
  - `application_status` (computed server-side using one request-scoped timestamp across list, detail, and widgets):
    1. Explicit `CANCELLED` override (`lifecycle_override = "CANCELLED"`) — always overrides date-derived status.
    2. Manual `CLOSED` override (`lifecycle_override = "CLOSED"`) — disables public Apply CTA even when `closes_at` is in the future.
    3. `UPCOMING` (`now < opens_at`), `OPEN` (`opens_at <= now <= closes_at`), `CLOSED` (`now > closes_at` or `ARCHIVED`).
- **Audited Lifecycle Transitions** (`POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/{action}/`, requiring `If-Match` ETag):
  - `publish`: Validates record completeness, required `closes_at`, opening/closing order, and external URL safety; captures immutable `original_closes_at` on first publication.
  - `unpublish`, `archive`, `restore`, `reopen`: Enforces Site Admin RBAC + row-level lock (`select_for_update`), records `VacancyRevision`, and invalidates public, widget, and search caches.
  - `close` & `cancel`: Require a non-empty `reason` (max 500 chars), persisted on `Vacancy.lifecycle_reason` and immutable `VacancyRevision.reason`.
- **Deadline Amendments & Archive Visibility**:
  - Amending `closes_at` on a published vacancy preserves `original_closes_at`, increments `deadline_amended_count`, records `VacancyRevision(event_type="DEADLINE_AMENDED")` with `previous_closes_at` and optional `amendment_reason`, and immediately invalidates public/widget/search caches.
  - `ARCHIVED` vacancies are always absent from active public listings and widgets; `?view=archive` and detail URLs honor `SiteJobNoticeSettings.archive_visibility` (`SHOW_CLOSED`, `ARCHIVE_TAB`, `HIDE_CLOSED`).

## Official Vacancy Documents (`P0-JOB-006`)

- **Document Reference Model & Migration**: `apps/cms/job_vacancy_models.py` (`VacancyDocumentAttachment`, `VacancyDocumentType`, `VacancyDocumentVersionPolicy`), `apps/cms/migrations/0072_vacancy_document_attachments.py`.
  - References existing `apps.cms.models.Document` (`on_delete=SET_NULL`) and Site Media `MediaAsset` records rather than storing independent blobs.
  - Supports optional label override (`title`), `document_type` (`OFFICIAL_NOTICE`, `JOB_DESCRIPTION`, `APPLICATION_FORM`, `ELIGIBILITY_CRITERIA`, `ADDENDUM`, `OTHER`), `position` (display order), and `version_policy` (`PINNED` vs `LATEST`).
  - Preserves pinned revision/version metadata (`pinned_revision_number`, `pinned_version_label`, `pinned_file_reference`) and never deletes shared `Document` or `MediaAsset` records on unlink (AC05, AC06).

### Admin Document Attachment Endpoints

All endpoints require `sites.update` on `{site_pk}` and an enabled `JOB_NOTICE_BOARD` module:
- `GET /api/v1/sites/{site_pk}/vacancies/available-documents/?search=...` — Lists READY, safe-MIME Site-owned documents eligible to attach.
- `GET /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/` — Lists attached documents with `effective_visibility` (`PUBLIC`, `LOGIN_REQUIRED`, `DRAFT`, `RESTRICTED`, `UNAVAILABLE`), `has_newer_version`, file type, and byte size.
- `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/` — Attaches an authorized document (`document_id`, `title`, `document_type`, `position`, `version_policy`). Enforces Site ownership or explicit cross-Site authorization for non-restricted public documents only (`403` + `AuthorizationAuditEvent` DENY for another Site's restricted or unauthorized files) and validates safe file types via `validate_document_file()`.
- `PATCH /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/{attachment_id}/` — Updates label, type, display order, `version_policy`, or `sync_to_latest: true` to advance a `PINNED` attachment to the latest approved version.
- `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/reorder/` — Atomically updates `position` across all attachments for the vacancy (`{"attachment_ids": [...]}`).
- `DELETE /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/{attachment_id}/` — Unlinks the attachment row only; shared `Document` and `MediaAsset` remain untouched.

### Public Document Policy & Safe File Delivery

- `GET /api/v1/site-context/jobs/{slug}/` includes `documents[]` for published vacancies:
  - `DRAFT`, `HIDDEN`, `UNLISTED`, future-scheduled, and `visible_to_public=False` documents are completely omitted (AC02, AC03).
  - Orphaned or unavailable documents degrade gracefully (`available: false`, `download_url: null`, `effective_visibility: "UNAVAILABLE"`) without breaking the vacancy page (AC07).
- `GET /api/v1/site-context/jobs/{slug}/documents/{attachment_id}/file/[?inline=1]` — Throttled (`DocumentFileThrottle`) live policy-enforced streaming endpoint:
  - Re-validates vacancy publication, live document visibility, login requirement (`401` if `require_login_to_download=True` for anonymous callers), `PINNED` vs `LATEST` asset reference, and READY media scan status.
  - Restricted, draft, missing, or guessed URLs return `404` and record `AuditEvent(action="DOCUMENT_FILE_ACCESS_DENIED")`.
  - Streams via `document_file_response()` with `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-store, max-age=0`, inline preview for PDF (`?inline=1`), forced attachment for non-PDF types, and `AuditEvent(action="DOCUMENT_FILE_DELIVERED")`.

## Follow-up Notices & Official Results (`P0-JOB-007`)

- **Models & Migration**: `apps/cms/job_vacancy_models.py` (`VacancyNotice`, `VacancyNoticeCategory`, `VacancyNoticeStatus`, `VacancyNoticeDocument`, `VacancyNoticeRevision`), `apps/cms/migrations/0073_vacancy_follow_up_notices.py`.
  - Categories: `SHORTLIST`, `EXAM`, `INTERVIEW`, `RESULT`, `OTHER`.
  - Statuses: `DRAFT`, `PUBLISHED`, `WITHDRAWN`.
  - Rich text `body` sanitized server-side via `sanitize_rich_text()`.
  - PostgreSQL triggers enforce immutability & server-managed versioning (`cms_vacancy_notice_guard`), database audit logging (`cms_vacancy_notice_audit`), and append-only revision history (`cms_vacancy_notice_revision_immutable`).
  - No candidate records, applicant scoring, shortlist computation, or interview scheduling workflows exist in the CMS.
- **Independence & HR Confirmation**:
  - Creating, editing, publishing, withdrawing, reordering, or attaching documents to a follow-up notice never alters or republishes the parent `Vacancy` row (`version`, `status`, `published_at`, `updated_at`, `lifecycle_override` remain unchanged) and is allowed after the vacancy closing deadline.
  - Publishing (`POST .../notices/{notice_id}/publish/`) requires explicit `{"hr_approval_confirmed": true}` confirmation and records `hr_approval_confirmed_at` and `hr_approval_confirmed_by`.
- **Admin Endpoints** (require `sites.update` + enabled `JOB_NOTICE_BOARD`; cross-Site access denied `403`/`404`):
  - `GET`, `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/`
  - `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/reorder/`
  - `GET`, `PATCH /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/`
  - `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/publish/`
  - `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/withdraw/`
  - `GET /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/history/`
  - `POST /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/documents/`
  - `DELETE /api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/documents/{attachment_id}/`
- **Public Timeline & Attachment Security**:
  - `GET /api/v1/site-context/jobs/{slug}/` and `GET /api/v1/site-context/jobs/{slug}/notices/` return ONLY `PUBLISHED` notices in configured `(display_order, published_at)` order with `Cache-Control: private, no-store`, `Vary: Host`.
  - `GET /api/v1/site-context/jobs/{slug}/notices/{notice_id}/documents/{attachment_id}/file/[?inline=1]` re-evaluates live vacancy publication, notice publication (`404` for draft/withdrawn), Document Library visibility (`404` for restricted/draft, `401` for login-required), and READY media status.

### Public Listing, Search, Filters, Aggregation & Pagination (`P0-JOB-008`)

- **Database Indexes (`cms.0074_vacancy_public_search_indexes`)**: Composite indexes on `Vacancy` covering `(site, status, published_at)`, `(site, status, employment_type)`, `(site, status, opens_at, closes_at)`, and `(organization, status, closes_at)` for fast server-side filtering, sorting, and pagination.
- **Query-Layer Tenancy & Deduplication**:
  - College/unit Sites strictly evaluate `Q(site_id=site.pk, organization_id__in=subtree(site))`. Client query parameters (`site`, `site_id`, `include_drafts`, out-of-scope `organization`, `status=DRAFT`, `status=ARCHIVED`) can never bypass Host-resolved Site tenancy.
  - University Main (`is_main=True`) aggregates its own Organization subtree plus each eligible child Site (`JOB_NOTICE_BOARD` enabled and `public_aggregation_eligible=True`) scoped to that child Site's subtree. `Exists` subqueries and UUID deduplication prevent duplicate vacancy rows and merge duplicate category slugs across aggregated Sites.
- **Server-Side Search, Combined Filters, Sort & Pagination (`GET /api/v1/site-context/jobs/`)**:
  - Query parameters: `search` (or `q`), `status` (`ALL`, `OPEN`, `UPCOMING`, `CLOSED`), `view` (`active`, `archive`), `category` (UUID or slug), `organization` (ID or code, intersected with allowed Site scope), `employment_type`, `workplace_mode`, `sort` (`CLOSING_SOONEST`, `PUBLISHED_DESC`, `TITLE_ASC`, `DEPARTMENT_ASC`), `page`, `page_size`.
  - Deterministic sorting uses UUID `id` as final tie-breaker across all sort modes.
  - Response includes `count`, `next`, `previous`, `page`, `page_size`, `total_pages`, `results`, `categories`, `organizations`, `status_counts` (`all`, `open`, `upcoming`, `closed`), `archive_count`, `sort`, `status`, `timezone`, `settings`, `scope_mode`, and `view`.
- **Responsive Public UI (`PublicJobNoticeBoardPage`)**:
  - URL-synchronized search, Open/Upcoming/Closed status tabs (respecting `SHOW_CLOSED` / `ARCHIVE_TAB` / `HIDE_CLOSED`), Organization/Category/Employment Type/Workplace filters, Sort, and accessible pagination.
  - Responsive semantic `<article>` cards with keyboard-focusable heading links, timezone-formatted deadlines, and distinct accessible Loading, Empty, and No-Match (with Reset) states.

### Menus & Loop Grid widgets (`P0-JOB-011`)

- Menu Manager destinations `jobs` / `jobcat` and Loop Grid `source=jobs` (featured, Open/Upcoming, category, sort, limit). See [job-menu-widgets.md](./job-menu-widgets.md).

### Alphabetical All / A–Z / Other Browsing (`P0-JOB-010`)

- **Denormalized Title Keys (`cms.0075_vacancy_title_alphabet`)**:
  - Adds `Vacancy.title_sort_key` (NFC + casefolded normalized title) and `Vacancy.title_letter` (Latin `A`–`Z`, or blank for **Other**) maintained on every save, with indexes `(site, status, title_letter, title_sort_key)` and `(title_sort_key, id)`.
  - Non-Latin script initials, leading numerals, and residual symbol-only titles are grouped under **Other** (`letter=OTHER`) and remain discoverable via **All** and keyword/reference search (AC05).
- **Server-Side Letter Filter (`GET /api/v1/site-context/jobs/?letter=`)**:
  - Query parameter `letter` accepts `A`–`Z`, `OTHER` / `#`, or `all` / omitted (All). Invalid values are treated as All.
  - Letter browsing combines with `search`, `category`, `organization`, `employment_type`, `workplace_mode`, `status`, and `view` (AC02) while preserving Site/Organization tenancy and UUID deduplication (AC07).
  - Reference-number search matches remain visible regardless of the selected title letter (AC06).
  - Response includes `letter` and `letter_counts` (`value`, `label`, `available`, `count` for `A`–`Z` + `OTHER`). Selecting a letter without an explicit `sort` defaults to `TITLE_ASC` for predictable alphabetical reading order.
- **Accessible Public A–Z Controls**:
  - Responsive All / A–Z / Other button strip (`data-testid="jobs-az-letter-nav"`) synchronized to the shareable URL (`?letter=`), resets pagination on change (AC04), disables unavailable letters, and exposes clear `aria-label` / `aria-pressed` semantics (AC08).


### Public Vacancy Detail, Canonical SEO Route & Historic Access (`P0-JOB-009`)

- **Canonical Slug & UUID Resolution (`GET /api/v1/site-context/jobs/{slug_or_uuid}/`)**:
  - Resolves published eligible vacancies strictly within the Host-resolved Site's Organization subtree (or University Main's eligible read-only aggregation scope) by canonical `slug` or UUID `id`.
  - Returns safe `404` for drafts, future-scheduled vacancies, disabled modules, ineligible child Sites, cross-Site URL guesses, never-published archived records, and invalid slugs.
  - Enriches the public detail payload with `canonical_path`, `seo` (`meta_title`, `meta_description`, `canonical_path`, `robots`), and `breadcrumbs` (`Home`, `Job Notice Board`, `<Vacancy Title>`), while strictly omitting private/editorial fields (`created_by`, `updated_by`, `scheduled_publish_at`, `is_scheduled_pending`, `duplicated_from`, raw `external_apply_url`, draft/withdrawn notices, and restricted documents).
- **Next.js Server Route & Site-Branded Accessible Detail UI (`app/jobs/[slug]/page.tsx`, `PublicJobNoticeDetailPage`)**:
  - Server-renders `generateMetadata` (canonical URL, OpenGraph, `index/noindex` robots) via `jobVacancyRouteMetadata()`, emits Next.js `notFound()` on missing/unauthorized vacancies, and redirects UUID lookups to the canonical `/jobs/{slug}` URL.
  - Renders Site-branded header and breadcrumb integration (`usePublicSiteBranding`, `usePublicBreadcrumbTitle`), structured `<dl>` Vacancy Details overview, timezone-aware Application Window & Deadline, sanitized Description/Duties/Requirements, Official Documents, chronological Official Follow-up Notices & Results timeline (preserving historic access), gated How to Apply / External CTA, and Schema.org `JobPosting` JSON-LD.






