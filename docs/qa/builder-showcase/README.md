# Visual Builder demonstration

Open **Builder demo** in either public primary menu. These are two independent published Pages. The homepages and their assignments are unchanged.

| Site | Public view | Site Administration | Edge screenshots |
| --- | --- | --- | --- |
| University Main | [Showcase](http://localhost/builder-showcase) | [Edit](http://localhost/admin/sites/17/admin/pages/12074100-7842-44db-9833-40173178beb8/builder) | [Desktop](localhost1440.png) · [Mobile](localhost390.png) |
| AAU comparison | [Showcase](http://aau-review.localhost/builder-showcase) | [Edit](http://localhost/admin/sites/102/admin/pages/1ee8adb5-7d30-48ea-a18c-857b33dd6524/builder) | [Desktop](aau-review.localhost1440.png) · [Mobile](aau-review.localhost390.png) |

## Walkthrough

1. Compare the header, Site title, branding and published news between hosts. Follow the hero links and the generated contents list.
2. Scroll to Numbers in motion. The figures and team profiles are illustrative. In the builder, search for **Feature / Content Showcase** and select **Statistics / Numbers** under Presentation. Inspect the four metrics, decimal value, suffixes, icons, responsive columns, pattern, image overlay and count-up timing. Reduced motion shows final values immediately.
3. Under Feature and content cards, compare three Feature Showcase presets on the same widget type:
   - **What we offer** — Icon features, centered title, gold underline, circular icon badges, outline Read More.
   - **Campus highlights** — Image cards with hover zoom and Explore CTAs.
   - **Stories in motion** — Horizontal cards in carousel display with arrows and dots.
4. Open the top hero and the **Hero pages in a slider** section. Each hero uses layout, animation, pattern, tone and up to two information cards (icon-only and icon+title chips). Close a card to see the chip; reopen it from the chip.
5. Under People and perspectives, compare vertical grid profiles with photos and Load more, circular carousel portraits, and a featured horizontal profile.
6. Compare the image grid, masonry and mixed carousel. Try the tab and accordion controls. Map and video connections require visitor interaction.
7. Filter published articles, compare the standalone article bindings with the news feed, and check Documents and files. Availability depends on the active Site and enabled modules. Avoid sending sample messages through a real contact service.
8. In the editor, use Structure to select a nested widget, switch viewport sizes and inspect properties. Use a separate draft for experiments. Site Administrator saves may update public content immediately.

## Scope and reproduction

The development command checks the complete widget registry before saving. It exercises 46 distinct types, including legacy identity bindings that are deliberately hidden in the normal insert palette. This is a representative layout. Mutually exclusive settings and every provider integration require separate tests.

On fresh development data with the existing Main and AAU image imports, published primary menus, migration 0091 and a Site Administrator for both Sites, run the following from the repository root.

```powershell
docker compose exec -T backend python manage.py seed_builder_showcase --actor devuser MAIN AAU-COMPARISON
```

The default run rolls back. Append `--apply` to publish both Pages and append their menu links in one transaction. Existing showcase slugs or staged menu edits stop the run.

To replace the layout on pages that already exist (keeps the menu links):

```powershell
docker compose exec -T backend python manage.py seed_builder_showcase --actor devuser --refresh --apply MAIN AAU-COMPARISON
```

To remove the demo, remove and publish the two menu links before unpublishing the Pages.

The local Edge run scrolled each public Page at 1440 × 920 and 390 × 920 with reduced motion. All four checks found the header link, 29 rows, no broken image and no document-width overflow. The screenshots show the first viewport. The test did not send contact messages or verify external provider availability.
