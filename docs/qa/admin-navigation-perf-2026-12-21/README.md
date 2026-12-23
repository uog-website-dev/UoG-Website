# Admin navigation audit — 21 December 2026

Scope: the admin console (Platform Administration and Site Administration) in
`frontend/apps/admin-web`, plus the backend endpoints those screens call.
This follows the ten earlier passes in `docs/performance/P0-PERF-001…010.md`;
it does not repeat their work (shared workspace bootstrap, the TanStack Query
cache, GET read transport, intent prefetch, bundle splitting).

## 1. Summary

The console's architecture is already in good shape. Shared layouts keep the
sidebar mounted, every navigation is a client-side transition, the workspace
and permission bootstrap is fetched once per Site and shared, and common
reads go through a cached GET endpoint. I found no N+1 queries or duplicate
bootstrap calls on the navigation path. In a production build a section
switch takes about 120–330 ms.

The problems that remained were specific defects, not architecture:

1. **Every breadcrumb link was broken.** Breadcrumbs rendered a plain `<a>`
   that skipped the `/admin` base path. Clicking the Site crumb reloaded the
   whole browser page and landed outside the console (on the public portal
   in dev, a 404 behind the production test gateway). This affected 18 admin
   screens. Fixed and verified in dev and production builds.
2. **Site Users search sent a request per keystroke and re-fetched the role
   list with each one.** Typing "abebe" sent 7 Server Action POSTs in dev, and
   the last left 6.2 s after typing began. In a production build it sent 9–10.
   It now sends **0 POSTs**: one debounced, cancellable GET. The Events, Staff
   Directory and Event registrations searches had the same per-keystroke
   pattern and now share the same debounce.
3. **Site Users search and role filters did nothing for platform
   administrators.** This was a backend bug: the assignments query returned
   early for unrestricted accounts, before applying the Site, role and search
   filters. Fixed, with a regression test.
4. **The Site Users endpoint built the whole directory before paginating.**
   It loaded every membership and base64-encoded every profile picture, then
   returned 20. It now paginates members in SQL and encodes only the page
   shown. The query count is flat from 23 to 60 members (test).
5. **Section clicks gave no feedback until the next screen was ready.** A
   route `loading.tsx` boundary was tried first and **rejected on
   measurement**: it made production navigation slower (§4.2). The sidebar
   now marks the clicked link as pending from the router's own link status.
   It appeared on 32 of 32 production navigations, at a median of 55 ms after
   the click, and costs nothing on fast switches.

## 2. Audit findings

| Area | Problem identified | Severity | Root cause |
|---|---|---|---|
| Navigation | Breadcrumb links left the console and fully reloaded the page | High | `breadcrumb.tsx` used MUI `Link` without `component={NextLink}`, so `href="/sites/102/admin"` bypassed `basePath: "/admin"` |
| Navigation | Section clicks give no feedback until the next screen is ready | Medium (dev) / Low (production) | The router keeps the old section, with the old highlight, on screen for the whole transition; nothing marks the clicked link |
| API / Frontend | Users search: request per keystroke, role list re-fetched with each, Server Actions queued one after another | Medium | `getSiteRoles` sat inside the search/page/filter loader; no debounce; Server Actions serialize and can't be cancelled |
| API / Frontend | Events, Staff Directory and Event registrations searches: request per keystroke, list flips to "Loading" on each letter | Low–Medium | Raw input value used directly as the query key or loader dependency |
| Backend | Site Users `search`/`role` filters ignored for platform administrators | Medium (correctness) | `AssignmentViewSet.get_queryset` returned before applying filters when `authorized_assignment_ids()` returned `None` (unrestricted) |
| Backend | Site Users endpoint loads every membership and base64-encodes every profile picture before paginating | Medium | `site_users` built the full directory in Python, then paginated the list |
| Frontend | Site dashboard re-rendered its freshness label every second | Low | `setInterval(…, 1000)` to flip one boolean at a known timestamp |
| Sidebar | No defects found | — | Permission-filtered, memoised context, active state derived from the pathname, collapse state persisted |
| Authentication | No changes needed | — | Workspace lease revalidates on focus and every 30 s by documented design (P0-PERF-002/003); I left that policy alone |

## 3. Implemented changes

