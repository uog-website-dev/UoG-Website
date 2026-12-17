# Public Academic Programs directory

The directory is served from the Site selected by the request `Host`. Query
parameters only narrow that Site's eligible result set; they cannot select a
different Site or Organization.

## Routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/site-context/course-catalog/` | Search, filter, sort, and paginate public Programs |
| `GET` | `/api/v1/site-context/course-catalog/programs/{stable_id}/` | Read an eligible Program by stable UUID |

Directory parameters are `search` (or `q`), `college`, `department`,
`degree_level`, `study_mode`, `sort`, `page`, and `page_size`. Search matches
Program title, code, and summary. Filters combine with AND. Supported sorts are
`TITLE_ASC`, `TITLE_DESC`, `CODE_ASC`, `CODE_DESC`, and `ORGANIZATION_ASC`;
stable UUID is the final tie breaker. The response includes the total count,
current and adjacent page numbers, records, and options for the filter controls.

College Sites include Programs owned by active Organizations in the mapped
Organization subtree. University Main includes its eligible local Programs and
deduplicated Programs from active Sites that opted into public aggregation and
permit the academic level. Site visibility and Organization scope always come
from the resolved host. A Program must be published, use a permitted level, and
have a published current curriculum unless that Site explicitly allows a
Program without one. The same eligibility rules apply to detail requests.

Responses use the platform's Site-scoped public cache (`site_id` namespace),
with directory query parameters or Program stable UUID in the resource key.
Cache entries expire using the existing five-minute public cache TTL. HTTP
responses require revalidation and vary by `Host` so shared browser/proxy caches
cannot reuse another Site's representation.

## Administration and deployment

Enable **Course Catalog** for the Site and publish Programs and their current
curricula in the catalog editor. To include a College Site in University Main,
set **Public aggregation eligible** on the College Site and **Main aggregate
enabled** on University Main. Configure permitted academic levels and the
no-current-curriculum policy on each Site. Public list/detail paths default to
`/academics` and `/academics`; the Program detail URL appends
`/programs/{stable_id}`.

No database migration is introduced by the public directory routes. Deploy the
backend and public web application together so the API and UI routes are both
available. OpenAPI documents both host-scoped endpoints under **Public Course
Catalog**.
