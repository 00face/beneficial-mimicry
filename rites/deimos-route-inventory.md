# DEI-WO-02 — FOSS Route and License Inventory

- **Objective:** Determine which of the 119 non-English catalog tags have viable rule-based routes and licensed language-pair data.
- **Inputs:** [`../deimos/workorders.md`](../deimos/workorders.md), `../deimos/deimos.js`, the canonical 67-message source.
- **Rite:** For each target, record exact catalog tag, engine/version, package/pair identifier, source-to-target route, pivot if any, package license, install/execution evidence, and sample review. Mark a target unsupported when evidence is missing or quality fails. Never infer coverage from a published list alone.
- **Acceptance evidence required:** A complete row for every non-English catalog tag and a reproducible local route check.
- **Current evidence:** `../deimos/apertium-route-candidates.json` records pinned Apertium tree/pair commits, GitHub license metadata where available, candidate graph paths for 42 tags, and no discovered path for 77 tags. The Spanish route was downloaded and executed locally as Apertium 3.9.4-1build1 with `apertium-eng-spa` 0.8.1-2 (GPL-2); Spanish sample output was context-reviewed and corrected. English-Catalan plus Catalan-French/Italian/Portuguese routes were also run on UI samples; obvious errors such as `Games` → `de` caused rejection. Other candidates remain unbuilt/unreviewed, and eight candidate pair repositories lack GitHub SPDX metadata.
- **Status:** Open; Spanish accepted for local generation, remaining route evidence incomplete.
