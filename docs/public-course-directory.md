# Public Course Directory

## Delivery

The Host-scoped directory endpoint is `GET /api/v1/site-context/course-catalog/courses/`. It accepts `search` (or `q`), `department`, `program` (Program stable UUID), `classification` (`CORE` or `ELECTIVE`), `sort`, `page`, and `page_size`. Responses are cached per resolved Site and query and vary by Host.

The public page is `/academics/courses`. Course cards link to the Course canonical URL and show the owning Organization separately from the eligible Programs that use the Course.

## Publication and visibility policy

A standalone canonical Course appears only when its own status is `PUBLISHED` and its owner is within the resolved Site Organization scope. A Course used by a public Program appears when the Course itself is published and it is assigned in that Program's current published curriculum. Draft-only curriculum assignments do not make a Course visible. University Main considers only its own catalog and opted-in public aggregation Sites; canonical records sharing a canonical URL (or canonical owner, code and locale) are returned once.

Program, Department and classification filters apply to the eligible public Program associations. Department can match the Course owner or the owner of an eligible associated Program. Changing query parameters cannot expand the Host-resolved Site scope.

## QA evidence

Backend coverage is in `apps/sites/tests/test_public_course_catalog_directory.py`. It exercises combined search and filters, owner versus use, exclusion of draft-only associations, canonical deduplication for University Main, and Host-scoped Course details. The frontend directory coverage is in `frontend/apps/public-web/src/public-courses.test.tsx`.
