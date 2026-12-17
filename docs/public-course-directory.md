# Public Course Directory

## Delivery

The Host-scoped directory endpoint is `GET /api/v1/site-context/course-catalog/courses/`. It accepts `search` (or `q`), `department`, `program` (Program stable UUID), `classification` (`CORE` or `ELECTIVE`), `sort`, `page`, and `page_size`. Responses are cached per resolved Site and query and vary by Host.

The public page is `/academics/courses`. Course cards link to the Course canonical URL and show the owning Organization separately from the eligible Programs that use the Course.

The canonical public Course detail route is `/academics/courses/<slug>`, backed by `GET /api/v1/site-context/course-catalog/courses/<slug>/`. The detail projection includes the owner, description, learning outcomes, syllabus, contact hours, public prerequisite/corequisite Courses, and approved resources. Program associations are built only from eligible Programs and published curriculum versions; each row includes the effective academic year, version label, Course-specific ECTS, classification, year and semester. Draft curricula, draft assignments, unpublished Programs and nonpublic related Courses are omitted. Course detail metadata resolves against the request Host and emits canonical Open Graph metadata.

Both the Program and Course directories accept `letter=A` through `letter=Z`; `letter=ALL` or omitting the parameter includes all eligible titles. Matching and title sorting use Unicode NFKD normalization with combining marks removed and casefolding, so accented Latin titles use their base letter. Leading punctuation, symbols and spaces are skipped. Titles whose first substantive character is a digit or non-Latin letter remain visible under All but are not placed in an A-Z letter bucket. Course title search is independent from the exact/prefix `code` filter. Letter and filters are applied only after the public Site-scoped eligible dataset is resolved.

## Publication and visibility policy

A standalone canonical Course appears only when its own status is `PUBLISHED` and its owner is within the resolved Site Organization scope. A Course used by a public Program appears when the Course itself is published and it is assigned in that Program's current published curriculum. Draft-only curriculum assignments do not make a Course visible. University Main considers only its own catalog and opted-in public aggregation Sites; canonical records sharing a canonical URL (or canonical owner, code and locale) are returned once.

Program, Department and classification filters apply to the eligible public Program associations. Department can match the Course owner or the owner of an eligible associated Program. Changing query parameters cannot expand the Host-resolved Site scope.

## QA evidence

Backend coverage is in `apps/sites/tests/test_public_course_catalog_directory.py`. It exercises combined search and filters, owner versus use, exclusion of draft-only associations, canonical deduplication for University Main, and Host-scoped Course details. The frontend directory coverage is in `frontend/apps/public-web/src/public-courses.test.tsx`.
