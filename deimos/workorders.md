# Deimos Fixed-Copy Localization Work Orders

**Scope:** The 67 fixed itch.io interface messages in `itch-ui-copy.en.jsonl` and the 120-language catalog in `deimos.js`. User-generated page text remains on the user-controlled loopback path.

## Current evidence

- Canonical JSONL source: 67 unique records; SHA-256 `40f7a73f3c877a40df9f1ccbde15d875bd5f2dc1dd39b3ed7a53dfbd108e7beb`.
- Archive catalog: 120 unique language tags. There are 114 dictionary files: English plus 113 validated non-English dictionaries. Both allow-gaps validators pass. The only missing exact tags are `kr`, `mad`, `mnp`, `nqo`, `tzm`, and `za`; the ledger marks each incomplete and the runtime selector disables each.
- Archive source JSON SHA-256: `0a5aa26cddcd33f5097475436fab97b0705202f319c46edb2deb277f1e1b08a5`.
- Archive commit `ac040e116c1070e073b82f3034feb2ddac37c4084f69174b776c02cf45c9bc25` is pinned by Deimos. PR [#3](https://github.com/00face/beneficial-mimicry/pull/3) merged into `main` at `01f20fb` on 2026-12-21.
- Dictionary provenance records generated first translations and their review dispositions. Native-speaker review is not claimed. Dynamic user-generated page text is not included in the fixed-copy archive.

## Work orders and gates

| ID | Work | Status |
|---|---|---|
| DEI-WO-01 | Canonical English source and 67-message inventory | Complete; source hash recorded above |
| DEI-WO-02 | Qualified route and license evidence | Open for route coverage beyond evidenced Apertium routes |
| DEI-WO-03 | Generate and review catalog dictionaries | In progress; 113 non-English dictionaries validated; six exact gaps remain |
| DEI-WO-04 | Publish archive and pin runtime | Archive merged and immutable revision pinned; browser runtime acceptance remains open |
| DEI-WO-05 | Complete 120-language fixed-copy catalog | In progress; allow-gaps checks pass; strict validation awaits all 119 non-English dictionaries |
| DEI-WO-06 | Sequential translation campaign | In progress; unresolved locales and next actions are in `itch.io/deimos-ui/v1/locale-ledger.json` |

## Reproduction

From the repository root:

```sh
node deimos/validate-fixed-copy.mjs --allow-gaps itch.io/deimos-ui/v1
node itch.io/deimos-ui/v1/validate-archive.mjs --allow-gaps
```

These checks validate the source, catalog, present dictionaries, provenance, and exact six gaps. They do not establish strict catalog completion, native-speaker review, browser acceptance, or release acceptance. Strict validation must wait until all 119 non-English dictionaries pass.

## Acceptance evidence still open

- Browser checks across supported userscript managers and itch.io page families.
- Responsive, keyboard, and screen-reader review of selector and translation states.
- Strict archive validation after all six remaining locale dictionaries pass review.
- Browser and assistive-technology acceptance across supported page and userscript-manager combinations.
