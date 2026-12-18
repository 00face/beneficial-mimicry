# Deimos fixed-copy coverage status

**Status:** Incomplete; keep the complete-data pull request open.

- Catalog: 120 unique language tags.
- Canonical English source: 67 unique fixed-copy message IDs.
- Dictionaries in this staging set: English source plus Spanish.
- Missing non-English dictionaries: 118. No English fallback is counted as a translation.
- Spanish uses the executable Apertium English–Spanish pair `apertium-eng-spa` 0.8.1-2 with Apertium 3.9.4-1build1. The raw pair output was context-checked and corrected in 61 entries. Native-speaker review has not occurred.
- The Apertium repository snapshot identifies candidate graph paths for 42 catalog tags, including Spanish, and no path for 77. These paths are leads for package/build/license/output review, not accepted coverage. Many depend on nursery or incubator repositories; eight candidate pair repositories had no GitHub SPDX license metadata. An English-Catalan plus Catalan-French/Italian/Portuguese sample produced obvious UI-context errors (`Games` became `de`) and those pivots were rejected. See `apertium-route-candidates.json` for pinned tree and pair commits.
- The Apertium snapshot is not a complete audit of every possible FOSS rule-based engine. Languages without a candidate path remain explicit gaps pending a broader, evidence-backed route review.

Strict archive validation currently fails because 118 dictionaries are missing. `node validate-archive.mjs --allow-gaps` validates the files present and reports the open coverage gap.
