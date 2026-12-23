# Visual Builder demonstration

Open **Builder demo** in either public primary menu. These are two independent published Pages. The homepages and their assignments are unchanged.

| Site | Public view | Site Administration |
| --- | --- | --- |
| University Main | [Showcase](http://localhost/builder-showcase) | [Edit](http://localhost/admin/sites/17/admin/pages/12074100-7842-44db-9833-40173178beb8/builder) |
| AAU comparison | [Showcase](http://aau-review.localhost/builder-showcase) | [Edit](http://localhost/admin/sites/102/admin/pages/1ee8adb5-7d30-48ea-a18c-857b33dd6524/builder) |

## Walkthrough

1. Start at the hero. Brand, one headline, supporting line, CTAs and up to two information chips.
   The quick links below the hero use **Feature / Content Showcase** with the strip design. Under **Width and overlap**, set **Width (% of container)** to 94 and **Overlap above (px)** to 60. Width accepts 10 through 100 and overlap accepts 0 through 200. Below 768 px of layout width, the strip takes the full container width and follows the hero in normal flow. Leave space above the strip for the previous widget's controls.

   Set **Card media** separately for each item. Auto prefers the selected image and falls back to the icon. Choose Both to keep the icon visible alongside an image. Removing the image leaves the saved icon available.
2. Use the contents list, then **At a glance** for Statistics with count-up figures.
3. **Academics and opportunity** shows two more Feature Showcase designs, icon grid, then image cards.
4. **Campus media** is the single media chapter: image slider, a compact grid beside video/Lottie, a two-slide hero layout slider, and masonry beside carousel for registry coverage.
5. **People and perspectives** leads with a searchable profile grid; circular carousel and featured layout sit side by side. Tabs, accordion, testimonial and author box follow.
6. **News and resources** centres on the filtered loop grid; related post widgets appear once each under Featured story / Latest updates, with documents below.
7. **Visit and contact** covers map, form, CTA and supporting utility widgets. **Site identity** closes with logo, title, menu and social links.

## Browser verification

[Edge results](browser-results.txt) cover both Sites at 1440 and 390 pixels with reduced motion. Each run found the Builder demo link, 28 rows, one H1, no missing fragment targets, and no horizontal overflow. The image check lists any images with zero natural width at capture time. Two Main Site news thumbnails were intermittently unresolved during the desktop capture.

| Site | Desktop | Mobile |
| --- | --- | --- |
| Main | [1440 px](localhost1440.png) | [390 px](localhost390.png) |
| AAU | [1440 px](aau-review.localhost1440.png) | [390 px](aau-review.localhost390.png) |

The screenshots show the opening viewport. External services and contact delivery were not exercised. Docker stopped during the final editor and database regression runs after the host ran out of disk space. Repeat those checks before release.

## Scope and reproduction

The development command checks the complete widget registry before saving. It includes all 46 types across 28 rows. Repeated widgets demonstrate alternative presentations. The numbers, profiles and tour are illustrative. The video is a University of Gondar example on both Sites.

On fresh development data with the existing Main and AAU image imports, published primary menus, and a Site Administrator for both Sites, run from the repository root:

```powershell
docker compose exec -T backend python manage.py seed_builder_showcase --actor devuser MAIN AAU-COMPARISON
```

The default run rolls back. Append `--apply` to publish both Pages and append their menu links. Existing showcase slugs or staged menu edits stop the run.

To replace the layout on pages that already exist (keeps the menu links):

```powershell
docker compose exec -T backend python manage.py seed_builder_showcase --actor devuser --refresh --apply MAIN AAU-COMPARISON
```

To remove the demo, remove and publish the two menu links before unpublishing the Pages.
