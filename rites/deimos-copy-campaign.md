# DEI-WO-06 — Sequential Fixed-Copy Translation Campaign

## Checkpoint and order

The campaign began at 3/120 dictionaries present, with `bho` (Bhojpuri) first. After each locale, select the remaining incomplete exact catalog tags in ascending tag order. A rejected or blocked route does not end the campaign: record the result, then continue automatically to the next locale. Revisit unresolved locales in a later pass when evidence or a route changes. A meaningful Codex translation is a first translation; record its provenance and do not imply native-speaker review.

## Per-locale loop

1. Read the exact locale tag, language name, script, direction, source hash, and existing outcome from `deimos/translations/v1/catalog.json` and `deimos/translations/v1/locale-ledger.json`. Preserve existing locale data and never overwrite a completed dictionary without a separately authorized correction.
2. Qualify routes in this order: (a) exact-tag local FOSS routes already available and evidenced; (b) an exact-tag, rights-compatible route that can be obtained and run within the task's resource constraints; (c) Codex generation with all canonical context and honest provenance. Candidate indexes and package listings are leads, not qualification.
3. Reject a route if exact source/target coverage is unproven, the target variety or script is wrong, licensing/rights are incompatible or unclear, required inputs would cross an unauthorized privacy boundary, required resources exceed the approved constraints, execution is unavailable, or representative UI output fails semantic/context/placeholder/script review. Record the specific reason; do not silently substitute a neighboring language or fall back to English.
4. Before full generation, inspect representative strings across labels, actions, errors, plurals/placeholders, and product-specific terms. For pivots, review each intermediate and final output. Continue down the ordered route list after rejection. If no route qualifies, record the gap and next action, then advance to the next locale.
5. Generate all 67 canonical IDs only after route qualification. Preserve metadata and the exact canonical source SHA-256. Record locale/tag and name, route and version or model, source and target, pivots, package/license evidence when applicable, sample and full-output review, corrections, generator, native-speaker status, output path/hash, both validator results, disposition, and unresolved issues. Codex provenance must not claim package/license evidence; native-speaker review remains false unless actually performed.
6. Review every value for meaning in UI context, placeholders, product terms, completeness, target script and direction. Repair the output or provenance in place only when the cause is understood, then repeat both validators. If repair cannot establish acceptance, preserve the failure evidence and mark the locale open; do not count it as validated.
7. Run `node deimos/validate-fixed-copy.mjs --allow-gaps itch.io/deimos-ui/v1` and `node itch.io/deimos-ui/v1/validate-archive.mjs --allow-gaps` after each locale attempt that changes data, and record exact results. These checks do not establish full coverage.
8. Update the locale ledger and coverage/work-order evidence, then automatically begin the next incomplete tag in the sequence. Do not wait for a separate instruction between locales. At the end of the pass, summarize completed locales and explicit gaps.

## Completion gates

Run both strict validators (`node deimos/validate-fixed-copy.mjs itch.io/deimos-ui/v1` and `node itch.io/deimos-ui/v1/validate-archive.mjs`) only after all 119 non-English dictionaries are present and have passed per-locale review. If either fails, repair the identified issue and rerun both strict validators. Archive publication and immutable runtime pinning are complete for the current partial archive; PR merge, browser acceptance, and release acceptance remain independent later gates.

## Current checkpoint

Current checkpoint: 114/120 dictionaries are present and both allow-gaps validators pass for 113 non-English dictionaries. Six exact locales remain incomplete and have no dictionaries: `kr` (Kanuri), `mad` (Madurese), `mnp` (Northern Min), `nqo` (N’Ko), `tzm` (Central Atlas Tamazight), and `za` (Zhuang). Each is marked `incomplete` in the ledger with its route, script, rights, or quality blocker and a next action; all six remain unavailable in the runtime selector. All other incomplete tags have been processed in ascending order, including `zh` and `zu`. Strict completion is not established. Archive publication, runtime pinning, and release acceptance remain separate.
