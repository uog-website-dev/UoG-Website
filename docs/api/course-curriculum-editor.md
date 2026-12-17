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
| `GET` | `/api/v1/sites/public/{site}/course-catalog/programs/{slug}/curricula/` | List published current and historical versions |
| `GET` | `/api/v1/sites/public/{site}/course-catalog/curricula/{stable_id}/` | Read a published snapshot by stable identifier |

A draft has a version label and effective academic year. Create an empty draft
with `{}` or clone a published version by sending
`{"clone_from": <admin-version-id>, "label": "2027 revision",
"effective_academic_year": "2027/28"}`. Cloning copies the full structure,
ECTS policy, groups, assignments, and internal notes into an independently
editable draft. Admin responses identify the source and include a comparison
summary. Cloning a historical version and republishing it is the supported
rollback workflow; published snapshots are never edited.

A curriculum document contains ordered `years`, each with ordered `terms`, and
each term with ordered Course `assignments`. `position` values are one-based
and consecutive. Institutions may provide different numbers of terms in each
year. Assignment ECTS and classification are Program-specific; canonical
lecture, laboratory, tutorial, practical, and other hours are read from the
Course record. Elective groups and the target ECTS policy are stored on the
curriculum version, not on the mutable Program, so every validation result is
reproducible for that version.

Example `PATCH` document:

```json
{
  "target_ects": "180.00",
  "ects_tolerance": "2.00",
  "ects_mismatch_policy": "WARN",
  "years": [
    {
      "title": "Year 1",
      "position": 1,
      "terms": [
        {
          "title": "Autumn",
          "position": 1,
          "elective_groups": [
            {
              "name": "Humanities",
              "required_selection_count": 1,
              "required_ects": "5.00",
              "eligible_course_ids": [72, 73]
            }
          ],
          "assignments": [
            {
              "course_id": 42,
              "ects": "6.00",
              "classification": "CORE",
              "elective_group": ""
            },
            {
              "course_id": 72,
              "ects": "5.00",
              "classification": "ELECTIVE",
              "elective_group": "Humanities"
            },
            {
              "course_id": 73,
              "ects": "7.00",
              "classification": "ELECTIVE",
              "elective_group": "Humanities"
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
the old document. Publication requires an effective academic year and
atomically publishes the draft, makes it the Program's sole current public
version, and retains prior published versions as history. Published identifiers
are UUIDs and their public URLs remain stable across later publication cycles.
Published versions are immutable; edit by creating a new draft version.

`required_selection_count` and `required_ects` may be supplied individually or
together; at least one must be positive. When a group specifies only a
selection count, its required elective credit contribution is the sum of the
lowest-ECTS required number of eligible assigned Courses. When `required_ects`
is supplied, that configured credit amount contributes to graduation totals.
All assigned elective choices remain visible as `available_elective_ects` and
are never all counted toward graduation requirements. Core credits plus
required group credits form `required_total_ects`.

The version-level `target_ects` is optional. When configured, a difference
greater than `ects_tolerance` produces a validation result. `BLOCK` makes it a
publication error; `WARN` permits publishing only after the caller explicitly
sends `{"acknowledge_warnings": true}` to the publish route. Critical
validation errors always prevent publication. Validation results include a
severity, stable code, actionable fix, and affected year, term, group, and/or
Course where applicable. The same server-generated results and credit totals
are returned to the admin editor; the client does not recalculate them.

Responses include required/core/elective-credit totals and validation results
at the version, year, and term levels. Public Program details expose the
designated current version. Public curriculum routes expose published
historical snapshots only and omit internal notes, editor IDs, validation
messages, and draft data. Site settings can explicitly allow a published
Program without a current curriculum; by default such Programs are omitted
from public listings and detail routes. The existing assignment API remains available for
older unstructured curriculum records; new editor versions are stored with
explicit year and term relationships.

## Administration and deployment

Open the Program's **Curriculum** panel in Site administration, select a
published version and clone it as a draft (or create an empty initial draft),
add the required year and term structure, search for Courses and assign them.
Set the Program ECTS and classification for each assignment. Configure each
elective group's eligible Courses and selection/ECTS requirement, then set the
version label, effective year, target, tolerance, and mismatch policy as needed.
Save to refresh authoritative totals and validation. Use **Preview curriculum**
to review the draft and its validation/comparison summary. Resolve all errors; review and explicitly
acknowledge warnings to publish under the `WARN` policy. A `412` requires
reloading the draft and reapplying unsaved edits. Publishing locks the version.
Start later changes with a new draft.

Deploy the backend migration before the frontend that uses these routes:

```text
python manage.py migrate sites
```

The migrations add curriculum version target policy, term-scoped elective
groups, stable snapshot identifiers/current designation, and explicit
assignment-to-group links. Existing unstructured
assignment rows are retained and are not inferred into academic years, terms,
or elective groups.
