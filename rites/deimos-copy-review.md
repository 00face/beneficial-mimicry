# DEI-WO-05 Rite 2 — Review and Validate

- **Inputs:** Canonical English UI strings and contexts, generated dictionary, locale metadata, and source hash.
- **Procedure:** Follow [DEI-WO-06](deimos-copy-campaign.md): review every value for contextual meaning, placeholders, product terms, script, and direction. Reject missing IDs, empty values, and untranslated English fallback. Record generator, route where applicable, review disposition, and native-speaker review truthfully; repair and rerun both validators when needed.
- **Commands:** Run `node deimos/validate-fixed-copy.mjs --allow-gaps` and `node deimos/translations/v1/validate-archive.mjs --allow-gaps` after each locale attempt that changes data. Run both strict commands only after all 119 non-English dictionaries pass.
- **Acceptance evidence:** Validator output, review disposition, representative writing-system checks, and locale ledger update.
- **Status:** In progress; Spanish has recorded Codex context review, with no native-speaker review.
- **Blocker/next action:** Both allow-gaps validators pass at 114/120 dictionaries present and 113 non-English validated. `kr`, `mad`, `mnp`, `nqo`, `tzm`, and `za` are incomplete in the ledger and unavailable in the runtime selector. Complete those exact-tag translations with a sufficiently reliable language route, then run both strict validators.
