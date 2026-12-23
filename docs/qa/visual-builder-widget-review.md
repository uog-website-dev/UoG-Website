# Visual Builder widget review

## Authoring changes

Choose Interactive > Collapsible Content for expandable panels. Searching for Accordion also finds it. Old accordion IDs, content, styles and ordering survive opening a draft. The next explicit save stores the enhanced type. Public snapshots render through the same component without a data rewrite.

Choose Media & sliders > Video Showcase. Use a YouTube or Vimeo URL or select the matching provider for a raw ID. Library posters take precedence. Remove the library image to use an external poster URL. The overlay appears on the poster and clears during playback. Host controls provide pause, seek and volume when enabled. Stop returns to the poster and resets playback. Captions depend on the provider and available tracks. Reduced motion prevents automatic playback.

Apply CMS migration 0101 before deployment. Its reverse restores the preceding inventory function. No Page revisions are rewritten.

## Checks

- [Widget matrix](../../frontend/packages/ui/src/visual-layout.test.tsx) populates optional fields, samples both ends of each schema, checks enum choices and invalid nulls, and mounts preview and public renders. This is structural coverage. It does not establish every visual side effect or every possible combination.
- [Inspector matrix](../../frontend/apps/admin-web/src/sites/visual-builder-inspector.test.tsx) mounts all 45 palette inspectors. [Model tests](../../frontend/apps/admin-web/src/sites/visual-builder-model.test.ts) cover all 49 registered types including compatibility entries.
- [Video tests](../../frontend/packages/ui/src/video-showcase.test.tsx) cover URL parsing, embedding, poster selection and stopping autoplay. [Backend tests](../../backend/apps/cms/tests/test_layout_contract.py) cover schema fixtures, inventory with and without a poster, and the Site validation call.
- Local Edge smoke on localhost and aau-review.localhost at /builder-showcase returned HTTP 200. Both existing pages contained 46 distinct widget types and three enhanced disclosure buttons. No document overflow at 375, 768 or 1440 px with reduced motion. Outside hosts were blocked. No external video streaming or production publishing was tested.