| Change | Files | Why |
|---|---|---|
| Breadcrumb links use `next/link` | `frontend/apps/admin-web/src/breadcrumb.tsx`, `breadcrumb.test.tsx` | Applies `/admin`, keeps the shell mounted, no full reload |
| Pending mark on the clicked sidebar link (`useLinkStatus`; a 2 px bar, hidden for the first 120 ms so instant switches don't flicker; `aria-hidden`, so link names and `aria-current` are unchanged) | `src/sidebar.tsx`, `sidebar.test.tsx`, `admin-shell.test.tsx` (mock) | Immediate click feedback without a Suspense fallback |
| `useDebouncedValue` hook (250 ms, matching the existing workspace switcher; clearing applies at once) | `src/data/use-debounced-value.ts` (new) | One shared debounce for search fields that drive reads |
| Users: reads moved from Server Actions to the GET read endpoint (`site-users`, `site-roles`), roles loaded once per Site, debounced and cancellable search, rows stay visible (dimmed, `aria-busy`) while the next page loads | `src/app/sites/[id]/admin/users/page.tsx`, `src/data/read-client.ts`, `src/data/read-proxy.ts` | Reads run in parallel and superseded ones are aborted; no spinner flash |
| Read endpoint: per-resource Site-scope checks. `site-users` requires every returned assignment to be in the requested Site; `site-roles` must be a list | `src/data/read-proxy.ts`, `read-proxy.test.ts` | Same 502 `invalid_upstream_scope` guard as the existing resources; the allowlist still rejects unknown query parameters |
| Debounced search | `src/sites/site-events-list.tsx`, `site-staff-directory-list.tsx`, `site-event-registrations.tsx` | Same per-keystroke problem |
| Dashboard freshness label: one timeout at expiry instead of a 1 s interval | `src/sites/site-dashboard.tsx` | Removes a needless background timer |
| Platform-administrator directory queries apply Site/role/search filters | `backend/apps/authorization/views.py`, `backend/tests/test_authorization.py` | Correctness; results can only narrow, never widen |
| Site Users directory paginated in SQL (members grouped and ordered in the database; assignments and pictures loaded for the current page only) | `backend/apps/authorization/views.py`, `backend/tests/test_authorization.py` | Response cost no longer grows with Site size |

No dependencies were added. Authentication and permission checks are unchanged
apart from the backend fix, which can only narrow results. The new read
resources use the same server-side token and Site-scope validation as the
existing ones. Django still decides what the user may see.

**Tried and reverted:** a `loading.tsx` boundary under
`app/sites/[id]/admin/` (see §4.2), and lazy-loading user avatars (they are
inline data URIs, so there was nothing to defer).

## 4. Measurements

All runs: Edge headless via Playwright, signed in as the dev user, Site 102,
8 sections (Dashboard, Pages, Header, Footer, Posts, Events, Media, Users),
one warm-up pass, then two measured passes. "Content" is the time from click
until the breadcrumb shows the new section and nothing in `<main>` is busy.
"Highlight" is when the clicked link gets `aria-current`. The two
measurement scripts are in this folder.

### 4.1 Production build

`docker-compose.perf.yml` overlay (`next build` + `next start`, gunicorn
backend, `DEBUG=False`) on `127.0.0.1:8088`. Each variant was built from
the working tree and measured in two separate runs (32 navigations pooled).
Only the frontend changed between variants; the backend was the same.

| Metric | Before | Loading boundary (rejected) | Final |
|---|---|---|---|
| Section switch, median content | 161 ms | 234 ms | 199 ms |
| Section switch, p90 / max content | 273 / 578 ms | 533 / 1050 ms | 332 / 356 ms |
| Per-run median content | 209, 128 ms | 391, 190 ms | 180, 213 ms |
| Median highlight | 161 ms | 197 ms | 196 ms |
| Click feedback (pending mark), median | none | none | **55 ms** (32/32 navigations) |
| Users search "abebe", 5 keys at 80 ms | 9 and 10 POSTs | 0 POSTs | 0 POSTs, 2 requests |
| Site breadcrumb | Full reload to `/sites/102/admin` → 404 | Soft navigation to `/admin/sites/102/admin` | Soft navigation (3/3) |

How to read this:

- **The loading boundary made navigation slower,** most clearly in the tail
  (p90 273 → 533 ms). React 19 holds content back for up to about 300 ms
  after a Suspense fallback is shown, so it doesn't flash. Production switches
  here take about 150–250 ms, so the fallback shows and then the content waits
  out the throttle. The boundary was removed.
- **Final vs before:** the medians differ by 38 ms, but the two baseline runs
  alone differ by 81 ms (209 vs 128). I don't claim any speed change for the
  section switch itself. The final tail is tighter (max 356 vs 578 ms) but
  with this spread that isn't conclusive either.
- **One unexplained outlier:** Posts measured about 330 ms in all four
  post-change runs, against about 165 ms before. I could not reproduce it in
  isolation: Footer → Posts on the final build took 98–106 ms in 4 of 4 tries,
  with the RSC response done at about 70 ms (`posts-probe.cjs`). The Posts
  screen's own code is unchanged. The breadcrumb and sidebar changes render
  on every screen, and no other section shows the same shift. It's listed
  under remaining issues.

### 4.2 Development server (`next dev`)

Dev compiles on demand and disables link prefetching, so these numbers are
for the developer experience, not users. Spread between runs here was 2–3×.

| Metric | Before | After |
|---|---|---|
| Section switch, median content (16 navigations) | 2.8 s | 4.6 s (inconclusive: 502s and server exits during runs) |
| Click feedback (pending mark) | none: the old section shows until the new one arrives, 1.5–5 s | 66–88 ms (3 navigations, smoke run) |
| Users search "abebe" | 7 POSTs, last sent at 6.2 s | 0 POSTs, 1 GET |
| Users search for a non-existent name (platform admin) | All 4 members shown | "No users" row |

LCP, INP, CLS and bundle sizes were not measured.

Raw data in this folder: `nav-prod-before*.json`,
`nav-prod-loading-boundary*.json`, `nav-prod-final*.json`, `nav-before.json`,
`nav-after.json`, `users-search-*.json`, plus two aborted dev baselines kept
as evidence of the server exits. Scripts: `nav-measure.cjs` (set `ORIGIN`
and `SECTIONS`), `posts-probe.cjs`, `users-search-probe.cjs`, `verify.cjs`,
`dash-probe.cjs`. They read the dev credentials from `.env` and never print
them.

## 5. Tests

- `tsc --noEmit` (admin-web): passes.
- Admin-web Vitest, full suite: **802 passed, 23 failed** (plus
  `app/layout.test.tsx`, which fails to load because its `next/font/local`
  mock returns no function). None of the failing files import code changed
  here except `sidebar.test.tsx` and `admin-shell.test.tsx`. In those, the one
  failure each is a pre-existing Site-name lookup ("Informatics", "AAU Builder
  Comparison"), and I had reproduced both with my changes removed. The rest
  are in Site menus, menu items, header panel, visual builder, post workflow,
  post media, site form and public home, several with uncommitted edits on
  this branch.
- Changed areas: breadcrumb, read proxy (16), read client, Users directory,
  Users create, debounce and dashboard, 45 tests, all pass. The new sidebar
  test (pending mark only on the in-flight link, `aria-hidden`) passes.
- Backend: `test_authorization.py`, `test_site_user_creation.py`,
  `test_workspace.py`: **49 passed**, including
  `test_site_user_directory_filters_apply_to_platform_administrators` and
  `test_site_user_directory_paginates_members_in_sql` (20 + 3 split, a
  two-role member listed once, ordering, query count flat from 23 to 60
  members).
- Live checks: breadcrumb soft-navigates from Pages, Header, Footer and Users
  in dev and production builds; Users search sends no POSTs and filters
  correctly; the pending mark renders on the dev server after restart.

## 6. Remaining issues

1. **Posts outlier in sequenced production runs** (§4.1). To investigate, run
   `nav-measure.cjs` with `SECTIONS=Footer,Posts` against both builds, and
   capture a Chrome trace for the Footer → Posts click.
2. **Server Action reads on other screens.** Users now uses the GET read
   endpoint. Header, Footer, Appearance, Sidebars, Events, Staff Directory
   and Job Notices still read through Server Actions. Header, Footer and
   Sidebars have uncommitted edits on this branch, so I left them alone to
   avoid conflicts. Move them once that work lands, by adding a resource to
   `read-proxy.ts` with a `scoped` check and a loader to `read-client.ts`, as
   done for `site-users`.
3. **Avatars are inline base64.** The Users page now encodes only 20 per page,
   but serving them from an image URL would make the response smaller and
   cacheable.
4. **Dev server stability (monitored).** The dev admin process exited twice
   after about 12 minutes of sustained navigation, after bursts of 17–33 POSTs
   to the Site dashboard. These bursts were not seen again: across 138
   production-build navigations, the most POSTs on any one navigation was 2,
   and the dev runs after restart were clean. If it recurs, log the
   `Next-Action` ids with `dash-probe.cjs`.
5. **Router cache for revisits (decision: unchanged).** Raising
   `staleTimes.dynamic` would make return visits instant, but server-rendered
   screens (Site detail, edit forms) would then show stale data after a
   mutation, unless each mutation calls `router.refresh()`. Production
   switches are already about 120–330 ms, which isn't worth that correctness
   risk.
