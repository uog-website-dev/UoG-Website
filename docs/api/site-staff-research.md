# Site Staff Research Keywords and Publications

Normalized research keywords, shareable publication records, and steward-only profile associations. ORCID / Google Scholar / research URLs live on the Staff profile. Automatic ORCID/OpenAlex synchronization is out of scope; stable identifiers are retained for future sync.

## Profile research links

Patched via `/api/v1/sites/{site_pk}/staff-profiles/{id}/` (If-Match required):

| Field | Notes |
| --- | --- |
| `orcid` | ORCID iD or `https://orcid.org/…`; stored as `0000-0000-0000-0000` |
| `google_scholar_url` | http(s) Google Scholar profile URL |
| `research_url` | Safe http(s) professional research page |

Invalid schemes/identifiers are rejected. Only the stewarding home Site may mutate these fields.

## Nested resources

| Method | Path |
| --- | --- |
| GET/PUT | `.../staff-profiles/{id}/research-keywords/` — PUT body `{ "keywords": ["…"] }` replaces the ordered set |
| GET/POST | `.../staff-profiles/{id}/publications/` — create-and-associate, or `{ "publication": uuid }` to link an existing record |
| DELETE | `.../staff-profiles/{id}/publications/{association_id}/` — If-Match required |
| POST | `.../staff-profiles/{id}/publications/reorder/` `{ "order": [uuid…] }` |
| GET/POST | `/api/v1/sites/{site_pk}/staff-publications/` — Site publication library |
| GET/PATCH | `/api/v1/sites/{site_pk}/staff-publications/{id}/` — If-Match on PATCH |

Publication fields: `title`, `authors`, `year`, `venue`, `doi`, `url`, `publication_type`, `description` (sanitized rich HTML).

## Duplicates and associations

Matching DOI or title/year yields **warnings only** — records are never auto-merged. The same publication may associate with multiple Staff profiles. A second association for the same staff/publication pair is rejected (400). Reorder requires every current association id exactly once.

## Migration / rollback

`cms.0062_staff_research_publications` adds profile research-link columns, keyword tables, publication and association tables with version/audit triggers. Rollback drops those columns/tables only.
