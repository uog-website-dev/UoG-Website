# Staff Directory menus and page widgets

## Menu destination

Site Administrators can add a **Staff Directory** item (`item_type=staff`) in header, footer or sidebar menus. Resolution uses the current Site's Staff Directory `public_list_path` (default `/staff`) when `STAFF_DIRECTORY` is enabled. Disabling the module makes published destinations unavailable without leaking foreign Sites.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/sites/{site}/menus/targets/` | Includes `staffAvailable`. |
| POST | `/api/v1/sites/{site}/menus/{menu}/items/` | `item_type=staff` with empty target. |

Migration `cms.0066_staff_menu_destination` extends the menu item type check. Rollback rejects residual `staff` items.

## Approved Loop Grid sources (no new widget types)

Dedicated Staff Grid / Staff List / Leadership widgets are **proposed** for the normal widget approval process and are **not** added as new palette types. Until approved as separate registry entries, authors reuse the existing Loop Grid / Blog / Recent Posts widgets with:

| `source` | Meaning | Layout tip |
| --- | --- | --- |
| `staff` | Published eligible Staff Directory profiles | `presentation=grid` or `list` |
| `leadership` | Current public leadership assignments | `presentation=grid` or `list` |

Optional validated configuration (server-side):

- `organization` — Organization id inside Host Site scope (out-of-scope → empty results)
- `category` — Staff profile category
- `role` — Leadership role (`DEAN`, `DIRECTOR`, …)
- `sort` — Staff directory sort
- `profile_ids` — comma-separated UUIDs (max 20), ordered selection
- `limit` — 1–20 for these sources

Public data: `GET /api/v1/site-context/widgets/?source=staff|leadership&…`  
Module off → 404. Responses use `Cache-Control: public, max-age=0, must-revalidate` and `Vary: Host`. Staff/leadership widget sources reuse the same public eligibility rules as the directory APIs, so draft, private, hidden, expired, out-of-scope, and foreign-Site records are omitted. Changing Staff Directory `public_list_path` invalidates Site menu delivery caches.

Migration `cms.0067_staff_loop_grid_source` updates the layout guard schema. See [staff-widget-proposal.md](../architecture/staff-widget-proposal.md).
