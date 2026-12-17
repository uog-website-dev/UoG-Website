# Branding follow-up — 17 December 2026

Fixed the Events calendar's invalid grid roles. It now exposes a labelled group of native buttons, selected dates use `aria-pressed`, and decorative weekday labels/padding do not create orphan ARIA cells. The existing visual calendar and date filtering remain intact. Native Tab/Enter/Space behavior is retained; no unsupported ARIA grid keyboard contract is advertised.

Also corrected the outdated Institutional preset label in Site Appearance. No new theme presets or custom colour settings were added. See [the configuration recommendation](appearance-recommendation.md) for the proposed shared Site-local colour roles, validation and migration approach.

## Verification

- Calendar component regression: passed (selected state, focus, date filtering and absence of incomplete grid roles).
- Existing Site Appearance component suite: 5 passed.
- Public production build: passed including type checks and route generation.
- `node scripts/qa-events-accessibility.cjs`: 4 Site/viewport checks passed (Main and Informatics, 390px and 1440px). Real browser Enter selection updated the date filter and selected state. No axe WCAG-tagged violations or horizontal overflow. JSON and screenshots are alongside this report.
- `node scripts/qa-uog-brand.cjs`: refreshed all ten public home/staff/events/news/documents routes across both Sites, with twenty viewport snapshots. All HTTP 200, no page errors, no horizontal overflow, all branding images loaded and no desktop automated WCAG violations. Those results remain in `../uog-brand-2026-12-16/browser-results.json` and associated PNGs.
- `git diff --check`: passed.

## Remaining limits

Automated contrast checks still mark some focused controls and overlaid elements as incomplete, requiring visual/assistive-technology review; this is not a conformance sign-off. Development navigation timings are not production performance evidence. An approved production-like workload/environment remains necessary for release latency/concurrency sign-off.

The brand folder contains only the PDF, not an approved web-licensed Ethiopia Jiret font. Its fallback stack remains in place. Do not claim full Amharic typography compliance or extract an embedded font without its licence. No database migration is required for these fixes.
