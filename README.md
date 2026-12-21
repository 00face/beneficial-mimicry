# Marte
Control what you see on itch.io. Permanently hide specific games, remove toxic comments, filter tags, or block entire creators with a single click.

Marte is a UserScript that transforms the itch.io browsing experience into a seamless, curated stream. It replaces standard pagination with a Universal Silent Loader, fetching and stitching subsequent pages in the background without moving your viewport. Why release as a userscript? Freedom. Credit is all I ask if you happen to fork this.

## Key Features

* **Silent Infinite Load:** Automatically fetches new content on Games, Tools, Assets, and Search pages, "hydrating" lazy-loaded images instantly.
* **Granular Blocking:** Permanently hide specific games, remove toxic comments, or block entire creators with a single click.
* **Tag Filtering:** Filter unwanted themes from listing data and live-scraped tags on public itch.io game pages. Tag chips appear under results and on project pages; clicking a chip blocks or unblocks that tag globally. The Page Tags drawer lists discovered tags and their result counts, while an active-filter strip keeps blocked tags reversible when their result cards disappear. Choose game-tag-only matching or also match card text. Cards are concealed while a live tag check is pending; unavailable checks are reported and shown again. Live lookups are anonymous, prioritize nearby results from top to bottom, use a bounded queue, and cache tag lists across visits for seven days.
* **Responsive Tag Drawer:** The manager slides in as a single accessible dialog, stays within the viewport and safe-area insets, and scrolls its tag list independently on small or short displays.
* **Discreet UI:** All controls are tucked away behind a floating "Heart" toggle to keep your screen clean.
* **Data Management:** Includes a visual Manager to review hidden items and supports Markdown Import/Export to backup or share your blocklists.

## Installation

Most UserScript extensions for Chrome/Chromium will require you to manually enable **'Allow User Scripts'** in the extension's details page.

Marte runs on HTTPS itch.io pages. For tag-page lookups, the userscript manager must honor Marte's `@connect itch.io` and `@connect *.itch.io` permissions. On update, accept the revised permissions when prompted. Userscript storage shares settings across itch.io subdomains when the manager supports its storage API; otherwise Marte reports that settings are local to each address. Browser support for cross-site requests depends on the installed userscript manager and its permission settings.

* [Tampermonkey](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
* [ScriptCat](https://chromewebstore.google.com/detail/scriptcat/ndcooeababalnlpkfedmmbbbgkljhpjf)
* [OrangeMonkey](https://chromewebstore.google.com/detail/orangemonkey/ekmeppjgajofkpiofbebgcbohbmfldaf?hl=en)

**Note:** The newer [GreasePanda](https://chromewebstore.google.com/detail/greasepanda/aopmgjdppgdhejibmejbahdkhpklkdjf) seems to handle this automatically with the latest Chromium standards.

Marte uses userscript-manager storage when available so settings are shared across itch.io subdomains. Existing local settings are migrated on first run where the browser permits access. Managers must allow requests to `itch.io` and `*.itch.io` for live game-tag filtering. Requests are HTTPS-only, anonymous, host-checked before dispatch, and response-size limited. The userscript reads public game pages only; it does not submit account actions.

## Deimos language data

Deimos embeds 120 language records from a dated Wikidata CC0 snapshot. Speaker figures combine first-language, total, and unspecified estimates from different years, so the ordering is a practical catalog and not a like-for-like ranking. See [Wikidata's licensing terms](https://www.wikidata.org/wiki/Wikidata:Licensing) and its [speaker-count property](https://www.wikidata.org/wiki/Property:P1098).

Deimos keeps its 67 fixed itch.io interface strings in the canonical JSONL source at `deimos/itch-ui-copy.en.jsonl`. The published archive contains 114 of 120 dictionaries: English and 113 validated non-English dictionaries. `kr`, `mad`, `mnp`, `nqo`, `tzm`, and `za` remain incomplete and unavailable in the selector. Generated translations have not had native-speaker review. Deimos fetches archive dictionaries from an immutable commit. PR #3 merged into `main` at `01f20fb`; browser and release acceptance remain open. User-generated page text remains limited to the configured loopback engine. See [`deimos/workorders.md`](deimos/workorders.md) for evidence and open gates.

## Development checks

Run `node --check marte.js`, `node --check deimos/deimos.js`, and `node --check phobos/phobos.js` for syntax validation. Run `node tests/tag-filter.test.js` and `node tests/suite-integration.test.js` for regression checks. These checks do not replace manual browser testing across userscript managers or screen-reader testing.

<img width="324" height="55" alt="Marte UI Hidden" src="https://github.com/user-attachments/assets/76d6e0e2-d2e9-44fa-9fd6-76754f129669" />

<img width="686" height="85" alt="Marte UI Active" src="https://github.com/user-attachments/assets/0e38551d-0260-472b-95ba-675fd3b30bfb" />
