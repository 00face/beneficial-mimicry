# DEI-WO-05 Rite 4 — Archive and Release

- **Inputs:** Strictly validated dictionary set, locale ledger, provenance, applicable notices, and authorized archive destination.
- **Procedure:** Reconcile notices against actual generation routes. Publish the authorized archive update, pin its immutable pushed revision, and verify selected-file fetches. Keep PR merge and runtime release acceptance as separate gates.
- **Commands:** `node deimos/translations/v1/validate-archive.mjs` and `node deimos/validate-fixed-copy.mjs` in strict mode after all 120 dictionaries are present; verify archive revision and selected-file fetches after acceptance.
- **Acceptance evidence:** Strict validator output, provenance/notice reconciliation, accepted immutable revision, selected-file fetch results, and independent runtime/release evidence.
- **Status:** Archive commit `ac040e116c1070e073b82f3034feb2ddac37c4084f69174b776c02cf45c9bc25` is pinned by Deimos; PR #3 merged into `main` at `01f20fb`. Allow-gaps validation reports 114/120 dictionaries.
- **Blocker/next action:** Complete the six documented dictionaries before strict validation and release acceptance; browser acceptance remains open.
