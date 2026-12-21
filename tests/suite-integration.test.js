import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const marte = read('marte.js');
const phobos = read('phobos/phobos.js');
const deimos = read('deimos/deimos.js');
const harvester = read('deimos/translation-harvester.user.js');

test('suite quick settings append to the account dropdown and use optional script hooks', () => {
    assert.match(marte, /document\.querySelector\('\.header_dropdown'\)/);
    assert.match(marte, /accountMenu\.append\(menu\)/);
    assert.doesNotMatch(marte, /accountMenu\.replaceChildren/);
    for (const [source, eventName] of [
        [marte, 'marte:suite-open-settings'],
        [phobos, 'phobos:suite-open-settings'],
        [deimos, 'deimos:suite-open-settings']
    ]) assert.ok(source.includes(eventName), `missing optional event ${eventName}`);
});

test('Deimos handles bounded page text with automatic and optional loopback providers', () => {
    assert.match(deimos, /document\.createTreeWalker\(root, NodeFilter\.SHOW_TEXT/);
    assert.doesNotMatch(deimos, /nodes\.length < 80/);
    assert.match(deimos, /offset \+= 80/);
    assert.match(deimos, /nodeType === Node\.TEXT_NODE/);
    assert.match(deimos, /Translation stopped after/);
    assert.match(deimos, /#marte-suite-menu/);
    assert.match(deimos, /u\.hostname === '127\.0\.0\.1'/);
    assert.match(deimos, /const AUTO_PROVIDER_ORDER = \['browser', 'loopback'\]/);
    assert.doesNotMatch(deimos, /translate\.googleapis\.com|requestPublic/);
    assert.match(deimos, /res\.responseText\.length > 16000/);
    assert.match(deimos, /translatePages: src\.translatePages !== false/);
    assert.match(deimos, /pageObserver\.observe\(document\.body, \{childList: true, characterData: true, subtree: true\}\)/);
    assert.match(deimos, /interfaceVersion: 1/);
    assert.match(deimos, /originalTextMap\.get\(node\)/);
    assert.match(deimos, /translatedTextMap\.get\(node\)/);
    assert.match(deimos, /window\.setInterval\(watchPage, 500\)/);
    assert.match(deimos, /translationGeneration\+\+/);
    assert.match(deimos, /Page translation is disabled/);
    assert.match(deimos, /async function checkTargetCapability\(targetLang\)/);
    assert.match(deimos, /endpoint\.pathname = endpoint\.pathname\.replace/);
    assert.match(deimos, /Array\.isArray\(language\.targets\)/);
    assert.doesNotMatch(deimos, /const localeSel\s*=|const targetLanguageSel\s*=|autoTranslateChk/);
    assert.match(deimos, /engineEnabled: true, provider: 'auto', autoTranslatePages: true/);
    assert.match(deimos, /const provider = VALID_PROVIDERS\.has\(src\.provider\) \? src\.provider : DEFAULT_PREFS\.provider/);
    assert.match(deimos, /Target language matches the page language/);
    assert.match(deimos, /headerTranslationStatus\.hidden = false/);
    assert.match(deimos, /localizeSiteInterface\(document\.body\)/);
    assert.match(deimos, /restoreBundledInterface\(\)/);
    assert.match(deimos, /restoreLivePageTranslations\(\)/);
});

test('Deimos defines a complete catalog and canonical fixed-copy English source', () => {
    const version = deimos.match(/const LANGUAGE_CATALOG_VERSION = '([^']+)'/);
    assert.ok(version, 'language catalog has a version');
    assert.match(deimos, /const LANGUAGE_CATALOG_SOURCE = 'Wikidata structured data \(CC0\)/);
    assert.match(deimos, /not like-for-like totals/);
    assert.match(deimos, /no quality-approved Apertium path is available/);
    const catalogMatch = deimos.match(/const LANGUAGE_CATALOG = (\[[\s\S]*?\n    \]);/);
    assert.ok(catalogMatch, 'language catalog is embedded');
    const catalog = JSON.parse(catalogMatch[1].replace(/,\s*\]$/, ']'));
    assert.equal(catalog.length, 120);
    assert.equal(new Set(catalog.map(language => language.tag)).size, 120);
    assert.ok(catalog.every(language => /^[a-z]{2,3}$/.test(language.tag) && language.engineCode && language.script && language.iso6393));
    assert.ok(catalog.every((language, index) => !index || catalog[index - 1].speakerCount >= language.speakerCount));

    const source = JSON.parse(read('deimos/itch-ui-copy.en.json'));
    const sourceIds = source.messages.map(message => message.id).sort();
    assert.equal(source.version, 1);
    assert.equal(source.sourceLanguage, 'en');
    assert.equal(source.messages.length, 67);
    assert.equal(new Set(sourceIds).size, sourceIds.length);
    assert.ok(source.messages.every(message => message.category && message.text.trim()));
    assert.match(deimos, /@connect\s+raw\.githubusercontent\.com/);
    assert.match(deimos, /const MACHINE_UI_DATA_REVISION = 'ac040e116c1070e073b82f3034feb2ddac37c4084f69174b776c02cf45c9bc25'/);
    assert.match(deimos, /fetchMachineUiDictionary\(locale \+ '\.json'\)/);
    assert.match(deimos, /Interface dictionaries are restricted to the pinned public archive/);
    assert.match(deimos, /Interface dictionary request redirected outside the pinned archive/);
    assert.match(deimos, /response\.responseText\.length > 262144/);
    assert.match(deimos, /function hasTranslationProvenance\(provenance\)/);
    assert.match(deimos, /interface dictionary translation provenance is incomplete/);
    assert.match(deimos, /interface dictionary is an English fallback/);
    assert.doesNotMatch(deimos, /MACHINE_UI_DICTIONARY_GZIP_BASE64/);
    const mappingCounts = catalog.reduce((counts, language) => {
        counts[language.fixedCopyMapping] = (counts[language.fixedCopyMapping] || 0) + 1;
        return counts;
    }, {});
    assert.deepEqual(mappingCounts, {source: 1, direct: 2, 'related-language fallback': 3, unsupported: 114});
    assert.match(deimos, /UNAVAILABLE_FIXED_COPY_TAGS = new Set\(\['kr', 'mad', 'mnp', 'nqo', 'tzm', 'za'\]\)/);
    assert.ok(catalog.every(language => Array.isArray(language.translationPath)));
    assert.match(deimos, /Apertium/);
    assert.doesNotMatch(deimos, /MADLAD|Candle|modelCode|modelMapping/);
});

test('Phobos retains three calendar modes and adds jam-feed content within the calendar', () => {
    assert.match(phobos, /new Set\(\['wheel-year', 'wheel-calc', 'fixed13'\]\)/);
    assert.match(phobos, /fetchSameOriginFeedItems\('\/jams', 12\)/);
    assert.match(phobos, /wheel\.replaceChildren\(header, stage, jamList\)/);
    assert.match(phobos, /renderCalendarJamItems\(jamList, jamRibbonCache\.items\)/);
    assert.match(phobos, /phobos:suite-toggle-theme/);
    assert.match(phobos, /data-phobos-native-scheme/);
    assert.match(phobos, /The jam feed could not be loaded/);
    assert.match(phobos, /No jam events were found in the feed/);
    assert.match(phobos, /new MutationObserver\(syncNativeScheme\)/);
    assert.match(phobos, /Phobos bridge request redirected outside its endpoint/);
    assert.match(phobos, /response\.responseText\.length > 65536/);
    assert.match(phobos, /saveUiPrefs\(\{\.\.\.currentPrefs, theme:/);
    assert.match(phobos, /#phobos-top-jams-rss\{top:0\}/);
    assert.match(phobos, /#phobos-bottom-rss-ticker\{bottom:0\}/);
    assert.match(phobos, /#phobos-top-jams-rss,#phobos-bottom-rss-ticker\{position:sticky/);
    assert.match(phobos, /const tickerClearance = currentPrefs\.showFeedTicker \? 32 : 0/);
    assert.match(phobos, /launcherRect\.bottom > tickerTop - 8/);
    assert.match(phobos, /\.promo_sale_banner_widget \.promo_title\{color:var\(--promo_title_color,inherit\) !important\}/);
    assert.match(phobos, /\.winter_sale_banner_widget\.promo_sale_banner_widget :is\(\.winter_line,\.promo_dates\)/);
});

test('Deimos harvester records text and locale-specific locations as JSONL', () => {
    assert.match(harvester, /@run-at\s+document-start/);
    assert.match(harvester, /const FLUSH_MS = 120/);
    assert.match(harvester, /Scanning · \$\{total\} captured · \$\{pending\} queued/);
    assert.match(harvester, /@grant\s+GM_listValues/);
    assert.match(harvester, /GM_addValueChangeListener\(.*PREFIX\}signal/);
    assert.match(harvester, /setInterval\(\(\) => \{\s*if \(location\.href !== lastUrl\)/);
    assert.match(harvester, /Watching · \$\{total\} captured across tabs/);
    assert.match(harvester, /SHOW_TEXT \| NodeFilter\.SHOW_ELEMENT/);
    assert.match(harvester, /const ATTRS = \['title', 'alt', 'placeholder', 'aria-label', 'value', 'content'\]/);
    assert.match(harvester, /\$\{route\}\|\$\{language \|\| ''\}\|\$\{selector\}/);
    assert.match(harvester, /\.jsonl/);
    assert.match(harvester, /Export unique strings \(JSON\)/);
    assert.match(harvester, /function scanAll\(\)/);
    assert.match(harvester, /function claimRuntime\(\)/);
    assert.match(harvester, /document\.getElementById\('deimos-ui-harvester'\)\?\.remove\(\)/);
    assert.doesNotMatch(harvester, /let seq\s*=.*\bfull\s*=|const full\s*=/);
});

test('Marte reports absent companions and preserves native account-menu contents', () => {
    assert.match(marte, /if \(!installed\(\)\) \{ status\.textContent = id \+ ' is not installed on this page\.'/);
    assert.match(marte, /accountMenu\.append\(menu\)/);
    assert.doesNotMatch(marte, /accountMenu\.replaceChildren/);
    assert.match(marte, /interfaceVersion: 1/);
});
