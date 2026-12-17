# Site appearance architecture recommendation

Keep the two public presets: Institutional and High Contrast. The admin theme is application chrome, not a third public Site preset. Add more presets only for approved design families; do not copy theme components per college.

Recommended next implementation: extend the existing Site Administration → Appearance configuration with semantic colour settings. Retain the current Site permissions, ETag concurrency, audit trail, public configuration service and refresh policy. Do not introduce another settings model or per-Page logo copies.

| Setting | Paired settings / derived states |
| --- | --- |
| Header background | Header text, links, hover and selected navigation |
| Footer background | Footer text, headings and links |
| Primary button background | Button text, hover, focus and disabled states |
| Secondary/accent colour | Accessible secondary buttons and navigation accents |
| Body link | Hover, visited, underline and keyboard focus |
| Page surface | Body text, muted text and borders |

Use colour picker plus editable six-digit HEX input, approved UoG swatches, live header/footer/button/link preview and Reset to preset. Permit arbitrary valid solid colours within platform policy rather than CSS strings, gradients, URLs or JavaScript. Persist only the selected overrides; derive defaults and interaction states centrally. Semantic tokens should be used by all shared components, including Builder Site bindings. An overridden token must not bypass the high-contrast preset.

Validate actual foreground/background pairs in the backend as well as the form. Require at least 4.5:1 for normal text and 3:1 for large text; use 3:1 for essential control boundaries and focus indicators. Never rely on colour alone for links or active state. Check hover/focus and mobile menus, not just the swatch. Material documents this separation as colour roles: https://m3.material.io/styles/color/the-color-system/. WCAG guidance: https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum and https://www.w3.org/WAI/WCAG21/Understanding/non-text-contrast.

Changes should remain Site-local. Test saved/reloaded overrides, reset, invalid HEX, insufficient contrast, foreign-Site writes, disabled/inactive permissions, stale saves and cache invalidation. Keep typography and logo constraints under institutional policy. Provide a versioned backwards-compatible configuration upgrade before adding fields to the current strict schema; update OpenAPI and the typed client together.

This document is a recommendation, not a claim that custom header/footer colour settings are already implemented. Existing Appearance currently offers logo/title, the two presets and Page/Post banner colours.
