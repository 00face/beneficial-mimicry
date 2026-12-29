# Deimos full-corpus translation staging

`source.en.json` contains 19,200 stable message IDs derived from `../../captured-itch-copy.en.jsonl` (116,633 captured occurrences). `catalog.json`, `generate-fixed-copy.mjs`, `validate-archive.mjs`, `build-shards.mjs`, and `assemble-locale.mjs` define the current authoring and release contract. `classify-source.mjs` uses captured page roles and conservative text rules, then applies the evidence-backed per-ID entries in `classification-overrides.json`. It retains every source ID and emits `translate`, `preserve_exact`, or `review`; the current classification contains 6,778, 7,662, and 4,760 IDs in those groups, respectively.

Run:

- `node classify-source.mjs` to regenerate the context-aware triage file from the source corpus, capture records, and explicit overrides.
- `node build-shards.mjs --locale en` to produce the complete English manifest and bounded shards.
- `node validate-archive.mjs --allow-gaps` while non-English full-corpus dictionaries remain incomplete.
- `node validate-archive.mjs` only when every present non-English dictionary has exact 19,200-ID coverage.
- `node assemble-locale.mjs LOCALE` only after every `translate` ID has a translation, every `preserve_exact` ID matches the English source exactly, and each `review` ID has a recorded per-ID disposition, reviewer, and reason.

The 67-message dictionaries in the runtime `itch.io/deimos-ui/v1/` archive are legacy data. They remain explicitly incomplete against this corpus and do not count as locale coverage. The initial full-corpus runtime release is under `itch.io/deimos-ui/v2/`, with complete English shards only. Missing non-English v2 manifests are unavailable and runtime fixed-copy labels fall back to the English source.
