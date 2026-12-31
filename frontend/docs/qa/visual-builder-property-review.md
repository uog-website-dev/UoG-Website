# Visual Builder property review

Use this checklist when a property changes. The inspector reads the layout v1 contract through `schemaFor`. The canvas and public page share `VisualWidget`. Hidden settings should survive a reversible mode change. A new data source needs a fresh category and sort choice because those values depend on the source.

## Content

| Widget | What to verify in the editor and published page |
| --- | --- |
| Headline | Change text and heading level. Check the page heading hierarchy. |
| Editor | Format a paragraph, save and reopen it. Verify safe links and formatted content. |
| Shape | Use height for spacers, size for circles and squares, and thickness for lines. Rules span the container. |
| Profile / People | Toggle images, contact, social links, biographies and actions. Check disabled people, search, initial count, detail view, spacing and carousel breakpoints. |
| Blog | Switch source and check filters, limit, presentation and image hover against the selected source. |
| Recent Posts | Verify the fixed list and switch to a horizontal slider to configure columns. |
| Post Carousel | Check carousel navigation, horizontal mode and source filters. |
| Testimonials | Check quotation text and optional attribution independently. |
| Author Box | Add and remove the label and destination together. Verify the link disappears when incomplete. |
| Feature / Content Showcase | Switch between cards and statistics. Check mixed media, focus layouts, disabled items, CTA targets, zero spacing, search, filters, number formatting and optional motion. |

## Media and sliders

| Widget | Check |
| --- | --- |
| Hero Image | Compare preset and custom masks, responsive crop, text, actions and optional overlay cards. |
| Image Slider | Verify slide order, captions, image replacement and alt text. |
| Image Grid | Verify caption and alt text stay paired with each asset after reordering. |
| Layout Slider | Check single-slide controls, shared height, autoplay, navigation and nested editing. |
| Simple Masonry | Check nested content and order without playback controls. |
| Anything Carousel | Check single-item state. Height applies to nested heroes. |
| Animation | Check approved animation choice, loop and reduced motion. |
| Video Player | Check provider selection, pasted IDs, consent and external fallback. |
| Video Showcase | Remove a library poster to use an external poster. Verify playback, caption preference, overlay and title settings. |
| Image | Verify Site media, alternative text and caption. |

## Interactive

| Widget | Check |
| --- | --- |
| Button | Check label, safe destination and variant. |
| Button Grid | Reorder links and check keyboard order. |
| Contact Form | Check form code, submit label, validation and retry. |
| Tabs | Delete the active tab and check keyboard navigation and associated content. |
| Collapsible | Check explicit open panels, first-panel fallback, icons and single or multiple expansion. |
| FAQ | Check expansion, search, category selection and columns on narrow screens. |
| Call to Action | Verify title and text, then pair a label with a link. |

## Information and navigation

| Widget | Check |
| --- | --- |
| Taxonomy | Check vocabulary and result limit with a configured Site. |
| Icon | Check approved symbol and visible label. |
| Price Table | Check title, price, ordered features and action. |
| Map | Check coordinates and zoom in both the external link and consent-based embed. |
| Social Media Buttons | Verify labels, safe destinations, network icons and new-tab behavior. |
| Page Title | Confirm the current page supplies the title. |
| Breadcrumbs | Check Site-relative navigation and current page label. |

## Dynamic content and utilities

| Widget | Check |
| --- | --- |
| Loop Grid | Select each source, switch layout and enter several profile IDs with commas or line breaks. |
| Loop Carousel | Verify filtered data, slide controls and horizontal card count. |
| Taxonomy Filter | Check term selection, clearing and post-loop filtering. |
| Post Title | Verify the current post supplies the heading. |
| Post Excerpt | Check the excerpt and empty context. |
| Featured Image | Check media and missing-image fallback. |
| Document List | Select two categories, clear both, change sort, display, limit and title. |
| Alert | Check severity and message. |
| Table of Contents | Check title, maximum heading level and anchor links after edits. |
| Menu Anchor | Check identifier validation and scrolling under the fixed header. |
| Countdown | Verify local input, UTC storage, last second and expired state. |

## Automated checks

From `frontend/apps/admin-web` run `pnpm exec vitest run src/sites/visual-builder --maxWorkers=1`.
From `frontend/packages/ui` run `pnpm exec vitest run src/visual-layout.test.tsx src/widget-audit.test.tsx src/widget-runtime.test.tsx src/visual-presentation.test.tsx src/people.test.tsx src/features-showcase.test.tsx src/statistics.test.tsx src/horizontal-cards.test.tsx --maxWorkers=1`.

The inspector matrix mounts palette widgets with their widget type. The layout matrix exercises populated fixtures at low and high settings, checks enum choices and invalid types, and renders with public and private media paths. The checklist also includes manual checks for live data, publication and third-party services that component tests cannot establish.
