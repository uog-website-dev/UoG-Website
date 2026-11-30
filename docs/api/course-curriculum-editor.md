# Program curriculum editor API

Curriculum editing is Site-scoped and requires an authenticated principal with
`sites.update` access to the Program's owning Organization. Every route also
checks the Site's Course Catalog module.

## Routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/sites/{site}/course-catalog/programs/{program}/curriculum/` | List curriculum versions |
| `POST` | `/api/v1/sites/{site}/course-catalog/programs/{program}/curriculum/` | Create the next draft version |
| `GET` | `/api/v1/sites/{site}/course-catalog/programs/{program}/curriculum/{id}/` | Read a version and its strong `ETag` |
| `PATCH` | `/api/v1/sites/{site}/course-catalog/programs/{program}/curriculum/{id}/` | Replace a draft's ordered structure |
| `POST` | `/api/v1/sites/{site}/course-catalog/programs/{program}/curriculum/{id}/publish/` | Publish and lock a draft |

A curriculum document contains ordered `years`, each with ordered `terms`, and
each term with ordered Course `assignments`. `position` values are one-based
and consecutive. Institutions may provide different numbers of terms in each
year. Assignment ECTS and classification are Program-specific; canonical
lecture, laboratory, tutorial, practical, and other hours are read from the
Course record.

Example `PATCH` document:

```json
{
  "years": [
    {
      "title": "Year 1",
      "position": 1,
      "terms": [
        {
          "title": "Autumn",
          "position": 1,
          "assignments": [
            {
              "course_id": 42,
              "ects": "6.00",
              "classification": "CORE"
            }
          ]
        }
      ]
    }
  ]
}
```

Send the exact current strong `ETag` in `If-Match` for `PATCH` and publication.
Writes lock the version, compare the token, validate the full document, save
the replacement and audit event in one transaction. A missing token returns
`428`; a stale token returns `412`. Refresh and reconcile rather than retrying
the old document. Published versions are immutable; edit by creating a new
draft version.

Responses include server-calculated `total_ects`, core/elective subtotals, and
validation messages at the version, year, and term levels. Public Program
details expose only the latest published curriculum and omit internal notes,
editor IDs, and draft data. The existing assignment API remains available for
older unstructured curriculum records; new editor versions are stored with
explicit year and term relationships.

## Administration and deployment

Open the Program's **Curriculum** panel in Site administration, create a draft,
add the required year and term structure, search for Courses and assign them.
Set the Program ECTS and classification for each assignment, then save to
refresh authoritative totals. A `412` requires reloading the draft and
reapplying unsaved edits. Publishing requires at least one year and term and
ECTS on every assigned Course; it locks the version. Start later changes with
a new draft.

Deploy the backend migration before the frontend that uses these routes:

```text
python manage.py migrate sites
```

The migration adds curriculum version, year, and term tables and explicit
assignment-to-term links. Existing unstructured assignment rows are retained
and are not inferred into academic years or terms.
