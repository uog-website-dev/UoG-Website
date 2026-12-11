# Course Catalog pilot deployment and rollback runbook

## Pre-deployment gate

- Confirm backup and restore test for the production database and Document/media storage at the same recovery point.
- Review the pending `sites` and `cms` migration plan against the release commit. The Course Catalog schema history currently includes `sites.0025`–`sites.0036`; the Loop Grid catalog schema update is `cms.0080`.
- Apply migrations with the matching application release and the project's migration database role. Keep the release's API and frontend versions aligned; run `python manage.py migrate --plan` and the deployment migration command in staging first.
- Verify Course Catalog and Document modules, Organization hierarchy, Site catalog settings, primary domains, and University Main aggregation eligibility before public enablement.
- Run the backend catalog/resource/directory/widget regression suites, frontend public catalog tests, accessibility/mobile checks and operational smoke checks. Resolve all critical/high findings before release.

## Pilot sequence

1. Deploy to staging with University Main and two College Sites configured from approved data.
2. Apply the migrations; verify published Program/Course APIs, Main aggregation/deduplication, version history, ECTS/elective totals, menus/widgets and Document access.
3. Import only approved draft pilot data using the staged mapping and collision report. Obtain College review, publish through the application workflow, and verify each Host separately.
4. Capture API responses, test reports, browser/accessibility evidence, import diff and operator signoff. Enable public visibility only after the Product Owner records Go.
5. Monitor error rates, permission denials, public 404/5xx responses, database health and cache behavior through the agreed pilot observation window.

## Rollback

- Stop import and public visibility first if a release gate fails; preserve logs and audit records.
- Prefer a forward fix for application defects. Do not reverse Course Catalog table/data migrations after pilot records have been written unless a rehearsed downgrade explicitly preserves the data.
- For an unrecoverable schema/data issue, restore the database and Document/media storage from the same verified recovery point, then deploy the matching prior application version. Do not restore the database alone because catalog resource associations refer to Document records and file storage.
- Re-run Site isolation, public projection, Document authorization, migration-state and integrity checks before reopening traffic. Record the incident and rollback decision.

## Go/No-Go record

Product Owner: **not recorded**  
Decision: **pending**  
Decision date: **pending**  
Release approver: **pending**
