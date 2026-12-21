# DEI-WO-05 Rite 1 — Batch and Generate

- **Inputs:** Follow [DEI-WO-06](deimos-copy-campaign.md) for the sequential per-locale loop, canonical English source, exact-tag catalog, generator, and locale ledger.
- **Procedure:** Process `bho` first, then remaining incomplete tags in ascending order. For each locale qualify routes in the campaign's ordered sequence, record rejection reasons, generate all 67 IDs only after qualification, review output, and run both allow-gaps validators. Automatically continue after recording each outcome.
- **Command:** `node deimos/translations/v1/generate-fixed-copy.mjs --locale TAG --codex-messages /path/to/reviewed-messages.json --output deimos/translations/v1/TAG.json`.
- **Acceptance evidence:** Generator success, exact 67-ID coverage, source hash, provenance, and ledger update for each locale.
- **Status:** In progress; six non-English dictionaries remain missing and are marked incomplete. Both allow-gaps validators pass for 113 present non-English dictionaries. `kr`, `mad`, `mnp`, `nqo`, `tzm`, and `za` remain unavailable in the runtime selector; each has a ledger blocker and next action.
- **Blocker/next action:** Revisit the six incomplete exact tags with a qualified language route or contributor, then run both allow-gaps validators for each changed locale.
