# Deimos legacy fixed-copy coverage status

> **Legacy scope:** counts below describe the former 67-message source only. Every listed non-English dictionary is incomplete against the current 19,200-ID corpus and does not count as current corpus coverage. Full-corpus English data is published under `../v2/`; non-English v2 coverage is currently 0/119.

**Status:** Incomplete; keep the complete-data pull request open.

The exact-tag locale ledger is [`locale-ledger.json`](locale-ledger.json). It is keyed to the canonical source hash and records locale outcomes, reasons, and next actions. Runtime, archive, and release evidence are tracked separately.

- Catalog: 120 unique language tags.
- Canonical English source: 67 unique fixed-copy message IDs.
- Dictionaries present: 114/120, including 113 validated non-English dictionaries. Exact tags and provenance are listed in `locale-ledger.json`.
- Missing non-English dictionaries: 6 (`kr`, `mad`, `mnp`, `nqo`, `tzm`, and `za`). Each is explicitly marked `incomplete` in the ledger with its route, script, rights, or quality blocker and a next action. Their runtime selector entries remain unavailable. All other exact tags have a dictionary.
- The official Argos model index lists exact English-to-tag packages for 29 catalog tags. Spanish has a Codex dictionary; Bengali uses Mozilla Firefox Translations. The Bengali Argos package was rejected after its fixed-copy sample failed context and semantic review. Twenty-seven other exact Argos packages remain unexecuted candidates. Exact tag matching leaves `acm` without an Argos package; a standard Arabic model is not counted for Iraqi Arabic.
- Argos's standard Python runtime pulled in Stanza and PyTorch, so installation was stopped. A minimal CTranslate2/SentencePiece runtime ran a 12-label Bengali sample, which failed fixed-copy quality; its temporary artifacts were removed.
- Bengali uses Mozilla's exact English-to-Bangla tiny model through the Bergamot JavaScript/WASM engine. Its MPL-2.0 model and engine passed a 12-label fixed-copy sample; all 67 outputs were context-checked and 20 corrections applied. No native-speaker review is claimed.
- Spanish is the first Codex-generated fixed-copy dictionary, covering all 67 canonical UI message IDs. The output was reviewed against the English labels and their UI contexts; native-speaker review has not occurred. The earlier Apertium output and its 61 context corrections remain preserved as historical evidence, not as the active dictionary's generation route.
- The Apertium repository snapshot identifies candidate graph paths for 42 catalog tags, including Spanish, and no path for 77. These paths are leads for package/build/license/output review, not accepted coverage. Many depend on nursery or incubator repositories; eight candidate pair repositories had no GitHub SPDX license metadata. An English-Catalan plus Catalan-French/Italian/Portuguese sample produced obvious UI-context errors (`Games` became `de`) and those pivots were rejected. See `apertium-route-candidates.json` for pinned tree and pair commits.
- The Apertium snapshot is not a complete audit of every possible FOSS rule-based engine. Languages without a candidate path remain explicit gaps pending a broader, evidence-backed route review.

Strict archive validation remains unavailable because 6 dictionaries are missing.
