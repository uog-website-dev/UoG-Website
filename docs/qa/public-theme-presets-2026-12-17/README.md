# Public website themes · 17 December 2026

Choose **Site Administration → Appearance → Public website theme**, check the preview and save. Reopen Appearance to verify the selection. Each Site retains its own setting. The public renderer, Builder canvas and private preview share the theme resolver. Explicit widget colours remain editable and can override theme defaults. The administration theme stays independent.

| Preset | Primary | Gold | Background | Desktop | Mobile |
| --- | --- | --- | --- | --- | --- |
| Forest Green (default, existing `institutional` ID) | #164B35 | #D4A843 | #F7F8F4 | [1440](institutional-1440.png) | [390](institutional-390.png) |
| Blue | #1456A0 | #D5A63C | #EAF2FB | [1440](blue-1440.png) | [390](blue-390.png) |
| Navy Blue | #102A43 | #D4AF37 | #F3F6FA | [1440](navy-blue-1440.png) | [390](navy-blue-390.png) |

High Contrast remains available as an accessibility option.

## Verification

Both Next.js production builds passed sequentially in the isolated frontend workspace using Next.js 15.5.29.

- [Six browser checks](browser-results.json) passed on the AAU comparison homepage. Run `node scripts/qa-public-theme-presets.cjs` from the repository root with the local stack and Edge available. The harness overrides the public context response without changing stored Site settings. Button and hover contrast met 4.5 to 1, keyboard return to top worked and no horizontal overflow was observed. Automated scans reported no violations. Incomplete checks still require manual review.
- [Six database tests](public-theme-presets.xml) cover persistence, Site isolation, invalid values and rollback. [Twenty configuration tests](public-themes-backend.xml) passed.
- [Builder and Appearance](preset-admin-tests.json) passed 36 tests. The [expanded Appearance suite](preset-appearance-tests.json) passed eight, including the original five. The four shared UI suites for theme, authoring, public context and banners passed 47 tests.
- Migration `sites.0037_public_theme_presets` was applied locally. Before reversing it, move Sites and template defaults using Blue or Navy Blue to Forest Green or High Contrast. The rollback guard refuses incompatible configurations.
- Both OpenAPI snapshots include the expanded theme enum. Strict whole-project schema generation remains blocked by course catalogue and jobs schema errors.

## Custom palette

Select **Custom** in Appearance. Choose a starting preset, then click any swatch to open the color picker. Save to apply it to this Site. Switching back to a standard preset and saving clears the custom palette.

The five fields in `presentation.colors` are `primary` (buttons and links), `dark` (header, footer and hover), `accent`, `background` and `text`. Each requires a six-digit hex color. Keep primary, dark and body text at 4.5 to 1 against white and the page background. Accent buttons use navy text. The preview falls back to Forest Green while invalid, and saving is blocked. Explicit Builder colors still take precedence.

Migration `sites.0038_custom_theme` is required. Switch custom Sites and template defaults to a preset before rollback. The six browser fixtures above cover the original presets. Custom was tested separately with backend configuration and frontend component tests.
