# Site Staff Qualifications, Experience and Biography

Canonical professional background for Staff profiles. Biography and optional teaching/responsibility sections live on the Staff profile; ordered qualification and experience rows are nested resources. Only the stewarding home Site may mutate these fields.

## Profile fields

Patched via `/api/v1/sites/{site_pk}/staff-profiles/{id}/` (If-Match required):

| Field | Notes |
| --- | --- |
| `biography` | Sanitized rich HTML (`sanitize_rich_text`) for the About section |
| `about_sections` | Optional list of `{title, body}`. Each title is required when the body has content. Bodies are sanitized rich HTML. At most 12 sections. |
| `teaching_interests` | Kept in sync with an About section titled Teaching interests |
| `responsibilities` | Kept in sync with an About section titled Responsibilities |

Empty values are omitted from public payloads.

## Nested resources

| Method | Path |
| --- | --- |
| GET/POST | `.../qualifications/` |
| GET/PATCH/DELETE | `.../qualifications/{id}/` |
| POST | `.../qualifications/reorder/` `{ "order": [uuid…] }` |
| GET/POST | `.../experiences/` |
| GET/PATCH/DELETE | `.../experiences/{id}/` |
| POST | `.../experiences/reorder/` `{ "order": [uuid…] }` |

Qualification fields: `degree`, `field`, `institution`, `year_completed`, `verification_note`, `sort_order`.  
Experience fields: `employer`, `role_title`, `starts_on`, `ends_on`, `sort_order`.

Invalid years and inverted date ranges are rejected. Reorder requires every current id exactly once. Mutations do not alter affiliations or publication status.

## Migration / rollback

`cms.0061_staff_credentials_biography` adds profile columns and the nested tables with version/audit triggers. Rollback drops those columns/tables only.
