# Portal accessibility and responsive checks

## Reproduce the public checks

Use the local Main Site or an isolated Site with Payments, Gebeya, Events and Who's Who enabled. Provide the Playwright Core dependency in scripts/perf, a Chrome installation and axe-core. Run from the repository root.

```powershell
$env:PORTAL_ORIGIN = "http://localhost"
$env:AXE_PATH = ".git/task-data/release-tools/node_modules/axe-core/axe.min.js"
node scripts/qa-service-portals.cjs
```

The runner uses an anonymous Chrome context with reduced motion. It checks the four landing pages, payment services, payments, receipt verification, product listing, cart, checkout, orders, biography directory, application and tracking. It uses 320 and 1280 CSS pixels on all routes plus 390 and 768 on the four landing pages. It checks a single accessible main heading, horizontal page overflow, menu keyboard selection and focus return, and wrapping of the payment and shop Search labels. It runs axe rules tagged WCAG 2 A/AA, 2.1 AA, 2.2 AA and best practices. The process exits with a failure for navigation errors or violations. Review any manual entries separately.

## Additional verification

- Use a screen reader to check the skip link, carousel pause and slide changes, menus, error summaries, progress announcements and calendar navigation. Check that the anti-spam input never receives focus.
- Check hero text over the brightest approved images and at every slide transition, including custom Site colors. Verify keyboard focus against both light and dark surfaces.
- With non-production test data, exercise a populated cart, a long product name, variant changes, order lookup, payment retry and a test receipt. Confirm that the current total is announced and input errors receive focus.
- Verify application uploads, review, event registration and badge lookup with representative data and an authorized test account. Confirm announcements and keyboard order on validation and success.
- Check authenticated staff screens for keyboard scrolling within wide tables, order links, wrapped status chips and actions with long names and email addresses.
- Repeat with browser zoom, larger text, touch and screen readers on physical iOS and Android devices. Automated scans alone cannot establish WCAG conformance.

## Local verification on 30 December 2026

[Chrome results by route and width](portal-accessibility-results.csv) cover 36 combinations on the local Main Site with axe-core 4.14.0. All passed the scripted checks with zero page overflow. Contrast over layered backgrounds and controls still requires human review. The run used anonymous, reduced-motion sessions with the current data, including empty states. It did not submit payments, orders, applications or event registrations. Public component tests passed across 10 files and 53 cases. Authenticated administration and assistive technology walkthroughs remain outside this automated report.
