# DEI-WO-01 — English Source Inventory

- **Objective:** Establish one canonical English source for every fixed UI message to be translated.
- **Source:** [`../deimos/itch-ui-copy.en.json`](../deimos/itch-ui-copy.en.json)
- **Rite:** Keep one stable ID, category, and English text per message. Confirm IDs are unique and count matches the approved fixed-copy scope. Any source edits must precede regeneration of every locale.
- **Acceptance evidence:** Current count is 67 messages / 67 unique IDs; source language is `en` (checked with Node on 2026-12-18).
- **Boundary:** This dictionary contains fixed interface copy only. It excludes user-generated page text and does not itself prove any translation.
- **Status:** Complete for the approved 67-message source scope.
