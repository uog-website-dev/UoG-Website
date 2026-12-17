# AAU comparison theme review — 17 December 2026

Reviewed `http://aau-review.localhost/` using Edge/Playwright at 1440px and 390px. This is the local comparison Site, not the real AAU deployment. No Page, Post, menu or Site configuration records were modified by this review.

## Reproduced defects and changes

- Back-to-top hover produced green foreground on the identical green background. Shared MUI button selectors were more specific than the component's `sx` colours. Removed the competing class selectors from public/admin/high-contrast defaults so explicitly authored component colours win.
- Standard public buttons used bright blue while header/footer used forest green. Institutional public defaults now consistently use forest/white with gold accents. Explicit Builder `blue` and `blue_gradient` tokens retain their blue meaning; custom HEX colours are preserved.
- Hero brand gradients used unresolved MUI CSS variables with hardcoded fallback colours. Gradients now resolve the active theme directly on both rendering surfaces.
- Builder canvas and saved-revision preview inherited admin presentation. Their public content now uses a shared Site-aware theme boundary, with Site identity checks, stale-result protection and refresh when the tab regains focus. Editor controls remain in the admin theme. The canvas supports immediate authored colour changes; public output still requires the normal save/publish workflow.
- Direct button widget text-colour choices now reach the actual link/button instead of stopping at its wrapper. Inverse hero actions preserve readable foregrounds on hover.

## Browser evidence

Reproduce with `node scripts/qa-comparison-theme.cjs`. Prerequisites match the existing QA harness: Edge, Playwright under `scripts/perf/node_modules`, local services and axe under `.git/task-data/release-tools/node_modules`.

`browser-results.json` and both viewport screenshots are alongside this report. Each viewport checked six primary links in normal/hover states, back-to-top hover and keyboard activation, overflow, page errors and a WCAG-tagged axe scan.

| Check | Result |
| --- | --- |
| Primary action normal state | White/forest, 12.52:1 |
| Primary action hover | White/dark forest, 16.39:1 |
| Back-to-top hover | Forest/gold, 8.80:1 |
| Back-to-top Enter activation | Returns to scroll position zero at both widths |
| Horizontal overflow | None at both widths |
| Page JavaScript errors | None |
| Automated WCAG violations | None on either tested viewport |

Some axe colour-contrast checks remain incomplete for complex/overlaid elements; this is not a full accessibility sign-off. Browser timing in development is not a production performance measurement.

## Code validation

- Shared theme, authored-colour, visual-presentation, header and footer tests: 37 passed.
- Builder suite: 30 passed on the recorded full run; one mobile-spacing regression exceeded its 20-second test timeout during concurrent builds. Its isolated rerun passed without changing the timeout or implementation. The reports are `builder-tests.json` and `builder-spacing-retry.json`.
- Private preview routes: 5 passed (`preview-tests.json`).
- Shared UI and admin TypeScript checks passed.
- Production admin and public builds passed with type validation and route generation in the isolated build directory. Builds validate source but do not deploy production containers.
- `git diff --check` passed.

The Builder test's fixed `All (40)` expectation was stale against the current approved registry. The keyboard/search test now locates the counted All button without assuming an obsolete catalogue size; its filtered Slider count assertions remain intact.

## Scope and remaining editorial work

All fixes use shared components and apply to Main and child Sites. No new theme identifier, configuration schema or database migration is introduced. Rebuild admin-web/public-web for production deployment. Existing saved colours remain authoritative. Existing uncommitted hero animation/schema work and unrelated route removal were preserved.

The homepage still contains template/example editorial copy (for example partnership and academic programme placeholder text). Its content and publication state were intentionally not rewritten by the theme fix. The approved Ethiopia Jiret web font and production performance sign-off remain separate outstanding items from the earlier branding review.
