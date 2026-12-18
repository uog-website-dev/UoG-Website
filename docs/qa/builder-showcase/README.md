# Visual Builder demonstration

Open **Builder demo** in either public primary menu. These are two independent published Pages. The homepages and their assignments are unchanged.

| Site | Public view | Site Administration |
| --- | --- | --- |
| University Main | [Showcase](http://localhost/builder-showcase) | [Edit](http://localhost/admin/sites/17/admin/pages/12074100-7842-44db-9833-40173178beb8/builder) |
| AAU comparison | [Showcase](http://aau-review.localhost/builder-showcase) | [Edit](http://localhost/admin/sites/102/admin/pages/1ee8adb5-7d30-48ea-a18c-857b33dd6524/builder) |

## Walkthrough

1. Start at the hero. Brand, one headline, supporting line, CTAs and up to two information chips.
2. Use the contents list, then **At a glance** for Statistics with count-up figures.
3. **Academics and opportunity** shows Feature Showcase twice only: icon grid, then image cards.
4. **Campus media** is the single media chapter: image slider, a compact grid beside video/Lottie, a two-slide hero layout slider, and masonry beside carousel for registry coverage.
5. **People and perspectives** leads with a searchable profile grid; circular carousel and featured layout sit side by side. Tabs, accordion, testimonial and author box follow.
6. **News and resources** centres on the filtered loop grid; related post widgets appear once each under Featured story / Latest updates, with documents below.
7. **Visit and contact** covers map, form, CTA and supporting utility widgets. **Site identity** closes with logo, title, menu and social links.

## Scope and reproduction

The development command checks the complete widget registry before saving. It places all 46 types once in a standard campus page order. It is not a combinatorial matrix of every inspector option.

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
