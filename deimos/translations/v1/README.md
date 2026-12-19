# Deimos fixed-copy dictionaries

This directory is a staging set for the 120-language Deimos fixed-copy catalog. `source.en.json` is derived from the 67-message source; locale files are keyed by the same IDs. `catalog.json` records the matching runtime catalog. `generate-fixed-copy.mjs` supports Apertium plus a reviewed correction ledger, or directly supplied Codex translations with an explicit review disposition. Codex output records no package or output-license claims and requires `nativeSpeakerReview: false`. Run `node validate-archive.mjs` for strict release validation or `node validate-archive.mjs --allow-gaps` while translations remain in progress.

For Codex output, provide a JSON file with exactly 67 translated `messages` keyed by source ID and a `review` object containing `status`, `disposition`, and `nativeSpeakerReview: false`; invoke with `--locale TAG --codex-messages FILE --output PATH`. The generator validates coverage, rejects English-only fallback, and copies catalog routing metadata.

Current coverage and the Apertium route audit are documented in [`COVERAGE.md`](COVERAGE.md) and [`apertium-route-candidates.json`](apertium-route-candidates.json). English and Spanish are present. No English fallback file is published for missing locales. Spanish is machine-translated with recorded context corrections; native-speaker review has not occurred. The Spanish data license and package notices are in [`LICENSES.md`](LICENSES.md).

This staging set is not yet pinned by Deimos. The destination archive revision must remain unpublished in the runtime until the complete-data pull request is reviewed and merged.
