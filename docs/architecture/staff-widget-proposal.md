# Proposal: Staff Grid, Staff List and Leadership widgets

**Status:** Proposed — not auto-approved into the 43/44-widget palette.  
**Story:** P0-STAFF-011  
**Interim delivery:** Reuse approved `loop_grid` / `blog` / `recent_posts` with `source=staff|leadership` (see [staff-menu-widgets.md](../api/staff-menu-widgets.md)).

## Proposed registry entries

| Type | Label | Profile | Default presentation |
| --- | --- | --- | --- |
| `staff_grid` | Staff Grid | staff_source | grid |
| `staff_list` | Staff List | staff_source | list |
| `leadership` | Leadership | leadership_source | grid |

### Proposed props (`staff_source` / `leadership_source`)

- `limit` (1–20, required)
- `organization` (optional positive integer, Site-scoped)
- `category` (optional Staff category; staff only)
- `role` (optional leadership role; leadership only)
- `sort` (optional Staff directory sort)
- `profile_ids` (optional ≤20 UUIDs)
- `columns` / `image_hover` (presentation helpers)

## Approval checklist

1. Product/design sign-off on labels and inspector copy
2. Add types to `scripts/generate_layout_contract.py` CATALOG + regenerate schema
3. Palette entry in admin visual builder categories
4. Public renderer aliases (or keep Loop Grid mapping)
5. Contract/OpenAPI/tests and migration schema snapshot
6. Explicit approval note in QA evidence — do not treat interim Loop Grid sources as final dedicated widgets

Until that process completes, Site Admins should configure Loop Grid with `source=staff` or `source=leadership`.
