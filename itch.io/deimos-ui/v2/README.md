# Deimos full-corpus runtime archive (v2)

This version contains the English source catalog at 19,200 stable IDs, served as SHA-256-verified shards. `en.manifest.json` is the completeness authority and lists every shard with exact byte length and digest.

No non-English v2 dictionary is complete yet. Deimos must treat missing or incomplete locale manifests as unavailable and retain the English source labels. The legacy 67-message dictionaries remain in `../v1/` and are incomplete for this 19,200-ID corpus; they do not count as translation coverage.

The matching catalog, source, classifier, generator, validator, shard builder, and locale assembler are staged in `deimos/translations/v1/` in the same repository revision. Use `node deimos/translations/v1/validate-archive.mjs --allow-gaps` to verify the source, classification, manifest, and shards while locale coverage is partial.
