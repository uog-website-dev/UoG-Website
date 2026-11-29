# Cache, Publication, and Backup/Recovery Smoke Checklist

| Check | Expected | Status |
| --- | --- | --- |
| Publish canonical profile | Public College and eligible University Main directories return profile immediately; `Cache-Control: private, no-store`, `Vary: Host` | Covered by `test_staff_release_pilot.py` and `test_staff_profile_media.py` |
| Update contact visibility to hidden | Hidden fields (`institutional_email`, etc.) omitted entirely from public list/detail JSON | Covered by `test_staff_release_pilot.py` and `test_staff_profile_media.py` |
| Unpublish / archive profile | Public detail returns `404`; directory and leadership lists drop profile immediately | Covered by `test_staff_profile_media.py` and `test_staff_authorization_security.py` |
| Disable `STAFF_DIRECTORY` module | Public directory/detail/leadership fail closed (`404`); menu link hidden; admin writes blocked; DB rows retained | Covered by `test_staff_authorization_security.py` and `test_staff_navigation_widgets.py` |
| Update `public_list_path` setting | Site menu cache invalidated automatically | Covered by `save_staff_directory_settings` and `test_staff_navigation_widgets.py` |
| Multi-affiliation canonical deduplication | University Main returns canonical profile once across College + Department + Research Center | Covered by `test_staff_release_pilot.py` and `test_public_staff_directory.py` |
| Staging DB backup/restore smoke (infra) | Restore recent PostgreSQL snapshot to staging clone; verify `GET /api/v1/site-context/staff/`, `GET /api/v1/site-context/leadership/`, and one draft save/publish on restored dataset | **Pending Infrastructure** (`RX-STAFF-014-01`) - attach timestamped result before production cutover |
