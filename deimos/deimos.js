// deimos.js — UI + Service + Data layers for site-wide, user-controlled loopback translation
// ==UserScript==
// @name         🛰️ Deimos - Phobos Translation & Localization Companion
// @namespace    https://itch.io/
// @version      0.2.2
// @author       Armando Cornaglia
// @license      MIT
// @icon         https://itch.io/favicon.ico
// @description  Pre-translated companion UI, writing direction, and optional user-controlled loopback translation on itch.io pages.
// @match        https://itch.io/*
// @match        https://*.itch.io/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.xmlHttpRequest
// @grant        GM.registerMenuCommand
// @connect      127.0.0.1
// @connect      raw.githubusercontent.com
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const PREFS_KEY = 'deimos_prefs_v1';
    const DEFAULT_PREFS = {
        locale: 'en',
        targetLang: 'en',
        direction: 'auto',
        engineEnabled: false,
        provider: 'auto',
        disabledProviders: [],
        endpoint: 'http://127.0.0.1:5000/translate',
        translatePages: true,
        autoTranslatePages: false
    };
    const AUTO_PROVIDER_ORDER = ['browser', 'loopback'];
    const VALID_PROVIDERS = new Set(['auto', 'msedge', 'libretranslate', 'argos', 'opus-mt', 'ltengine', 'apertium', 'geranslator']);
    const DISABLEABLE_PROVIDERS = new Set(AUTO_PROVIDER_ORDER);
    const VALID_DIRECTIONS = new Set(['auto', 'ltr', 'rtl', 'vertical-rl', 'vertical-lr']);
    const LANGUAGE_CATALOG_VERSION = 'wikidata-2026-12-18';
    // CC0 Wikidata snapshot: P220 ISO 639-3 language items with P1098 speaker estimates.
    // Selection prefers the latest first-language estimate, then total/sum, then unqualified;
    // ties prefer preferred-rank statements. It sorts selected estimates and keeps 120 unique tags.
    // Definitions, years, and language boundaries vary, so these are not like-for-like totals.
    const LANGUAGE_CATALOG_SOURCE = 'Wikidata structured data (CC0), snapshot 2026-12-18';
    const RTL_SCRIPTS = new Set(['Adlm', 'Arab', 'Hebr', 'Mand', 'Nkoo', 'Rohg', 'Samr', 'Syrc', 'Thaa']);
    const LANGUAGE_CATALOG = [
        {"tag":"zh","name":"Chinese","engineCode":"zh","script":"Hans","iso6393":"zho","speakerCount":1299877520,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q7850","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"cmn","name":"Mandarin","engineCode":"zh","script":"Hans","iso6393":"cmn","speakerCount":918000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9192","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"es","name":"Spanish","engineCode":"es","script":"Latn","iso6393":"spa","speakerCount":485000000,"countedAs":"first language","estimateDate":"2023-01-01T00:00:00Z","wikidataId":"Q1321","fixedCopyMapping":"direct","translationPath":["eng-spa"],"fallbackLanguage":null},
        {"tag":"en","name":"English","engineCode":"en","script":"Latn","iso6393":"eng","speakerCount":379007140,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q1860","fixedCopyMapping":"source","translationPath":[],"fallbackLanguage":null},
        {"tag":"hi","name":"Hindi","engineCode":"hi","script":"Deva","iso6393":"hin","speakerCount":341000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q1568","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"arb","name":"Standard Arabic","engineCode":"ar","script":"Arab","iso6393":"arb","speakerCount":335000000,"countedAs":"first language","estimateDate":"2023-01-01T00:00:00Z","wikidataId":"Q122602987","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"bn","name":"Bangla","engineCode":"bn","script":"Beng","iso6393":"ben","speakerCount":300000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9610","fixedCopyMapping":"direct","translationPath":["en-bn"],"fallbackLanguage":null},
        {"tag":"ar","name":"Arabic","engineCode":"ar","script":"Arab","iso6393":"ara","speakerCount":295000000,"countedAs":"first language","estimateDate":"2010-01-01T00:00:00Z","wikidataId":"Q13955","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"pt","name":"Portuguese","engineCode":"pt","script":"Latn","iso6393":"por","speakerCount":254300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q5146","fixedCopyMapping":"related-language fallback","translationPath":["eng-cat","cat-por"],"fallbackLanguage":"ca"},
        {"tag":"ru","name":"Russian","engineCode":"ru","script":"Cyrl","iso6393":"rus","speakerCount":154000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q7737","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ja","name":"Japanese","engineCode":"ja","script":"Jpan","iso6393":"jpn","speakerCount":128000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q5287","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"pa","name":"Punjabi","engineCode":"pa","script":"Guru","iso6393":"pan","speakerCount":125000000,"countedAs":"first language","estimateDate":"2021-01-01T00:00:00Z","wikidataId":"Q58635","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"fil","name":"Filipino","engineCode":"fil","script":"Latn","iso6393":"fil","speakerCount":90000000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q33298","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"mr","name":"Marathi","engineCode":"mr","script":"Deva","iso6393":"mar","speakerCount":83100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q1571","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"tr","name":"Turkish","engineCode":"tr","script":"Latn","iso6393":"tur","speakerCount":82231620,"countedAs":"first language","estimateDate":"2021-01-01T00:00:00Z","wikidataId":"Q256","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"te","name":"Telugu","engineCode":"te","script":"Telu","iso6393":"tel","speakerCount":82000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q8097","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"wuu","name":"Wu Chinese","engineCode":"wuu","script":"Hans","iso6393":"wuu","speakerCount":81400000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q34290","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ko","name":"Korean","engineCode":"ko","script":"Kore","iso6393":"kor","speakerCount":77300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9176","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"fr","name":"French","engineCode":"fr","script":"Latn","iso6393":"fra","speakerCount":77200000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q150","fixedCopyMapping":"related-language fallback","translationPath":["eng-cat","cat-fra"],"fallbackLanguage":"ca"},
        {"tag":"ms","name":"Malay","engineCode":"ms","script":"Latn","iso6393":"msa","speakerCount":77000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q9237","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"de","name":"German","engineCode":"de","script":"Latn","iso6393":"deu","speakerCount":76540740,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q188","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"vi","name":"Vietnamese","engineCode":"vi","script":"Latn","iso6393":"vie","speakerCount":76000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9199","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ta","name":"Tamil","engineCode":"ta","script":"Taml","iso6393":"tam","speakerCount":75000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q5885","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"yue","name":"Yue Chinese","engineCode":"yue","script":"Hant","iso6393":"yue","speakerCount":73100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q7033959","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ur","name":"Urdu","engineCode":"ur","script":"Arab","iso6393":"urd","speakerCount":68600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q1617","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"jv","name":"Javanese","engineCode":"jv","script":"Latn","iso6393":"jav","speakerCount":68300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33549","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"it","name":"Italian","engineCode":"it","script":"Latn","iso6393":"ita","speakerCount":64800000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q652","fixedCopyMapping":"related-language fallback","translationPath":["eng-cat","cat-ita"],"fallbackLanguage":"ca"},
        {"tag":"arz","name":"Egyptian Arabic","engineCode":"arz","script":"Arab","iso6393":"arz","speakerCount":64600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q29919","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"gu","name":"Gujarati","engineCode":"gu","script":"Gujr","iso6393":"guj","speakerCount":56400000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q5137","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"pes","name":"Iranian Persian","engineCode":"fa","script":"Arab","iso6393":"pes","speakerCount":52800000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q3513637","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"bho","name":"Bhojpuri","engineCode":"bho","script":"Deva","iso6393":"bho","speakerCount":52200000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33268","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"nan","name":"Southern Min","engineCode":"nan","script":"Hans","iso6393":"nan","speakerCount":50100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q36495","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"hak","name":"Hakka Chinese","engineCode":"hak","script":"Hans","iso6393":"hak","speakerCount":48200000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33375","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"pcm","name":"Nigerian Pidgin","engineCode":"pcm","script":"Latn","iso6393":"pcm","speakerCount":47500000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q33655","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"cjy","name":"Jin","engineCode":"cjy","script":"Hans","iso6393":"cjy","speakerCount":46900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56479","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"fa","name":"Persian","engineCode":"fa","script":"Arab","iso6393":"fas","speakerCount":45000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q9168","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"apc","name":"Levantine Arabic","engineCode":"apc","script":"Arab","iso6393":"apc","speakerCount":44000000,"countedAs":"unspecified","estimateDate":"2022-01-01T00:00:00Z","wikidataId":"Q56593","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ha","name":"Hausa","engineCode":"ha","script":"Latn","iso6393":"hau","speakerCount":43900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56475","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"id","name":"Indonesian","engineCode":"id","script":"Latn","iso6393":"ind","speakerCount":43627550,"countedAs":"first language","estimateDate":"2010-01-01T00:00:00Z","wikidataId":"Q9240","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"kn","name":"Kannada","engineCode":"kn","script":"Knda","iso6393":"kan","speakerCount":43600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33673","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"arq","name":"Algerian Arabic","engineCode":"arq","script":"Arab","iso6393":"arq","speakerCount":42252851,"countedAs":"first language","estimateDate":"2024-01-01T00:00:00Z","wikidataId":"Q56499","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"pl","name":"Polish","engineCode":"pl","script":"Latn","iso6393":"pol","speakerCount":39700000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q809","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ps","name":"Pashto","engineCode":"ps","script":"Arab","iso6393":"pus","speakerCount":39000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q58680","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"yo","name":"Yoruba","engineCode":"yo","script":"Latn","iso6393":"yor","speakerCount":37800000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q34311","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"hsn","name":"Xiang Chinese","engineCode":"hsn","script":"Hans","iso6393":"hsn","speakerCount":37300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q13220","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ml","name":"Malayalam","engineCode":"ml","script":"Mlym","iso6393":"mal","speakerCount":37100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q36236","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"raj","name":"Rajasthani","engineCode":"raj","script":"Deva","iso6393":"raj","speakerCount":36000000,"countedAs":"unspecified","estimateDate":"2001-01-01T00:00:00Z","wikidataId":"Q13196","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ory","name":"Odia","engineCode":"or","script":"Orya","iso6393":"ory","speakerCount":34500000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33810","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"mai","name":"Maithili","engineCode":"mai","script":"Deva","iso6393":"mai","speakerCount":33900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q36109","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"my","name":"Burmese","engineCode":"my","script":"Mymr","iso6393":"mya","speakerCount":32900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9228","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"su","name":"Sundanese","engineCode":"su","script":"Latn","iso6393":"sun","speakerCount":32400000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q34002","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"apd","name":"Sudanese Arabic","engineCode":"apd","script":"Arab","iso6393":"apd","speakerCount":31900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56573","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ary","name":"Moroccan Arabic","engineCode":"ary","script":"Arab","iso6393":"ary","speakerCount":27500000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56426","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ig","name":"Igbo","engineCode":"ig","script":"Latn","iso6393":"ibo","speakerCount":27000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33578","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"nqo","name":"N’Ko","engineCode":"nqo","script":"Nkoo","iso6393":"nqo","speakerCount":27000000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q18546266","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"uz","name":"Uzbek","engineCode":"uz","script":"Latn","iso6393":"uzb","speakerCount":27000000,"countedAs":"unspecified","estimateDate":"2015-01-01T00:00:00Z","wikidataId":"Q9264","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"uk","name":"Ukrainian","engineCode":"uk","script":"Cyrl","iso6393":"ukr","speakerCount":26900000,"countedAs":"first language","estimateDate":"2023-01-01T00:00:00Z","wikidataId":"Q8798","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"uzn","name":"Northern Uzbek","engineCode":"uz","script":"Latn","iso6393":"uzn","speakerCount":25100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q1066766","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"sd","name":"Sindhi","engineCode":"sd","script":"Arab","iso6393":"snd","speakerCount":24600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33997","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ro","name":"Romanian","engineCode":"ro","script":"Latn","iso6393":"ron","speakerCount":24300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q7913","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ff","name":"Fula","engineCode":"ff","script":"Latn","iso6393":"ful","speakerCount":24000000,"countedAs":"unspecified","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q33454","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"om","name":"Oromo","engineCode":"om","script":"Latn","iso6393":"orm","speakerCount":24000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q33864","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"tl","name":"Tagalog","engineCode":"fil","script":"Latn","iso6393":"tgl","speakerCount":23600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q34057","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"nl","name":"Dutch","engineCode":"nl","script":"Latn","iso6393":"nld","speakerCount":23100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q7411","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"az","name":"Azerbaijani","engineCode":"az","script":"Latn","iso6393":"aze","speakerCount":23000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q9292","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"aec","name":"Sa'idi Arabic","engineCode":"aec","script":"Arab","iso6393":"aec","speakerCount":22400000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56592","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"gan","name":"Gan Chinese","engineCode":"gan","script":"Hans","iso6393":"gan","speakerCount":22100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33475","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"awa","name":"Awadhi","engineCode":"awa","script":"Deva","iso6393":"awa","speakerCount":22000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q29579","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"am","name":"Amharic","engineCode":"am","script":"Ethi","iso6393":"amh","speakerCount":21900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q28244","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ku","name":"Kurdish language","engineCode":"ku","script":"Latn","iso6393":"kur","speakerCount":21000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q36368","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"pbu","name":"Northern Pashto","engineCode":"ps","script":"Arab","iso6393":"pbu","speakerCount":20900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q12642194","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"mag","name":"Magahi","engineCode":"mag","script":"Deva","iso6393":"mag","speakerCount":20700000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33728","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"th","name":"Thai","engineCode":"th","script":"Thai","iso6393":"tha","speakerCount":20700000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9217","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"skr","name":"Saraiki","engineCode":"skr","script":"Arab","iso6393":"skr","speakerCount":20009000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q33902","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ln","name":"Lingala","engineCode":"ln","script":"Latn","iso6393":"lin","speakerCount":20000000,"countedAs":"unspecified","estimateDate":"2020-01-01T00:00:00Z","wikidataId":"Q36217","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"hbs","name":"Serbo-Croatian","engineCode":"sr","script":"Latn","iso6393":"hbs","speakerCount":19000000,"countedAs":"first language","estimateDate":"2022-01-01T00:00:00Z","wikidataId":"Q9301","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"mg","name":"Malagasy","engineCode":"mg","script":"Latn","iso6393":"mlg","speakerCount":18000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q7930","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"tzm","name":"Central Atlas Tamazight","engineCode":"tzm","script":"Latn","iso6393":"tzm","speakerCount":17000000,"countedAs":"unspecified","estimateDate":"2025-01-01T00:00:00Z","wikidataId":"Q49741","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"km","name":"Khmer","engineCode":"km","script":"Khmr","iso6393":"khm","speakerCount":16600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9205","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"hne","name":"Chhattisgarhi","engineCode":"hne","script":"Deva","iso6393":"hne","speakerCount":16300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33158","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"so","name":"Somali","engineCode":"so","script":"Latn","iso6393":"som","speakerCount":16200000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q13275","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"swh","name":"Kiswahili","engineCode":"sw","script":"Latn","iso6393":"swh","speakerCount":16010110,"countedAs":"first language","estimateDate":"2010-01-01T00:00:00Z","wikidataId":"Q3197533","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"tk","name":"Turkmen","engineCode":"tk","script":"Latn","iso6393":"tuk","speakerCount":16000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q9267","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"za","name":"Zhuang","engineCode":"za","script":"Latn","iso6393":"zha","speakerCount":16000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q13216","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ceb","name":"Cebuano","engineCode":"ceb","script":"Latn","iso6393":"ceb","speakerCount":15900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33239","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ne","name":"Nepali","engineCode":"ne","script":"Deva","iso6393":"nep","speakerCount":15800000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33823","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"acm","name":"Iraqi Arabic","engineCode":"acm","script":"Arab","iso6393":"acm","speakerCount":15700000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56232","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"sw","name":"Swahili","engineCode":"sw","script":"Latn","iso6393":"swa","speakerCount":15437390,"countedAs":"unspecified","estimateDate":"2012-01-01T00:00:00Z","wikidataId":"Q7838","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"as","name":"Assamese","engineCode":"as","script":"Beng","iso6393":"asm","speakerCount":15300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q29401","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"si","name":"Sinhala","engineCode":"si","script":"Sinh","iso6393":"sin","speakerCount":15300000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q13267","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"tts","name":"Isan","engineCode":"tts","script":"Thai","iso6393":"tts","speakerCount":15000000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q33417","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"kr","name":"Kanuri","engineCode":"kr","script":"Latn","iso6393":"kau","speakerCount":15000000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q36094","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"mad","name":"Madurese","engineCode":"mad","script":"Latn","iso6393":"mad","speakerCount":15000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q36213","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"el","name":"Modern Greek","engineCode":"el","script":"Grek","iso6393":"ell","speakerCount":15000000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q36510","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"kmr","name":"Kurmanji","engineCode":"ku","script":"Latn","iso6393":"kmr","speakerCount":14600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q36163","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"acw","name":"Hijazi Saudi","engineCode":"acw","script":"Arab","iso6393":"acw","speakerCount":14500000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56608","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"fuv","name":"Nigerian Fulfulde","engineCode":"fuv","script":"Latn","iso6393":"fuv","speakerCount":14500000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q36129","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"bar","name":"Bavarian","engineCode":"bar","script":"Latn","iso6393":"bar","speakerCount":14100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q29540","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"bgc","name":"Haryanvi","engineCode":"bgc","script":"Deva","iso6393":"bgc","speakerCount":14000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q33410","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"mwr","name":"Marwari","engineCode":"mwr","script":"Deva","iso6393":"mwr","speakerCount":14000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q56312","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"tg","name":"Tajik","engineCode":"tg","script":"Cyrl","iso6393":"tgk","speakerCount":14000000,"countedAs":"unspecified","estimateDate":"2018-01-01T00:00:00Z","wikidataId":"Q9260","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"azb","name":"South Azerbaijani","engineCode":"azb","script":"Arab","iso6393":"azb","speakerCount":13800000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q3449805","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ctg","name":"Chittagonian","engineCode":"ctg","script":"Beng","iso6393":"ctg","speakerCount":13000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33173","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"qu","name":"Quechua","engineCode":"qu","script":"Latn","iso6393":"que","speakerCount":13000000,"countedAs":"unspecified","estimateDate":null,"wikidataId":"Q5218","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ts","name":"Tsonga","engineCode":"ts","script":"Latn","iso6393":"tso","speakerCount":13000000,"countedAs":"first language","estimateDate":"2011-01-01T00:00:00Z","wikidataId":"Q34327","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"kk","name":"Kazakh","engineCode":"kk","script":"Cyrl","iso6393":"kaz","speakerCount":12900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9252","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"hu","name":"Hungarian","engineCode":"hu","script":"Latn","iso6393":"hun","speakerCount":12600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9067","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"rw","name":"Kinyarwanda","engineCode":"rw","script":"Latn","iso6393":"kin","speakerCount":12100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33573","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"zu","name":"Zulu","engineCode":"zu","script":"Latn","iso6393":"zul","speakerCount":12100000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q10179","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ny","name":"Chewa","engineCode":"ny","script":"Latn","iso6393":"nya","speakerCount":12000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q33273","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"syl","name":"Sylheti","engineCode":"syl","script":"Beng","iso6393":"syl","speakerCount":12000000,"countedAs":"first language","estimateDate":"2020-01-01T00:00:00Z","wikidataId":"Q2044560","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ajp","name":"South Levantine Arabic","engineCode":"apc","script":"Arab","iso6393":"ajp","speakerCount":11600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q55633582","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"aeb","name":"Tunisian Arabic","engineCode":"aeb","script":"Arab","iso6393":"aeb","speakerCount":11600000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56240","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ayn","name":"Sanʽani Arabic","engineCode":"ayn","script":"Arab","iso6393":"ayn","speakerCount":11400000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q56578","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"ak","name":"Akan","engineCode":"ak","script":"Latn","iso6393":"aka","speakerCount":11000000,"countedAs":"first language","estimateDate":"2007-01-01T00:00:00Z","wikidataId":"Q28026","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"mnp","name":"Northern Min","engineCode":"mnp","script":"Latn","iso6393":"mnp","speakerCount":11000000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q36457","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"yi","name":"Yiddish","engineCode":"yi","script":"Hebr","iso6393":"yid","speakerCount":11000000,"countedAs":"unspecified","estimateDate":"1910-01-01T00:00:00Z","wikidataId":"Q8641","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"pbt","name":"Southern Pashto","engineCode":"pbt","script":"Arab","iso6393":"pbt","speakerCount":10900000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q16112855","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"rn","name":"Kirundi","engineCode":"rn","script":"Latn","iso6393":"run","speakerCount":10800000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q33583","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
        {"tag":"cs","name":"Czech","engineCode":"cs","script":"Latn","iso6393":"ces","speakerCount":10700000,"countedAs":"first language","estimateDate":"2019-01-01T00:00:00Z","wikidataId":"Q9056","fixedCopyMapping":"unsupported","translationPath":[],"fallbackLanguage":null},
    ];
    const LANGUAGE_BY_TAG = new Map(LANGUAGE_CATALOG.map(language => [language.tag, language]));
    const UNAVAILABLE_FIXED_COPY_TAGS = new Set(['kr', 'mad', 'mnp', 'nqo', 'tzm', 'za']);
    const TARGET_LANGUAGE_OPTIONS = LANGUAGE_CATALOG.map(({tag, name}) => [tag, name, UNAVAILABLE_FIXED_COPY_TAGS.has(tag)]);
    const UI_BUNDLES = {
        en: {
            suiteTitle: 'Marte Suite', marteSettings: 'Marte settings', deimosSettings: 'Deimos translation settings', phobosSettings: 'Phobos settings', toggleTheme: 'Toggle Phobos light / dark',
            openSettings: 'Open Deimos translation settings',
            translatePage: 'Translate this page',
            restoreOriginal: 'Restore original',
            providerHint: 'Optional local loopback engine (LibreTranslate, Argos, OPUS-MT, LTEngine, Apertium, Geranslator).'
        },
        es: {
            suiteTitle: 'Suite Marte', marteSettings: 'Ajustes de Marte', deimosSettings: 'Ajustes de traducción de Deimos', phobosSettings: 'Ajustes de Phobos', toggleTheme: 'Cambiar tema claro / oscuro de Phobos',
            openSettings: 'Abrir ajustes de traducción de Deimos',
            translatePage: 'Traducir esta página',
            restoreOriginal: 'Restaurar original',
            providerHint: 'Motor local opcional en 127.0.0.1 (LibreTranslate, Argos, OPUS-MT, LTEngine, Apertium, Geranslator).'
        },
        fr: {
            suiteTitle: 'Suite Marte', marteSettings: 'Réglages de Marte', deimosSettings: 'Réglages de traduction Deimos', phobosSettings: 'Réglages de Phobos', toggleTheme: 'Changer le thème clair / sombre de Phobos',
            openSettings: 'Ouvrir les réglages de traduction Deimos',
            translatePage: 'Traduire cette page',
            restoreOriginal: 'Restaurer l’original',
            providerHint: 'Moteur local optionnel sur 127.0.0.1 (LibreTranslate, Argos, OPUS-MT, LTEngine, Apertium, Geranslator).'
        },
        de: {
            suiteTitle: 'Marte Suite', marteSettings: 'Marte-Einstellungen', deimosSettings: 'Deimos-Übersetzungseinstellungen', phobosSettings: 'Phobos-Einstellungen', toggleTheme: 'Phobos helles / dunkles Design umschalten',
            openSettings: 'Deimos-Übersetzungseinstellungen öffnen',
            translatePage: 'Diese Seite übersetzen',
            restoreOriginal: 'Original wiederherstellen',
            providerHint: 'Optionaler lokaler Loopback-Dienst (LibreTranslate, Argos, OPUS-MT, LTEngine, Apertium, Geranslator).'
        },
        ja: {
            suiteTitle: 'Marte スイート', marteSettings: 'Marte の設定', deimosSettings: 'Deimos 翻訳設定', phobosSettings: 'Phobos の設定', toggleTheme: 'Phobos のライト / ダーク切替',
            openSettings: 'Deimos 翻訳設定を開く',
            translatePage: 'このページを翻訳',
            restoreOriginal: '原文に戻す',
            providerHint: '任意のローカル翻訳バックエンド（127.0.0.1 経由）。'
        },
        ar: {
            suiteTitle: 'حزمة مارتي', marteSettings: 'إعدادات مارتي', deimosSettings: 'إعدادات ترجمة ديموس', phobosSettings: 'إعدادات فوبوس', toggleTheme: 'تبديل سمة فوبوس الفاتحة / الداكنة',
            openSettings: 'فتح إعدادات ترجمة ديموس',
            translatePage: 'ترجم هذه الصفحة',
            restoreOriginal: 'استعادة النص الأصلي',
            providerHint: 'محرك محلي اختياري عبر 127.0.0.1.'
        },
        he: {
            suiteTitle: 'ערכת מארטה', marteSettings: 'הגדרות מארטה', deimosSettings: 'הגדרות תרגום דימוס', phobosSettings: 'הגדרות פובוס', toggleTheme: 'החלפת ערכת פובוס לבהירה / כהה',
            openSettings: 'פתח הגדרות תרגום של דימוס',
            translatePage: 'תרגם את הדף הזה',
            restoreOriginal: 'שחזר מקור',
            providerHint: 'מנוע מקומי אופציונלי דרך 127.0.0.1.'
        }
    };

    const MACHINE_UI_DATA_REVISION = 'ac040e116c1070e073b82f3034feb2ddac37c4084f69174b776c02cf45c9bc25';
    const MACHINE_UI_DATA_BASE = 'https://raw.githubusercontent.com/00face/beneficial-mimicry/' + MACHINE_UI_DATA_REVISION + '/itch.io/deimos-ui/v1/';
    const ORIGINAL_PAGE_LANG = String(document.documentElement?.lang || '');
    let MACHINE_UI_DICTIONARIES = {};
    const MACHINE_UI_SOURCE_INDEX = new Map();
    const SITE_UI_TEXT_SELECTOR = 'a,button,label,summary,th,h1,h2,h3,[role="button"],.button';
    const MACHINE_UI_ATTRIBUTE_NAMES = ['aria-label', 'title', 'placeholder'];
    const originalTextMap = new WeakMap();
    const translatedTextMap = new WeakMap();
    const originalAttributeMap = new WeakMap();
    const translatedAttributeElements = new Set();
    const translatedNodes = new Set();
    const bundledTranslatedNodes = new Set();
    const liveTranslatedNodes = new Set();
    const translationCache = new Map();
    const providerCooldowns = new Map();
    const MAX_TRANSLATION_CACHE_ENTRIES = 1000;
    let prefs = {...DEFAULT_PREFS};
    let drawerOpen = false;
    let isTranslated = false;
    let translationStatus = null;
    let translationRun = Promise.resolve();
    let translationActive = false;
    let translationGeneration = 0;
    let targetCapabilitySupported = null;
    let targetCapabilityCode = null;
    let machineUiLoadError = '';

    function logDeimos(message) {
        if (typeof console === 'object' && console && typeof console.info === 'function') {
            console.info('[Deimos] ' + String(message));
        }
    }

    function el(tag, attrs, ...children) {
        const node = document.createElement(tag);
        if (attrs) {
            for (const [k, v] of Object.entries(attrs)) {
                if (v === undefined || v === null || v === false) continue;
                if (k === 'className') node.className = v;
                else if (k === 'textContent') node.textContent = v;
                else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
                else if (v === true) node.setAttribute(k, '');
                else node.setAttribute(k, String(v));
            }
        }
        for (const c of children) {
            if (c !== undefined && c !== null && c !== false) node.append(c);
        }
        return node;
    }

    function strikeThroughLabel(label) {
        return Array.from(String(label), character => /\s/.test(character) ? character : `${character}\u0336`).join('');
    }

    function bundleFor(locale) {
        const base = String(locale || 'en').toLowerCase().split('-')[0];
        const catalogLanguage = LANGUAGE_BY_TAG.get(base);
        const languageTag = catalogLanguage?.tag || base;
        const machine = MACHINE_UI_DICTIONARIES[languageTag]?.messages || {};
        const manual = UI_BUNDLES[base] || UI_BUNDLES[catalogLanguage?.engineCode] || {};
        return {
            suiteTitle: machine['companion.suite_title'] || UI_BUNDLES.en.suiteTitle,
            marteSettings: machine['companion.marte_settings'] || UI_BUNDLES.en.marteSettings,
            deimosSettings: machine['companion.deimos_settings'] || UI_BUNDLES.en.deimosSettings,
            phobosSettings: machine['companion.phobos_settings'] || UI_BUNDLES.en.phobosSettings,
            toggleTheme: machine['companion.toggle_theme'] || UI_BUNDLES.en.toggleTheme,
            openSettings: machine['companion.open_settings'] || UI_BUNDLES.en.openSettings,
            translatePage: machine['companion.translate_page'] || UI_BUNDLES.en.translatePage,
            restoreOriginal: machine['companion.restore_original'] || UI_BUNDLES.en.restoreOriginal,
            providerHint: machine['companion.provider_hint'] || UI_BUNDLES.en.providerHint,
            ...manual
        };
    }

    function targetAliases(locale) {
        const base = String(locale || 'en').toLowerCase().split('-')[0];
        const language = LANGUAGE_BY_TAG.get(base);
        return new Set([base, language?.iso6393, language?.engineCode]
            .filter(Boolean).map(code => code.toLowerCase()));
    }

    function machineDictionaryFor(locale) {
        const base = String(locale || 'en').toLowerCase().split('-')[0];
        return MACHINE_UI_DICTIONARIES[base] || null;
    }

    function machineTranslationNotice(locale) {
        if (machineUiLoadError) return machineUiLoadError;
        const entry = machineDictionaryFor(locale);
        const language = LANGUAGE_BY_TAG.get(String(locale || 'en').toLowerCase().split('-')[0]);
        const name = language?.name || locale;
        if (entry?.mapping === 'unsupported') {
            return 'Fixed interface labels remain in English for ' + name + '; no quality-approved Apertium path is available.';
        }
        if (entry?.mapping === 'related-language fallback') {
            return 'Fixed interface labels for ' + name + ' were translated through related language ' + String(entry.fallbackLanguage || '') + ' with Apertium; wording may differ.';
        }
        if (entry?.mapping === 'direct') {
            return 'Fixed interface labels for ' + name + ' were translated with Apertium and may be inaccurate.';
        }
        return '';
    }

    async function loadMachineUiDictionaries() {
        const locale = String(prefs.targetLang || 'en').toLowerCase().split('-')[0];
        if (!MACHINE_UI_DICTIONARIES.en) MACHINE_UI_DICTIONARIES.en = await fetchMachineUiDictionary('source.en.json');
        const dictionaries = MACHINE_UI_DICTIONARIES;
        const sourceMessages = dictionaries.en?.messages;
        if (!sourceMessages || typeof sourceMessages !== 'object') throw new Error('English source dictionary is missing');
        const sourceIds = Object.keys(sourceMessages);
        const dictionary = locale === 'en' ? dictionaries.en : dictionaries[locale] || await fetchMachineUiDictionary(locale + '.json');
        if (!dictionary?.messages || Object.keys(dictionary.messages).length !== sourceIds.length ||
            sourceIds.some(id => typeof dictionary.messages[id] !== 'string' || !dictionary.messages[id].trim())) {
            throw new Error('incomplete interface dictionary for ' + locale);
        }
        if (locale !== 'en' && sourceIds.every(id => dictionary.messages[id] === sourceMessages[id])) {
            throw new Error('interface dictionary is an English fallback for ' + locale);
        }
        if (locale !== 'en') dictionaries[locale] = dictionary;
        for (const [id, text] of Object.entries(sourceMessages)) MACHINE_UI_SOURCE_INDEX.set(text, id);
    }

    async function fetchMachineUiDictionary(fileName) {
        if (!/^(?:source\.en|[a-z]{2,3})\.json$/.test(fileName)) throw new Error('invalid interface dictionary name');
        const url = MACHINE_UI_DATA_BASE + fileName;
        const response = await gmPublicDataRequest(url);
        if (response.status !== 200 || typeof response.responseText !== 'string' || response.responseText.length > 262144) {
            throw new Error('interface dictionary response is unavailable or too large');
        }
        const data = JSON.parse(response.responseText);
        const expectedTag = fileName === 'source.en.json' ? 'en' : fileName.slice(0, -5);
        if (data?.schemaVersion !== 1 || data.language !== expectedTag || data.sourceLanguage && data.sourceLanguage !== 'en' ||
            !['source', 'direct', 'related-language fallback', 'unsupported'].includes(data.mapping) ||
            !data.messages || typeof data.messages !== 'object' || Array.isArray(data.messages)) {
            throw new Error('interface dictionary metadata is invalid for ' + expectedTag);
        }
        const language = LANGUAGE_BY_TAG.get(expectedTag);
        if (!language || data.mapping !== language.fixedCopyMapping || data.fallbackLanguage !== language.fallbackLanguage ||
            JSON.stringify(data.translationPath) !== JSON.stringify(language.translationPath)) {
            throw new Error('interface dictionary mapping does not match the language catalog');
        }
        if (expectedTag === 'en' && data.mapping !== 'source') throw new Error('English interface dictionary is not marked as source copy');
        if (expectedTag !== 'en' && !hasTranslationProvenance(data.provenance)) {
            throw new Error('interface dictionary translation provenance is incomplete for ' + expectedTag);
        }
        return data;
    }

    function hasTranslationProvenance(provenance) {
        if (provenance?.generator === 'Codex') {
            return !provenance.engine && !provenance.packages && !provenance.translationLicense &&
                Array.isArray(provenance.route) &&
                /^[a-f0-9]{64}$/.test(String(provenance.sourceSha256 || '')) &&
                provenance.review && provenance.review.status && provenance.review.disposition &&
                provenance.review.nativeSpeakerReview === false;
        }
        return Boolean(provenance && provenance.engine && provenance.engine.name && provenance.engine.version &&
            Array.isArray(provenance.packages) && provenance.packages.length > 0 &&
            provenance.packages.every(pkg => pkg && pkg.name && pkg.version && pkg.license) &&
            provenance.translationLicense &&
            Array.isArray(provenance.route) && provenance.route.length > 0 &&
            /^[a-f0-9]{64}$/.test(String(provenance.sourceSha256 || '')) &&
            provenance.review && provenance.review.status &&
            typeof provenance.review.nativeSpeakerReview === 'boolean');
    }

    function gmPublicDataRequest(url) {
        return new Promise((resolve, reject) => {
            const target = new URL(String(url || ''));
            if (target.protocol !== 'https:' || target.hostname !== 'raw.githubusercontent.com' ||
                !target.pathname.startsWith('/00face/beneficial-mimicry/' + MACHINE_UI_DATA_REVISION + '/itch.io/deimos-ui/v1/')) {
                reject(new Error('Interface dictionaries are restricted to the pinned public archive'));
                return;
            }
            const opts = {
                method: 'GET', url: target.href, anonymous: true, redirect: 'error', timeout: 15000,
                headers: {Accept: 'application/json'},
                onload: acceptResponse,
                onerror: error => reject(error || new Error('Interface dictionary request failed')),
                ontimeout: () => reject(new Error('Interface dictionary request timed out'))
            };
            function acceptResponse(response) {
                    try {
                        if (response.finalUrl) {
                            const finalUrl = new URL(response.finalUrl);
                            if (finalUrl.origin !== target.origin || finalUrl.pathname !== target.pathname) throw new Error('Interface dictionary request redirected outside the pinned archive');
                        }
                        resolve(response);
                    } catch (error) { reject(error); }
            }
            if (typeof GM_xmlhttpRequest === 'function') GM_xmlhttpRequest(opts);
            else if (globalThis.GM && typeof GM.xmlHttpRequest === 'function') {
                const request = GM.xmlHttpRequest(opts);
                if (request && typeof request.then === 'function') request.then(acceptResponse, reject);
            }
            else reject(new Error('GM_xmlhttpRequest unavailable'));
        });
    }

    function recordMachineAttribute(element, name, value) {
        let records = originalAttributeMap.get(element);
        if (!records) {
            records = new Map();
            originalAttributeMap.set(element, records);
        }
        const previous = records.get(name);
        records.set(name, {
            original: previous ? previous.original : element.getAttribute(name),
            translated: value
        });
        translatedAttributeElements.add(element);
        element.setAttribute(name, value);
    }

    function markMachineTranslated(element) {
        recordMachineAttribute(element, 'data-deimos-machine-translated', 'true');
    }

    function restoreInterfaceAttributes() {
        for (const element of [...translatedAttributeElements]) {
            const records = originalAttributeMap.get(element);
            if (element.isConnected && records) {
                for (const [name, record] of records) {
                    if (element.getAttribute(name) !== record.translated) continue;
                    if (record.original === null) element.removeAttribute(name);
                    else element.setAttribute(name, record.original);
                }
            }
            translatedAttributeElements.delete(element);
            originalAttributeMap.delete(element);
        }
    }

    function restoreTrackedTextNodes(nodes) {
        for (const node of [...nodes]) {
            const original = originalTextMap.get(node);
            if (node.isConnected && typeof original === 'string' && node.nodeValue === translatedTextMap.get(node)) {
                node.nodeValue = original;
            }
            nodes.delete(node);
            translatedNodes.delete(node);
            translatedTextMap.delete(node);
            originalTextMap.delete(node);
        }
    }

    function restoreBundledInterface() {
        restoreTrackedTextNodes(bundledTranslatedNodes);
        restoreInterfaceAttributes();
        isTranslated = liveTranslatedNodes.size > 0;
    }

    function restoreLivePageTranslations() {
        restoreTrackedTextNodes(liveTranslatedNodes);
        isTranslated = liveTranslatedNodes.size > 0;
    }

    function restoreAllPageTranslations() {
        restoreLivePageTranslations();
        restoreBundledInterface();
    }

    function localizeSiteInterface(root = document.body) {
        const entry = machineDictionaryFor(prefs.targetLang);
        const messages = entry?.messages;
        if (!root || !messages || entry.mapping === 'unsupported') return {count: 0, mapping: entry?.mapping || 'missing'};
        const excluded = '#deimos-settings-host,#deimos-language-control,#deimos-translation-live-status,#phobos-launcher-host,#phobos-settings-host,#phobos-jam-wheel,#phobos-top-jams-rss,#phobos-bottom-rss-ticker,#phobos-account-settings-section,#marte-panel,#marte-modal-overlay,#marte-suite-menu,[aria-hidden="true"]';
        const isExcluded = element => Boolean(element.closest && element.closest(excluded));
        const allowedAttributes = [...MACHINE_UI_ATTRIBUTE_NAMES, 'value'];
        let count = 0;
        const elements = [];
        if (root.nodeType === Node.ELEMENT_NODE && root.matches?.('[title],[aria-label],[placeholder],input[type="submit"],input[type="button"],input[type="reset"]')) elements.push(root);
        if (root.querySelectorAll) elements.push(...root.querySelectorAll('[title],[aria-label],[placeholder],input[type="submit"],input[type="button"],input[type="reset"]'));
        for (const element of elements) {
            if (isExcluded(element)) continue;
            for (const attribute of allowedAttributes) {
                if (attribute === 'value' && !element.matches('input[type="submit"],input[type="button"],input[type="reset"]')) continue;
                const source = element.getAttribute(attribute);
                const id = source === null ? null : MACHINE_UI_SOURCE_INDEX.get(source.trim());
                const translated = id ? messages[id] : null;
                if (!translated || translated === source?.trim()) continue;
                recordMachineAttribute(element, attribute, translated);
                markMachineTranslated(element);
                count++;
            }
        }

        const applyToNode = node => {
            const parent = node.parentElement;
            if (!parent || isExcluded(parent) || !parent.closest(SITE_UI_TEXT_SELECTOR)) return;
            const original = originalTextMap.has(node) ? originalTextMap.get(node) : node.nodeValue;
            const source = String(original || '').trim();
            const id = MACHINE_UI_SOURCE_INDEX.get(source);
            const translated = id ? messages[id] : null;
            if (!translated || translated === source) return;
            if (!originalTextMap.has(node)) originalTextMap.set(node, node.nodeValue);
            const raw = String(originalTextMap.get(node) || '');
            const leading = raw.match(/^\s*/)?.[0] || '';
            const trailing = raw.match(/\s*$/)?.[0] || '';
            const replacement = leading + translated + trailing;
            node.nodeValue = replacement;
            translatedTextMap.set(node, replacement);
            translatedNodes.add(node);
            bundledTranslatedNodes.add(node);
            markMachineTranslated(parent.closest(SITE_UI_TEXT_SELECTOR));
            count++;
        };
        if (root.nodeType === Node.TEXT_NODE) applyToNode(root);
        else if (document.createTreeWalker) {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) applyToNode(walker.currentNode);
        }
        if (count) isTranslated = true;
        return {count, mapping: entry.mapping};
    }

    async function gmGet(key, fallback) {
        if (typeof GM_getValue === 'function') return await GM_getValue(key, fallback);
        if (globalThis.GM && typeof GM.getValue === 'function') return await GM.getValue(key, fallback);
        return fallback;
    }

    async function gmSet(key, value) {
        if (typeof GM_setValue === 'function') return await GM_setValue(key, value);
        if (globalThis.GM && typeof GM.setValue === 'function') return await GM.setValue(key, value);
    }

    function gmRequest(details) {
        return new Promise((resolve, reject) => {
            const target = new URL(String(details.url || ''));
            if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1') {
                reject(new Error('Translation requests are restricted to the local loopback bridge'));
                return;
            }
            const opts = {
                ...details,
                redirect: 'error',
                onload: res => {
                    try {
                        if (res.finalUrl) {
                            const finalUrl = new URL(res.finalUrl);
                            if (finalUrl.origin !== target.origin || finalUrl.pathname !== target.pathname) throw new Error('Loopback request redirected outside the configured endpoint');
                        }
                        resolve(res);
                    } catch (error) { reject(error); }
                },
                onerror: err => reject(err || new Error('Loopback translation failed')),
                ontimeout: () => reject(new Error('Loopback translation timed out'))
            };
            if (typeof GM_xmlhttpRequest === 'function') GM_xmlhttpRequest(opts);
            else if (globalThis.GM && typeof GM.xmlHttpRequest === 'function') GM.xmlHttpRequest(opts).then(resolve, reject);
            else reject(new Error('GM_xmlhttpRequest unavailable'));
        });
    }

    function isLoopbackEndpoint(raw) {
        try {
            const u = new URL(String(raw || ''));
            return u.protocol === 'http:' && u.hostname === '127.0.0.1' && !u.username && !u.password && !u.hash;
        } catch (_e) {
            return false;
        }
    }

    function sanitizePrefs(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const locale = String(src.targetLang || src.locale || 'en').slice(0, 12);
        const targetLang = locale;
        const direction = 'auto';
        const provider = VALID_PROVIDERS.has(src.provider) ? src.provider : DEFAULT_PREFS.provider;
        const endpoint = isLoopbackEndpoint(src.endpoint) ? String(src.endpoint) : DEFAULT_PREFS.endpoint;
        return {
            locale,
            targetLang,
            direction,
            engineEnabled: Boolean(src.engineEnabled),
            provider,
            disabledProviders: Array.isArray(src.disabledProviders) ? [...new Set(src.disabledProviders.filter(p => DISABLEABLE_PROVIDERS.has(p)))] : [],
            endpoint,
            // Accept the earlier preference name without changing its stored meaning.
            translatePages: src.translatePages !== false && src.translateGamePages !== false,
            autoTranslatePages: src.autoTranslatePages === true
        };
    }

    function applyScriptDirection() {
        const root = document.documentElement;
        if (!root) return;
        const baseLocale = String((prefs.direction === 'auto' ? prefs.targetLang : prefs.locale) || 'en').toLowerCase().split('-')[0];
        const language = LANGUAGE_BY_TAG.get(baseLocale);
        root.setAttribute('lang', prefs.targetLang);
        root.setAttribute('data-deimos-locale', prefs.targetLang);
        if (prefs.direction === 'vertical-rl' || prefs.direction === 'vertical-lr') {
            root.setAttribute('data-deimos-writing', prefs.direction);
        } else {
            root.removeAttribute('data-deimos-writing');
            const dir = prefs.direction === 'auto' ? (RTL_SCRIPTS.has(language?.script) ? 'rtl' : 'ltr') : prefs.direction;
            root.setAttribute('dir', dir);
        }
    }

    function localizeCompanionLabels() {
        const strings = bundleFor(prefs.targetLang);
        const launcher = document.querySelector('#phobos-launcher-host button');
        if (launcher) launcher.setAttribute('title', strings.openSettings);
        const live = document.getElementById('phobos-sr-announcer');
        if (live && !live.textContent) {
            live.setAttribute('lang', prefs.locale);
        }
        const menu = document.getElementById('marte-suite-menu');
        if (menu) {
            const keys = ['suiteTitle', 'marteSettings', 'deimosSettings', 'phobosSettings', 'toggleTheme'];
            menu.querySelectorAll('[data-deimos-label]').forEach((node, index) => {
                const value = strings[keys[index]];
                if (value && node.textContent !== value) node.textContent = value;
            });
        }
    }

    let headerTargetSelect = null;
    let headerTranslationStatus = null;
    function installHeaderLanguageSelector() {
        if (document.getElementById('deimos-language-control')) return;
        const host = el('span', {id: 'deimos-language-control'});
        const shadow = host.attachShadow({mode: 'closed'});
        shadow.append(el('style', {textContent: ':host{all:initial;display:inline-flex;align-items:center;gap:4px;margin-inline-end:6px;vertical-align:middle;font:12px system-ui,sans-serif}select{min-height:28px;max-width:130px;padding:3px 6px;border:1px solid #888;border-radius:5px;background:#fff;color:#222;font:inherit}select option:disabled{color:#888;text-decoration:line-through}span{font-size:11px}select:focus-visible{outline:3px solid #2563eb;outline-offset:2px}'}));
        const knownTarget = TARGET_LANGUAGE_OPTIONS.some(([code]) => code === prefs.targetLang.toLowerCase());
        headerTargetSelect = el('select', {'aria-label': 'Translate page into', title: 'Translate page into'},
            ...(!knownTarget ? [el('option', {value: prefs.targetLang, textContent: prefs.targetLang + ' (custom)'})] : []),
            ...TARGET_LANGUAGE_OPTIONS.map(([code, label, unavailable]) => el('option', {
                value: code,
                textContent: unavailable ? `${strikeThroughLabel(label)} — unavailable` : label,
                'aria-label': unavailable ? `${label} — unavailable` : undefined,
                disabled: unavailable,
                style: unavailable ? {color: '#888', textDecoration: 'line-through'} : undefined
            }))
        );
        headerTargetSelect.value = prefs.targetLang;
        headerTranslationStatus = el('span', {
            id: 'deimos-translation-live-status',
            'aria-live': 'polite', 'aria-atomic': 'true', role: 'status',
            hidden: true,
            style: {display: 'block', margin: '4px auto', maxWidth: '70rem', padding: '4px 10px', color: 'CanvasText', backgroundColor: 'Canvas', border: '1px solid currentColor', borderRadius: '4px', font: '12px/1.4 system-ui,sans-serif'}
        });
        headerTargetSelect.addEventListener('change', async () => {
            const targetLang = headerTargetSelect.value;
            headerTranslationStatus.hidden = false;
            translationGeneration++;
            restoreLivePageTranslations();
            restoreBundledInterface();
            targetCapabilitySupported = null;
            targetCapabilityCode = null;
            prefs = sanitizePrefs({...prefs, locale: targetLang, targetLang, direction: 'auto', engineEnabled: true, provider: 'auto', autoTranslatePages: true});
            await gmSet(PREFS_KEY, JSON.stringify(prefs));
            applyScriptDirection();
            localizeCompanionLabels();
            machineUiLoadError = '';
            headerTranslationStatus.textContent = 'Loading fixed interface labels…';
            try {
                await loadMachineUiDictionaries();
            } catch (error) {
                machineUiLoadError = 'Fixed interface labels could not be loaded: ' + String(error && error.message || 'archive request failed') + '.';
                logDeimos(machineUiLoadError);
            }
            localizeSiteInterface(document.body);
            const notice = machineTranslationNotice(targetLang);
            const targetCode = LANGUAGE_BY_TAG.get(targetLang.toLowerCase())?.engineCode || targetLang;
            const pageBase = ORIGINAL_PAGE_LANG.toLowerCase().split('-')[0];
            const pageCode = LANGUAGE_BY_TAG.get(pageBase)?.engineCode || pageBase;
            if (ORIGINAL_PAGE_LANG && targetCode.toLowerCase() === pageCode.toLowerCase()) {
                headerTranslationStatus.textContent = 'Target language matches the page language (' + targetCode + '). Pick a different language.';
                return;
            }
            headerTranslationStatus.textContent = [notice, 'Translating page text…'].filter(Boolean).join(' ');
            await translatePageBlocks(document.body, false, true);
        });
        const bell = document.querySelector('a[href*="/notifications"], .notification_count, .header_notifications, [aria-label*="notification" i]');
        const header = document.querySelector('.header_buttons, .header_widget, .primary_header, header');
        const siteHeader = document.querySelector('.header_widget, header, .primary_header');
        if (bell?.parentNode) bell.parentNode.insertBefore(host, bell);
        else if (header) header.prepend(host);
        else document.documentElement.append(host);
        if (siteHeader?.parentNode) siteHeader.insertAdjacentElement('afterend', headerTranslationStatus);
        else (document.body || document.documentElement).prepend(headerTranslationStatus);
        shadow.append(headerTargetSelect);
    }

    async function checkTargetCapability(targetLang) {
        if (!prefs.engineEnabled || !isLoopbackEndpoint(prefs.endpoint)) {
            targetCapabilitySupported = false;
            targetCapabilityCode = null;
            return {supported: false, message: 'Select a target after configuring the local engine in Deimos settings.'};
        }
        try {
            const endpoint = new URL(prefs.endpoint);
            endpoint.pathname = endpoint.pathname.replace(/\/[^/]*$/, '/languages');
            endpoint.search = '';
            const response = await gmRequest({method: 'GET', url: endpoint.href, timeout: 5000, anonymous: true});
            if (response.status < 200 || response.status >= 300) throw new Error('HTTP ' + String(response.status || 'error'));
            if (typeof response.responseText !== 'string' || response.responseText.length > 16000) throw new Error('response exceeded 16 KB');
            const languages = JSON.parse(response.responseText || 'null');
            if (!Array.isArray(languages)) throw new Error('unexpected language-list format');
            const aliases = targetAliases(targetLang);
            const available = languages.some(language => language &&
                aliases.has(String(language.code || '').toLowerCase()));
            const advertisedTargets = languages.flatMap(language =>
                language && Array.isArray(language.targets) ? language.targets : []);
            const targetCode = advertisedTargets
                .map(code => String(code || '').toLowerCase())
                .find(code => aliases.has(code));
            const pairAvailable = Boolean(targetCode);
            if (!available || !pairAvailable) {
                targetCapabilitySupported = false;
                targetCapabilityCode = null;
                return {supported: false, message: 'The configured local engine does not report support for ' + targetLang + '. Bundled interface text remains available.'};
            }
            targetCapabilitySupported = true;
            targetCapabilityCode = targetCode;
            return {supported: true, message: 'Supported by the configured local engine.'};
        } catch (error) {
            targetCapabilitySupported = false;
            targetCapabilityCode = null;
            return {supported: false, message: 'Local language capabilities are unavailable: ' + String(error && error.message || 'request failed') + '. Bundled interface text remains available.'};
        }
    }

    function getPageTextTargets(root = document.body) {
        if (!root || !document.createTreeWalker) return [];
        const isEligible = node => {
            const text = (node.nodeValue || '').trim();
            const parent = node.parentElement;
            return Boolean(text && text.length <= 1200 && parent && !parent.closest('script,style,noscript,textarea,input,select,option,button,[contenteditable="true"],[data-deimos-machine-translated="true"],#deimos-settings-host,#deimos-language-control,#deimos-translation-live-status,#phobos-launcher-host,#phobos-settings-host,#phobos-jam-wheel,#phobos-top-jams-rss,#phobos-bottom-rss-ticker,#phobos-account-settings-section,#marte-panel,#marte-modal-overlay,#marte-suite-menu,[aria-hidden="true"]'));
        };
        if (root.nodeType === Node.TEXT_NODE) return isEligible(root) ? [root] : [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                return isEligible(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
            }
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        return nodes;
    }

    async function translateViaLoopback(text, adapter = prefs.provider) {
        if (!prefs.engineEnabled || !isLoopbackEndpoint(prefs.endpoint)) return null;
        const engineTarget = targetCapabilityCode || LANGUAGE_BY_TAG.get(prefs.targetLang.toLowerCase())?.engineCode || prefs.targetLang;
        const key = adapter + '|' + engineTarget + '|' + text;
        if (translationCache.has(key)) return translationCache.get(key);
        const res = await gmRequest({
            method: 'POST',
            url: prefs.endpoint,
            headers: {'Content-Type': 'application/json'},
            data: JSON.stringify({
                q: text,
                source: 'auto',
                target: engineTarget,
                provider: adapter,
                format: 'text'
            }),
            timeout: 8000,
            anonymous: true
        });
        if (res.finalUrl) {
            const finalUrl = new URL(res.finalUrl);
            const endpoint = new URL(prefs.endpoint);
            if (finalUrl.origin !== endpoint.origin || finalUrl.pathname !== endpoint.pathname) throw new Error('Loopback request redirected outside the configured endpoint');
        }
        if (res.status < 200 || res.status >= 300) throw new Error('Loopback engine returned HTTP ' + String(res.status || 'error'));
        if (typeof res.responseText !== 'string' || res.responseText.length > 16000) throw new Error('Loopback engine response exceeded 16 KB');
        const payload = JSON.parse(res.responseText || '{}');
        const translated = typeof payload.translatedText === 'string' && payload.translatedText.length <= 4800 ? payload.translatedText : null;
        if (translated) {
            if (translationCache.size >= MAX_TRANSLATION_CACHE_ENTRIES) {
                translationCache.delete(translationCache.keys().next().value);
            }
            translationCache.set(key, translated);
        }
        return translated;
    }

    async function detectedSourceLanguage() {
        const pageLang = ORIGINAL_PAGE_LANG.trim();
        if (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(pageLang)) return pageLang.toLowerCase().split('-')[0];
        try {
            if (typeof LanguageDetector !== 'undefined' && LanguageDetector.availability && LanguageDetector.create) {
                const availability = await LanguageDetector.availability();
                if (availability === 'available' || availability === 'downloadable' || availability === 'downloading') {
                    const detector = await LanguageDetector.create();
                    const result = await detector.detect((document.body?.innerText || '').slice(0, 2000));
                    await detector.destroy?.();
                    if (result?.[0]?.confidence >= 0.8 && /^[a-z]{2,3}$/i.test(result[0].detectedLanguage)) return result[0].detectedLanguage.toLowerCase();
                }
            }
        } catch (_error) { /* Provider auto-detection remains available. */ }
        return '';
    }

    async function translateViaProvider(provider, text, source, target) {
        if (provider === 'loopback') return translateViaLoopback(text, 'libretranslate');
        if (provider === 'msedge') return prefs.engineEnabled ? translateViaLoopback(text, 'msedge') : null;
        if (provider === 'browser') {
            if (typeof Translator === 'undefined' || typeof Translator.create !== 'function') return null;
            if (!source) return null;
            const options = {sourceLanguage: source, targetLanguage: target};
            try {
                const availability = await Translator.availability(options);
                if (!['available', 'downloadable', 'downloading'].includes(availability)) return null;
                const translator = await Translator.create(options);
                try { return await translator.translate(text); } finally { await translator.destroy?.(); }
            } catch (_error) { return null; }
        }
        return null;
    }

    async function translateWithFallback(text, source, usage) {
        const target = LANGUAGE_BY_TAG.get(prefs.targetLang.toLowerCase())?.engineCode || prefs.targetLang;
        const sourceCode = source ? (LANGUAGE_BY_TAG.get(source)?.engineCode || source) : '';
        const order = prefs.provider === 'auto' ? AUTO_PROVIDER_ORDER : ['loopback'];
        for (const provider of order) {
            if (prefs.disabledProviders.includes(provider) || ((provider === 'loopback' || provider === 'msedge') && (!prefs.engineEnabled || !isLoopbackEndpoint(prefs.endpoint)))) continue;
            try {
                const result = await translateViaProvider(provider, text, sourceCode, target);
                if (result) { usage.set(provider, (usage.get(provider) || 0) + 1); return result; }
            } catch (error) {
                providerCooldowns.set(`${provider}|${sourceCode || 'auto'}|${target}`, Date.now() + (error?.message === 'HTTP 429' ? 60000 : 600000));
            }
        }
        return null;
    }

    function setTranslationStatus(message) {
        if (translationStatus) translationStatus.textContent = message;
        if (headerTranslationStatus) {
            headerTranslationStatus.textContent = message;
            headerTranslationStatus.hidden = false;
        }
        logDeimos(message);
    }

    async function translatePageBlocks(root = document.body, refreshCapabilities = false, forceTranslate = false) {
        const run = async () => {
        const generation = translationGeneration;
        translationActive = true;
        try {
        localizeSiteInterface(root);
        if (forceTranslate && root === document.body && isTranslated) restoreLivePageTranslations();
        const notice = machineTranslationNotice(prefs.targetLang);
        if (isTranslated && root === document.body && !forceTranslate) {
            const strings = bundleFor(prefs.targetLang);
            restoreLivePageTranslations();
            setTranslationStatus('Restored original page text (' + strings.restoreOriginal + ').');
            return;
        }
        const targetCode = LANGUAGE_BY_TAG.get(prefs.targetLang.toLowerCase())?.engineCode || prefs.targetLang;
        const pageBase = ORIGINAL_PAGE_LANG.toLowerCase().split('-')[0];
        const pageCode = LANGUAGE_BY_TAG.get(pageBase)?.engineCode || pageBase;
        if (ORIGINAL_PAGE_LANG && targetCode.toLowerCase() === pageCode.toLowerCase()) {
            if (root === document.body) setTranslationStatus('Target language matches the page language (' + targetCode + '). Pick a different language.');
            return;
        }
        const targets = getPageTextTargets(root);
        if (!targets.length) {
            if (root === document.body) setTranslationStatus([notice, 'No eligible text found on this page.'].filter(Boolean).join(' '));
            return;
        }
        if (!prefs.engineEnabled && prefs.provider !== 'auto') {
            setTranslationStatus([notice, 'Page translation is disabled. Enable the local engine in Deimos settings before sending page text.'].filter(Boolean).join(' '));
            return;
        }
        if (refreshCapabilities && prefs.provider !== 'auto') {
            targetCapabilitySupported = null;
            targetCapabilityCode = null;
        }
        if (prefs.provider !== 'auto' && targetCapabilitySupported === null) await checkTargetCapability(prefs.targetLang);
        if (prefs.provider !== 'auto' && targetCapabilitySupported !== true) {
            setTranslationStatus([notice, 'The configured local engine does not support or could not verify target ' + prefs.targetLang + '. Bundled interface text remains available.'].filter(Boolean).join(' '));
            return;
        }
        let count = 0;
        const providerUsage = new Map();
        const sourceLanguage = prefs.provider === 'auto' ? await detectedSourceLanguage() : '';
        const eligible = targets.filter(node => !translatedNodes.has(node));
        try {
            for (let offset = 0; offset < eligible.length; offset += 80) {
                if (generation !== translationGeneration) break;
                const batch = eligible.slice(offset, offset + 80);
                for (let i = 0; i < batch.length; i += 4) await Promise.all(batch.slice(i, i + 4).map(async node => {
                    if (generation !== translationGeneration) return;
                    const text = (node.nodeValue || '').trim();
                    if (!text || text.length > 1200 || !node.isConnected) return;
                    if (!originalTextMap.has(node)) originalTextMap.set(node, node.nodeValue);
                    const translated = prefs.provider === 'auto'
                        ? await translateWithFallback(text, sourceLanguage, providerUsage)
                        : await translateViaLoopback(text);
                    if (generation === translationGeneration && translated && node.isConnected) {
                        translatedTextMap.set(node, translated); node.nodeValue = translated;
                        translatedNodes.add(node); liveTranslatedNodes.add(node); count++;
                    }
                }));
                if (generation === translationGeneration) setTranslationStatus('Translated ' + String(count) + ' text blocks; batch ' + String(Math.floor(offset / 80) + 1) + ' of ' + String(Math.ceil(eligible.length / 80)) + '.');
            }
        } catch (error) {
            setTranslationStatus('Translation stopped after ' + String(count) + ' text blocks: ' + String(error && error.message || 'local request failed') + '.');
        }
        isTranslated = liveTranslatedNodes.size > 0;
        if (generation === translationGeneration) {
            if (count) setTranslationStatus([notice, 'Translated ' + String(count) + ' text blocks via ' + (prefs.provider === 'auto' ? [...providerUsage].map(([provider, used]) => `${provider} (${used})`).join(', ') : prefs.provider) + '.'].filter(Boolean).join(' '));
            else setTranslationStatus([notice, 'No text was translated. Check the local engine and try again.'].filter(Boolean).join(' '));
        }
        } finally {
            translationActive = false;
        }
        };
        translationRun = translationRun.then(run, run);
        return translationRun;
    }

    async function openDeimosSettings() {
        if (drawerOpen) return;
        drawerOpen = true;
        const strings = bundleFor(prefs.locale);
        const host = el('div', {id: 'deimos-settings-host'});
        const root = host.attachShadow({mode: 'closed'});
        const styleEl = el('style', {
            textContent: ':host{all:initial}dialog{box-sizing:border-box;width:calc(100vw - 1.5rem);max-width:32rem;border:1px solid #6b7280;border-radius:.65rem;background:#151820;color:#f3f4f6;padding:1rem;font:14px/1.45 system-ui,sans-serif}h2{margin:0 0 .5rem;font-size:1.1rem}fieldset{border:1px solid #374151;border-radius:.45rem;padding:.65rem .8rem;margin:.6rem 0}legend{padding:0 .35rem;font-size:.82rem;color:#d1d5db}label{display:block;margin:.4rem 0 .2rem;font-size:.82rem;color:#d1d5db}input,select{width:100%;box-sizing:border-box;min-height:30px;padding:.35rem .5rem;border-radius:.3rem;border:1px solid #4b5563;background:#1f2937;color:#fff;font:inherit}.row{display:flex;align-items:center;gap:.5rem;margin:.5rem 0;font-size:.85rem}.row input{width:auto;min-height:20px}.actions{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.75rem}button{min-height:32px;padding:.4rem .75rem;border-radius:.35rem;border:1px solid #6b7280;background:#262c3a;color:#fff;font:inherit;cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}p.note{font-size:.8rem;color:#9ca3af;margin:.35rem 0}'
        });
        const dialog = el('dialog', {'aria-label': strings.openSettings});

        const engineChk = el('input', {type: 'checkbox', checked: prefs.engineEnabled});
        const providerSel = el('select', null,
            ...[...VALID_PROVIDERS].map(p => el('option', {value: p, selected: prefs.provider === p, textContent: p}))
        );
        const disabledProviderChecks = AUTO_PROVIDER_ORDER.map(provider => {
            const checkbox = el('input', {type: 'checkbox', checked: !prefs.disabledProviders.includes(provider)});
            return {provider, checkbox, row: el('label', {className: 'row'}, checkbox, document.createTextNode(` Enable ${provider}`))};
        });
        const endpointInput = el('input', {type: 'url', value: prefs.endpoint, placeholder: 'http://127.0.0.1:5000/translate'});
        const statusEl = el('p', {className: 'note', role: 'status', 'aria-live': 'polite'});
        translationStatus = statusEl;

        const saveBtn = el('button', {type: 'button', textContent: 'Save'});
        saveBtn.addEventListener('click', async () => {
            const previousTarget = prefs.targetLang;
            const previousEngineState = prefs.engineEnabled;
            const previousEndpoint = prefs.endpoint;
            prefs = sanitizePrefs({
                ...prefs,
                locale: prefs.targetLang,
                direction: 'auto',
                engineEnabled: engineChk.checked,
                autoTranslatePages: prefs.autoTranslatePages,
                provider: providerSel.value,
                disabledProviders: disabledProviderChecks.filter(item => !item.checkbox.checked).map(item => item.provider),
                endpoint: endpointInput.value.trim()
            });
            if (previousTarget !== prefs.targetLang || previousEngineState !== prefs.engineEnabled || previousEndpoint !== prefs.endpoint) translationGeneration++;
            await gmSet(PREFS_KEY, JSON.stringify(prefs));
            targetCapabilitySupported = null;
            targetCapabilityCode = null;
            applyScriptDirection();
            localizeCompanionLabels();
            localizeSiteInterface(document.body);
            if (headerTargetSelect && TARGET_LANGUAGE_OPTIONS.some(([code]) => code === prefs.targetLang.toLowerCase())) headerTargetSelect.value = prefs.targetLang.toLowerCase();
            statusEl.textContent = [machineTranslationNotice(prefs.targetLang), 'Saved Deimos engine preferences (' + prefs.provider + ').'].filter(Boolean).join(' ');
            logDeimos('Updated engine preferences: provider=' + prefs.provider + ', enabled=' + String(prefs.engineEnabled));
            if (!prefs.engineEnabled) restoreLivePageTranslations();
            else if (prefs.engineEnabled && prefs.autoTranslatePages) {
                await translatePageBlocks(document.body, true, true);
            }
        });

        const translateBtn = el('button', {type: 'button', textContent: isTranslated ? strings.restoreOriginal : strings.translatePage});
        translateBtn.addEventListener('click', async () => {
            await translatePageBlocks(document.body, true);
            translateBtn.textContent = isTranslated ? strings.restoreOriginal : strings.translatePage;
        });

        const closeBtn = el('button', {type: 'button', textContent: 'Close'});
        closeBtn.addEventListener('click', () => dialog.close());
        const openMarteBtn = el('button', {type: 'button', textContent: 'Open Marte settings'});
        openMarteBtn.addEventListener('click', () => {
            if (!document.getElementById('marte-heart')) {
                statusEl.textContent = 'Marte is not installed on this page.';
                return;
            }
            dialog.close();
            document.dispatchEvent(new CustomEvent('marte:suite-open-settings', {detail: {interfaceVersion: 1}}));
        });
        const openPhobosBtn = el('button', {type: 'button', textContent: 'Open Phobos settings'});
        openPhobosBtn.addEventListener('click', () => {
            if (!document.getElementById('phobos-launcher-host')) {
                statusEl.textContent = 'Phobos is not installed on this page.';
                return;
            }
            dialog.close();
            document.dispatchEvent(new CustomEvent('phobos:suite-open-settings', {detail: {interfaceVersion: 1}}));
        });

        dialog.append(
            el('h2', {textContent: 'Deimos Localization & Translation'}),
            el('fieldset', null,
                el('legend', {textContent: 'Language selection'}),
                el('p', {className: 'note', textContent: 'Choose one target language from the itch.io header selector. Deimos applies its bundled interface text, page language, and automatic writing direction there.'})
            ),
            el('details', null,
                el('summary', {textContent: 'Advanced local translation engine settings'}),
                el('label', {className: 'row'}, engineChk, document.createTextNode('Enable loopback translation hook')),
                el('label', {textContent: 'Backend Adapter'}, providerSel),
                el('p', {className: 'note', textContent: 'Auto tries the browser Translator API, then the enabled loopback engine. Dynamic page text stays in the browser or on the configured 127.0.0.1 loopback bridge.'}),
                el('fieldset', null, el('legend', {textContent: 'Auto provider order and destinations'}),
                    el('p', {className: 'note', textContent: '1 Browser Translator API; 2 enabled loopback endpoint below.'}),
                    ...disabledProviderChecks.map(item => item.row)),
                el('label', {textContent: 'Loopback Endpoint'}, endpointInput),
                el('p', {className: 'note', textContent: strings.providerHint})
            ),
            statusEl,
            el('div', {className: 'actions'}, saveBtn, translateBtn, openMarteBtn, openPhobosBtn, closeBtn)
        );
        root.append(styleEl, dialog);
        document.documentElement.append(host);

        dialog.addEventListener('close', () => { drawerOpen = false; translationStatus = null; host.remove(); }, {once: true});
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        closeBtn.focus();
    }

    function registerMenu(label, cb) {
        if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(label, cb);
        else if (globalThis.GM && typeof GM.registerMenuCommand === 'function') GM.registerMenuCommand(label, cb);
    }

    async function boot() {
        try {
            const raw = await gmGet(PREFS_KEY, null);
            prefs = sanitizePrefs(typeof raw === 'string' ? JSON.parse(raw) : raw);
        } catch (_e) {
            prefs = {...DEFAULT_PREFS};
        }
        try {
            await loadMachineUiDictionaries();
        } catch (error) {
            machineUiLoadError = 'Fixed interface labels could not be loaded: ' + String(error && error.message || 'archive request failed') + '.';
            logDeimos(machineUiLoadError);
        }
        applyScriptDirection();
        localizeCompanionLabels();
        installHeaderLanguageSelector();
        localizeSiteInterface(document.body);
        const initialNotice = machineTranslationNotice(prefs.targetLang);
        if (initialNotice && headerTranslationStatus) {
            headerTranslationStatus.textContent = initialNotice;
            headerTranslationStatus.hidden = false;
        }
        document.documentElement.setAttribute('data-deimos-ready', 'true');
        document.addEventListener('deimos:suite-open-settings', event => {
            if (!event.detail || event.detail.interfaceVersion === 1) openDeimosSettings();
        });
        document.addEventListener('phobos:dom-enhanced', () => {
            applyScriptDirection();
            localizeCompanionLabels();
            localizeSiteInterface(document.body);
        });
        if (typeof MutationObserver === 'function' && document.body) {
            new MutationObserver(() => localizeCompanionLabels()).observe(document.body, {childList: true, subtree: true});
        }
        registerMenu('🛰️ Deimos Settings', openDeimosSettings);
        registerMenu('🌐 Translate This Page', () => translatePageBlocks(document.body, true));
        let pageObserver;
        let navigationKey = location.href;
        const watchPage = () => {
            const nextKey = location.href;
            if (nextKey !== navigationKey) {
                translationGeneration++;
                restoreAllPageTranslations();
                navigationKey = nextKey;
                applyScriptDirection();
                localizeCompanionLabels();
                localizeSiteInterface(document.body);
                if (prefs.autoTranslatePages && (prefs.engineEnabled || prefs.provider === 'auto') && (prefs.provider === 'auto' || targetCapabilitySupported !== false)) {
                    setTimeout(() => {
                        if (prefs.autoTranslatePages && (prefs.engineEnabled || prefs.provider === 'auto')) translatePageBlocks(document.body, false, true);
                    }, 120);
                }
            }
            if (pageObserver || !document.body || typeof MutationObserver !== 'function') return;
            let scheduled = false;
            const pendingCandidates = new Set();
            const inOwnUi = node => (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)
                ?.closest?.('#deimos-translation-live-status,#deimos-language-control');
            pageObserver = new MutationObserver(records => {
                watchPage();
                for (const record of records) {
                    if (inOwnUi(record.target)) continue;
                    for (const added of record.addedNodes || []) {
                        if (inOwnUi(added)) continue;
                        if (added.nodeType !== Node.ELEMENT_NODE && added.nodeType !== Node.TEXT_NODE) continue;
                        localizeSiteInterface(added);
                        pendingCandidates.add(added);
                    }
                    if (record.type !== 'characterData' || record.target.nodeType !== Node.TEXT_NODE) continue;
                    const node = record.target;
                    if (translatedNodes.has(node) && node.nodeValue === translatedTextMap.get(node)) continue;
                    if (translatedNodes.has(node)) {
                        liveTranslatedNodes.delete(node);
                        bundledTranslatedNodes.delete(node);
                        translatedNodes.delete(node);
                        translatedTextMap.delete(node);
                        originalTextMap.set(node, node.nodeValue);
                    }
                    localizeSiteInterface(node);
                    pendingCandidates.add(node);
                }
                isTranslated = liveTranslatedNodes.size > 0;
                if (!prefs.autoTranslatePages || (!prefs.engineEnabled && prefs.provider !== 'auto') || (prefs.provider !== 'auto' && targetCapabilitySupported === false) || scheduled || !pendingCandidates.size) return;
                scheduled = true;
                setTimeout(async () => {
                    scheduled = false;
                    const candidates = [...pendingCandidates];
                    pendingCandidates.clear();
                    for (const node of candidates) await translatePageBlocks(node);
                }, 80);
            });
            pageObserver.observe(document.body, {childList: true, characterData: true, subtree: true});
        };
        watchPage();
        if (prefs.autoTranslatePages && (prefs.engineEnabled || prefs.provider === 'auto')) setTimeout(() => translatePageBlocks(), 120);
        document.addEventListener('phobos:dom-enhanced', watchPage);
        window.addEventListener('popstate', watchPage);
        window.addEventListener('hashchange', watchPage);
        window.setInterval(watchPage, 500);
        logDeimos('Online (locale=' + prefs.locale + ', direction=' + prefs.direction + ', engine=' + String(prefs.engineEnabled) + ').');
    }

    boot();
})();
