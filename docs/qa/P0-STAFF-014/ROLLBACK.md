# Staff Directory P0 - Rollback and Recovery Plan

## Application-Level Rollback (Primary Recovery Path)

1. **Per-Site Module Disable**: Disable `STAFF_DIRECTORY` on any affected Site (`POST /api/v1/sites/{site_pk}/modules/{module_pk}/disable/` or Site Admin module toggle).
   - Effect: Public `/api/v1/site-context/staff/*`, `/api/v1/site-context/leadership/`, and `staff`/`leadership` widgets immediately return `404` or empty results; Staff header/footer menu links are hidden on the next render; admin write routes fail closed (`403`/`400`); all canonical profiles, affiliations, credentials, research links, leadership records, and audit trails are preserved.
2. **University Main Aggregation Cutoff**: Toggle `public_aggregation_eligible = false` in a College/Center's Staff Directory settings (`PATCH /api/v1/sites/{site_pk}/staff-directory/settings/`) to remove that Site's staff from University Main aggregation immediately without taking down the College's own directory.
3. **Profile-Level Rollback**: Unpublish (`DRAFT`) or archive (`ARCHIVED`) a single canonical `StaffProfile` from its stewarding home Site to withdraw it from every College and University Main directory, leadership listing, and widget immediately.
4. **Contact/Privacy Hotfix**: Toggle individual `contact_visibility` flags (`institutional_email`, `office_phone`, `office_location`, `photo`, `professional_website`, `approved_external_links`) to `false` on the canonical profile so those keys are immediately omitted from public JSON responses.

## Database and Migrations

- Staff Directory migrations through `P0-STAFF-013` are additive and verified free of Staff Directory migration drift (`python manage.py check` passed with 0 issues; `makemigrations --check --dry-run` reported 0 Staff model changes).
- Do **not** run destructive schema down-migrations on production as a first response; prefer module disablement or unpublishing so audit history and institutional records remain intact.
- If a full point-in-time database rollback is required during cutover, restore the pre-cutover PostgreSQL snapshot per infrastructure runbook and re-verify `python manage.py showmigrations cms sites`.

## Cache and Revalidation

- Public Staff Directory list and detail endpoints (`/api/v1/site-context/staff/`, `/api/v1/site-context/staff/{slug}/`) return `Cache-Control: private, no-store` and `Vary: Host`, ensuring immediate reflection of publish, unpublish, archive, affiliation, and contact-visibility changes without stale CDN/proxy copies.
- Menu cache invalidation runs automatically when `public_list_path` changes in `save_staff_directory_settings()` or when `STAFF_DIRECTORY` is enabled/disabled on a Site.

## Media / Object Storage

- Profile photos reference Site-owned `MediaAsset` rows (`on_delete=SET_NULL`). Unsetting a photo or unpublishing a profile does not delete underlying Media Library files, and quarantined/non-READY assets cannot be attached or served publicly.
