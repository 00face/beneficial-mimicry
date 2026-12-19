# Contributing a fixed-copy dictionary

## Prepare the translation

1. Read [`TRANSLATOR-CONTEXT.md`](TRANSLATOR-CONTEXT.md) and [`GLOSSARY.md`](GLOSSARY.md), then inspect `source.en.json`.
2. Choose one exact `tag` from `catalog.json`. Record the catalog's `script` and `name`; translate into that variety and script. Do not substitute a neighboring language or the entry's fallback language.
3. Supply one non-empty translated string for every one of the 67 source message IDs. Keep the IDs unchanged. Translate only this fixed interface copy; never add user-generated page text.
4. Save the supplied messages and an honest `review` record in a JSON input file. For generated drafts, set `nativeSpeakerReview` to `false` and describe the actual disposition. Do not claim human review unless it happened.

Example input shape:

```json
{
  "messages": {
    "home.browse_games": "translated text"
  },
  "review": {
    "status": "draft",
    "disposition": "Codex-generated draft; not independently reviewed",
    "nativeSpeakerReview": false
  }
}
```

The abbreviated example is for shape only; a usable input must contain all 67 exact IDs.

## Generate and validate

From this directory, generate the dictionary using the exact catalog tag:

```sh
node generate-fixed-copy.mjs --locale TAG --codex-messages /path/to/TAG-input.json --output TAG.json
node validate-archive.mjs --allow-gaps
```

Replace `TAG` with the selected catalog tag. The generator writes the source hash, route metadata, and review disposition from the catalog and input. Keep the input alongside the archive under `codex-input/TAG.json` so the serialized dictionary can be reproduced. Run generation again and compare the output bytes or SHA-256 to confirm reproducibility.

Strict validation is expected to fail while any catalog locale is missing. Do not use `--allow-gaps` to describe the archive as complete. Update `COVERAGE.md` only from current validator output, list every remaining gap exactly, and distinguish archive coverage from runtime support.

## Review and submit

Check all 67 meanings, target variety and script, terminology, punctuation, placeholders, and accidental English. A validator verifies structure and provenance, not translation quality. Record actual review evidence; never change `nativeSpeakerReview` to `true` without it. Include the dictionary, retained input, and accurate coverage/provenance updates in the draft contribution.
