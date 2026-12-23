# Visual Builder audit, 18 December 2026

Initial source review before changes. Severity reflects user impact. Browser coverage from the previous showcase pass is limited to rendering, navigation and sizing. Controls need separate regression checks.

## Architecture and evidence

- The keyed admin workspace owns selection, history, canvas and viewport simulation. The model owns composition. Drag payloads distinguish palette, section and widget. Outline and live canvas share the tree. The inspector reads generated configuration.
- The layout generator feeds TypeScript, Django and a frozen PostgreSQL validator. Version 1 supports ordered sections, columns and bounded slider children. Arbitrary nested sections are deliberately invalid.
- Existing CMS draft writes check actor, Site, module availability, ETag, layout and media eligibility. Published edits refresh snapshots. Templates use scoped services. Private preview and public rendering share UI components and branding. Keep these boundaries.
- The 46 registry entries include legacy Site chrome. Existing Features supports statistics, People supports profiles, and Shape supports dividers. Do not duplicate them. A configurable vertical spacer is missing. Live content depends on Site feeds and provider availability.
- Previous public Edge checks on Main and AAU exercised 27 rows. They did not prove all inspector settings, uploads, undo, drag targets, keyboard interactions, restore, permission changes or external provider delivery.

## Initial findings

| Severity | Finding | Planned check |
| --- | --- | --- |
| High | The shared contract caps rows at three columns. Changing just the editor would break save and reload. | Shared fixtures, schema migration, public and narrow rendering |
| High | Delete immediately removes the selected row or widget. Clipboard operations are absent. | Cancel, confirm, undo and paste with fresh IDs |
| High | Reducing a row can report the wrong occupied column because filtering precedes numbering. | Sparse row regression |
| Medium | Column nodes have no presentation editor. Section height, margins and visibility are missing. | Round trip bounded tokens and test shared rendering |
| Medium | Shape is allowed in slides by the contract but missing from nested insertion choices. Nested duplication is rejected. | Match placement constraints and preserve child order |
| Medium | Drop highlighting identifies a column without reliably showing the insertion boundary. | Verify before/after targets |
| Low | Page settings tests use outdated width labels and switch semantics. | Run the targeted controls suite |

No critical defect confirmed by this pass. A full release sign-off requires runtime evidence for the remaining scenarios.

## Follow-up verification

The shared contract now covers weighted rows of one to six columns, section and column settings, optional widget overlap and per-card media selection. The main and comparison showcase Pages both reached revision 11. Six-column draft writes on each were verified inside rolled-back transactions.

- 75 shared cases passed TypeScript and Django validation. PostgreSQL checked 73 structural cases.
- 96 shared renderer and showcase tests passed. The focused editor run passed five tests.
- Run `node scripts/perf/builder-showcase-check.cjs` after loading the showcase on both local hosts with Edge installed. A negative overlap measurement means a gap. Both hosts measured 60 px overlap at 1440 px and a 32 px gap at 390 px, with no covered hero controls or horizontal overflow.
- The legacy upgrade rehearsal remains blocked by the unrelated job notice board module rollback guard in Sites migration 0033. The focused checks do not establish full upgrade compatibility.
