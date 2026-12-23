# College of Informatics migration

Local Site `UOG-COI` (`coi.uog.local` / primary `coi.uog.edu.et`), imported from https://coi.uog.edu.et/.

## What was imported

- Homepage with hero info cards, college statistics, departments and research links
- 18 content pages (About, Dean’s Message, facilities, administration, BSc/MSc, four departments, research cluster)
- Nested primary menu matching the live site (About, Programs, Departments with Staff Profile external links, Research)
- Footer menu with key college destinations
- Six READY media assets from the live college site
- Course Catalog: 8 published programmes and 117 courses from live curricula (BSc CS/IT full plans, MSc Data Science & Analytics, plus programme records for IS/Info Science and MSc CS/IT/IS where the live site has no course tables)

Staff Profile menu targets remain on https://uog.edu.et/staff-profile/ (as on the source site).

## Reproduce

```powershell
python scripts/capture_coi_site.py
docker compose cp docs/qa/coi-migration/pages.json backend:/tmp/docs/qa/coi-migration/pages.json
docker compose exec -T backend python manage.py import_coi_site --actor devuser --capture /tmp/docs/qa/coi-migration/pages.json --apply

python scripts/capture_coi_programs.py
docker compose cp docs/qa/coi-migration/programs.json backend:/tmp/docs/qa/coi-migration/programs.json
docker compose exec -T backend python manage.py import_coi_courses --actor devuser --capture /tmp/docs/qa/coi-migration/programs.json --apply --replace

docker compose exec -T backend python manage.py refresh_coi_deans_message --actor devuser --apply
```

Omit `--apply` for a dry run. Development / DEBUG only. Other Sites are asserted unchanged.

## Dean’s Message

`refresh_coi_deans_message` builds a published Staff profile for Dean Tewodros Alemu Tiruneh, a people card + full message body on `/deans-message`, and a reusable **About the College** right sidebar (About the College, Dean’s Message, Facility and Services, Faculty Administration) also assigned to the other About pages.
