# Job Notice Board menus and page widgets

## Menu destinations

Site Administrators can add Job Notice Board destinations in header, footer or sidebar menus without rebuilding the CMS.

| `item_type` | Meaning | Resolution |
| --- | --- | --- |
| `jobs` | Job Board listing | Current Site `public_list_path` (default `/jobs`) when `JOB_NOTICE_BOARD` is enabled |
| `jobcat` | Category-filtered board | `{public_list_path}?category={slug}` for an active same-Site Job category |

Disabling `JOB_NOTICE_BOARD` makes published destinations unavailable without leaking foreign Sites.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/sites/{site}/menus/targets/` | Includes `jobsAvailable` and `jobCategories`. |
| POST | `/api/v1/sites/{site}/menus/{menu}/items/` | `item_type=jobs` (empty target) or `item_type=jobcat` with `category`. |

Migrations:

- `cms.0076_jobs_menu_destination` — extends menu item type check (`jobs`, `jobcat`).
- `cms.0079_jobs_menu_category_trigger` — allows `jobcat` items to reference Job categories in the menu write trigger.
- Changing `public_list_path` invalidates Site menu delivery caches.

## Approved Loop Grid source (no new widget types)

Dedicated Job List / Featured Jobs palette widgets are intentionally not added. Authors reuse Loop Grid / Blog / Recent Posts / Loop Carousel with:

| `source` | Meaning | Layout tip |
| --- | --- | --- |
| `jobs` | Published open/upcoming vacancies in Host Site scope | `presentation=grid` or `list`; set `featured=true` for Featured Jobs |

Optional validated configuration (server-side):

- `category` — Job category slug/UUID inside Host Site
- `status` — `OPEN`, `UPCOMING`, or omit for both
- `featured` — `true` to require `is_featured`
- `sort` — `CLOSING_SOONEST`, `PUBLISHED_DESC`, `TITLE_ASC`, `DEPARTMENT_ASC`
- `limit` — 1–20

Public data: `GET /api/v1/site-context/widgets/?source=jobs&…`

Behaviour:

- Module off → `404` (widgets safely suppressed).
- University Main aggregates only eligible child Sites (`public_aggregation_eligible=true`).
- Draft, archived, closed/cancelled, future-scheduled, and foreign-Site vacancies never appear.
- Apply CTAs are omitted unless applications are currently accepted.
- Vacancy status/deadline/settings updates bump `uog:site:{id}:job_notice_board:widgets` so cached widget payloads miss (AC07).

Migrations:

- `cms.0077_vacancy_featured_flag` — `Vacancy.is_featured`
- `cms.0078_jobs_loop_grid_source` — layout guard schema allows `source=jobs`

See also [site-job-notice-board.md](./site-job-notice-board.md).
