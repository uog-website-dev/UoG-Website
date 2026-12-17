# University branding verification — 16 December 2026

Source: `docs/UoG Brand/Revised UoG Brand Guideline.pdf`. Review baseline: commit `5953222`, plus the navigation build correction recorded with this evidence.

## Guide mapping

| Requirement | Shared implementation |
| --- | --- |
| Approved logo, minimum 80px digital width and half-height clear space (PDF page 3) | Original transparent artwork extracted intact from the supplied PDF; shared Site branding fallback and institutional shell. Site-owned configured logos retain precedence. |
| No distortion, outlines or glow (page 6) | Contained aspect ratio, transparent background, no added border or shadow. |
| Five digital colours (page 7) | Bright Blue `#0A74FB`, Sky Blue `#3A96EA`, Golden Yellow `#FBD632`, Saffron `#FAC632`, Dark Forest Green `#173B1B` in the shared theme. |
| Latin typography (page 9) | Self-hosted Roboto Condensed normal and italic variable WOFF2, shared by admin and public applications. Licence accompanies fonts. |
| Amharic typography (page 9) | Ethiopia Jiret preferred in the language-specific stack; approved web font asset remains outstanding. |

Header/footer chrome uses forest green with white text for readable contrast. White small text on the guide bright blue is approximately 4.28:1, so it is not used as the default small-text pairing. Existing custom Site colours and authored content are not rewritten. No database migration is required.

## Repeatable checks

Run from the repository root:

```powershell
node scripts/qa-uog-brand.cjs
docker compose exec -T frontend-admin node scripts/isolated-production-build.mjs
docker compose exec -T -w /tmp/uog-frontend-build frontend-admin pnpm --filter @uog/public-web build
```

The browser script requires Edge, the existing Playwright dependency under `scripts/perf/node_modules`, and axe at `.git/task-data/release-tools/node_modules/axe-core/axe.min.js`. It visits Main (`localhost`) and Informatics (`coi.uog.local`) home, staff, events, news and documents routes. It records 390px and 1440px screenshots, logo loading, computed font, overflow, network counts, transfer bytes, navigation errors and a WCAG-tagged axe scan at desktop width. It does not mutate content.

## Results and limits

- All 10 routes returned HTTP 200; all 20 viewport snapshots had no horizontal overflow, all branding images loaded, and no page JavaScript errors were recorded.
- Shared branding/runtime/banner tests: 51 passed. Site appearance tests: 5 passed. Navigation regression: 33 passed. Staff directory import smoke test: 1 passed. Earlier backend Site configuration run: 20 passed; JUnit output is in `backend-results.xml`.
- Raw browser evidence and screenshots are alongside this report in `browser-results.json` and the hostname/route/width PNGs.
- Follow-up on 17 December: corrected Events calendar semantics to a labelled group of native date buttons. The refreshed browser evidence now reports no automated violations on all ten routes. Keyboard and mobile/desktop calendar evidence is in `../uog-brand-2026-12-17/`; this is not full WCAG certification.
- Some routes have incomplete automated contrast checks that still require manual inspection. Keyboard traversal and full WCAG conformance are not established by this script.
- Browser timings and transfer sizes are from development servers, including compilation and development assets. They are diagnostic only, not a production latency baseline or proof of the performance budgets.
- The production build initially found a duplicate `minWidth` property in `site-navigation.tsx`. Removed the duplicate while retaining the intended conditional panel minimum width.
- Navigation tests referenced an unavailable `toHaveStyle` matcher; equivalent computed-style assertions now pass without adding a dependency. The public staff directory also required its missing `SiteStaffDirectorySettings` type import.
- Admin production build passed, including type validation and route generation (198.6 seconds in the development container's isolated build directory).
- Public production build passed, including type validation and route generation. These build checks do not deploy production containers or establish runtime latency budgets.

## Deployment and remaining evidence

Rebuild admin-web and public-web to deploy the shared theme, fonts and artwork. Restart the backend when deploying the updated default banner settings. Existing saved appearance configuration remains authoritative. No schema change or content migration is introduced by this branding update.

Outstanding: approved Ethiopia Jiret web font, manual accessibility follow-up, production performance measurement, and external QA approval. These are not marked complete by the branding verification.
