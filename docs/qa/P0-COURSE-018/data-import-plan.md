# Course Catalog legacy-data import plan

No legacy-data import is executed by this QA task. Use this mapping and validation plan for a staged pilot import after the source exports and academic owners are confirmed.

| Legacy input | Catalog target | Import rule |
| --- | --- | --- |
| Institution, College and Department codes | `OrganizationUnit` | Resolve by stable organization code and hierarchy. Reject unknown, inactive, ambiguous or out-of-Site owners. |
| Program identifier, code, title, summary, degree, duration, study modes, contacts | `CourseCatalogProgram` | Preserve source identifier in an import crosswalk; normalize code/slug; validate degree level and duration; import as DRAFT. Never replace an existing Program by title match. |
| Course identifier, code, title, owner, description, outcomes, prerequisites and hours | `CourseCatalogCourse` | Resolve identity by approved owner + code + locale and stewarded canonical ID. If a code or canonical URL already exists with conflicting identity, stop for steward review; do not overwrite or clone automatically. |
| Academic year, version label and effective year | `CourseCatalogCurriculumVersion` | Create a new DRAFT version for changed curriculum. Preserve prior published versions as immutable history. |
| Year, semester, ordered course placements, per-Program ECTS, classification | Curriculum years, terms and assignments | Resolve each Course through the crosswalk, validate same-Site ownership, finite ECTS range and unique placement. Preserve ECTS per Program assignment, not on the canonical Course. |
| Elective policy and options | Elective groups and assignments | Require academic owner approval for selection count, required ECTS and eligible options. Reject missing option references and inconsistent totals. |
| Approved/restricted Documents | Catalog resource associations | Import only stable Document IDs already present in the Document module. Retain access classification; never copy a private file into a public URL. |

## Validation and cutover

1. Obtain dated source extracts, source-system field definitions, approved academic policy and College data-owner signoff. Keep the source files read-only and record checksums.
2. Load to staging tables with source row IDs. Produce a dry-run report of row counts, unresolved Organization and Course references, duplicates, status mappings, malformed values and proposed creates/updates.
3. Treat a canonical Course match as a review candidate, not an update instruction. A Course steward explicitly resolves each collision as existing record, new record or approved canonical merge before application.
4. Validate complete Program curricula, elective rules and expected required-credit totals with College-approved oracle cases. Do not publish until the College administrator approves the report.
5. Apply idempotently using the source-ID crosswalk; create/update draft records only. Produce a before/after diff and audit record. Publish through the normal review workflow after spot-checking each College Site and University Main aggregation.
6. Verify public endpoints and Document links on each Site; verify restricted files with an unauthorized identity. Retain import reports, crosswalk, checksums and approvals with the release evidence.

No source export, official academic credit oracle, College data-owner approval or production crosswalk was supplied for this task, so this plan is ready for use but the production import is not certified as ready to execute.
