# DEI-WO-05 Rite 3 — Runtime Integration

- **Inputs:** Completed dictionaries, Deimos locale selection/fetch/render/restore code, and existing loopback boundary checks.
- **Procedure:** Check which completed dictionaries can be loaded and presented. Change catalog/runtime handling only when needed to expose completed locales. Preserve user control, loopback-only live page text, and existing request limits. Keep runtime and accessibility evidence separate from archive validation.
- **Reproduction:** Inspect `deimos/deimos.js`; run focused runtime checks for completed locale selection, fetch, rendering, and restore behavior, plus regressions for no remote user text and loopback-only behavior.
- **Acceptance evidence:** Focused results for each behavior and accessibility evidence, linked to dictionary hashes.
- **Status:** Static integration and source regression checks pass; immutable archive revision `ac040e116c1070e073b82f3034feb2ddac37c4084f69174b776c02cf45c9bc25` is pinned. Browser runtime acceptance remains open.
- **Blocker/next action:** Exercise representative locales, fetch failures, restore behavior, and accessibility in supported browser/user-script-manager combinations. Keep the six incomplete tags unavailable.
