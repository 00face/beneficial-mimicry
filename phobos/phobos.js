// phobos.js — Master single-file Phobos userscript, CLI launcher, and embedded bridge runtime (UI + Service + Data layers)
// ==UserScript==
// @name         🌘 Phobos - itch.io Desktop Companion
// @namespace    https://itch.io/
// @version      0.3.6
// @author       Armando Cornaglia
// @license      MIT
// @icon         https://itch.io/favicon.ico
// @description  Curate itch.io with Stickney/Regolith layouts, native light/dark harmony, 3-mode jam wheels, top/bottom RSS tickers, localStorage ledger, Deimos hooks, and a loopback bridge.
// @match        https://itch.io/*
// @match        https://*.itch.io/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_notification
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.xmlHttpRequest
// @grant        GM.registerMenuCommand
// @grant        GM.notification
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

const USERSCRIPT_SOURCE = `// ==UserScript==
// @name         🌘 Phobos - itch.io Desktop Companion
// @namespace    https://itch.io/
// @version      0.3.6
// @author       Armando Cornaglia
// @license      MIT
// @icon         https://itch.io/favicon.ico
// @description  Curate itch.io with Stickney/Regolith layouts, native light/dark harmony, 3-mode jam wheels, top/bottom RSS tickers, localStorage ledger, Deimos hooks, and a loopback bridge.
// @match        https://itch.io/*
// @match        https://*.itch.io/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_notification
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.xmlHttpRequest
// @grant        GM.registerMenuCommand
// @grant        GM.notification
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const DEFAULT_PORT = 47615;
    const TOKEN_KEY = 'io_bridge_token_v1';
    const PORT_KEY = 'io_bridge_port_v1';
    const UI_PREFS_KEY = 'phobos_ui_prefs_v1';
    const LEDGER_STORAGE_KEY = 'phobos_ledger_v1';
    const MAX_LEDGER_ENTRIES = 300;
    const DEFAULT_UI_PREFS = {
        theme: 'phobos-dark',
        layout: 'grid',
        hinting: 'crisp',
        textScale: 100,
        badgeSize: 'sm',
        badgeFont: 'system',
        calendarMode: 'wheel-year',
        calcWeekOffset: 0,
        tickerScope: 'current',
        tickerPaused: false,
        showJamTicker: true,
        showFeedTicker: true,
        writingMode: 'horizontal-tb'
    };
    const VALID_THEMES = new Set(['native', 'phobos-dark', 'phobos-light', 'oled-midnight', 'high-contrast']);
    const VALID_LAYOUTS = new Set(['grid', 'wall', 'list', 'carousel', 'focus-deck']);
    const VALID_HINTING = new Set(['default', 'crisp', 'smooth']);
    const VALID_BADGE_SIZES = new Set(['sm', 'md', 'lg']);
    const VALID_BADGE_FONTS = new Set(['system', 'mono', 'serif', 'dyslexic']);
    const VALID_CALENDAR = new Set(['wheel-year', 'wheel-calc', 'fixed13']);
    const VALID_TICKER_SCOPE = new Set(['current', 'my_feed', 'featured', 'global']);
    const VALID_WRITING_MODES = new Set(['horizontal-tb', 'vertical-rl', 'vertical-lr']);
    const FIXED_MONTHS = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'Sol', 'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const GREGORIAN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const MAX_COLLECTION_PAGES = 40;
    const IMAGE_LOAD_TIMEOUT_MS = 10000;
    const MAX_CONCURRENT_ROW_IMAGES = 4;

    const enhancedCells = new WeakSet();
    const doneCardImages = new WeakSet();
    const sectionState = new WeakMap();
    const prioritySections = [];

    let currentPrefs = {...DEFAULT_UI_PREFS};
    let filterQuery = '';
    let filterKind = 'all';
    let filterTag = '';
    let focusedSection = null;
    let collectionRunnerActive = false;
    let settingsOpen = false;
    let cullObserver = null;
    let srAnnouncer = null;
    let announceTimer = null;
    let idlePrefetchScheduled = false;
    let feedTickerCache = {scope: '', items: [], fetchedAt: 0};
    let jamRibbonCache = {items: null, fetchedAt: 0};
    let tickerSpaceObserver = null;
    let tickerSpaceState = {top: null, bottom: null};

    function logPhobos(message) {
        if (typeof console === 'object' && console && typeof console.info === 'function') {
            console.info('[Phobos] ' + String(message));
        }
    }

    function hasMarte() {
        return typeof document.getElementById === 'function' &&
            Boolean(document.getElementById('marte-heart') || document.getElementById('marte-page-progress'));
    }

    function el(tag, attrs, ...children) {
        const node = document.createElement(tag);
        if (attrs) {
            for (const [key, value] of Object.entries(attrs)) {
                if (value === undefined || value === null || value === false) continue;
                if (key === 'className') node.className = value;
                else if (key === 'textContent') node.textContent = value;
                else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
                else if (key === 'dataset' && typeof value === 'object') Object.assign(node.dataset, value);
                else if (value === true) node.setAttribute(key, '');
                else node.setAttribute(key, String(value));
            }
        }
        for (const child of children) {
            if (child !== undefined && child !== null && child !== false) node.append(child);
        }
        return node;
    }

    function ensureAnnouncer() {
        if (srAnnouncer && srAnnouncer.isConnected) return srAnnouncer;
        if (!document.body || typeof document.createElement !== 'function') return null;
        srAnnouncer = el('div', {
            id: 'phobos-sr-announcer',
            className: 'phobos-sr-only',
            role: 'status',
            'aria-live': 'polite',
            'aria-atomic': 'true'
        });
        document.body.append(srAnnouncer);
        return srAnnouncer;
    }

    function announce(message) {
        if (!message) return;
        const live = ensureAnnouncer();
        if (!live) return;
        if (announceTimer) clearTimeout(announceTimer);
        live.textContent = '';
        announceTimer = setTimeout(() => {
            live.textContent = String(message);
        }, 30);
    }

    function detectEngine() {
        const ua = (typeof navigator === 'object' && navigator && typeof navigator.userAgent === 'string')
            ? navigator.userAgent : '';
        if (/Firefox\\/|Gecko\\//i.test(ua) && !/like Gecko/i.test(ua)) return 'gecko';
        if (/Safari\\//i.test(ua) && !/Chrome\\/|Chromium\\/|Edg\\//i.test(ua)) return 'webkit';
        return 'blink';
    }

    function isNativeLightTheme() {
        const body = document.body;
        if (!body || !body.classList) return false;
        if (body.classList.contains('light_theme')) return true;
        if (body.classList.contains('dark_theme')) return false;
        return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches;
    }

    function toFixed13Date(dateObj) {
        const d = dateObj instanceof Date && !Number.isNaN(dateObj.getTime()) ? dateObj : new Date();
        const year = d.getUTCFullYear();
        const start = Date.UTC(year, 0, 1);
        const dayOfYear = Math.floor((Date.UTC(year, d.getUTCMonth(), d.getUTCDate()) - start) / 86400000) + 1;
        const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
        if (dayOfYear === 365 && !isLeap) return {label: 'Year Day', monthIndex: 12, day: 29, progress: 1, week: 52};
        if (isLeap && dayOfYear === 169) return {label: 'Leap Day', monthIndex: 5, day: 29, progress: 0.46, week: 24};
        const adjusted = (isLeap && dayOfYear > 169) ? dayOfYear - 1 : dayOfYear;
        const monthIndex = Math.min(12, Math.floor((adjusted - 1) / 28));
        const day = ((adjusted - 1) % 28) + 1;
        const week = Math.min(52, Math.max(1, Math.ceil(adjusted / 7)));
        return {
            label: FIXED_MONTHS[monthIndex] + ' ' + String(day),
            monthIndex,
            day,
            week,
            progress: Math.min(1, adjusted / 364)
        };
    }

    function scheduleIdle(task) {
        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(() => task(), {timeout: 2500});
        } else {
            window.setTimeout(task, 350);
        }
    }

    function readLedger() {
        try {
            if (typeof localStorage === 'undefined') return {version: 1, entries: {}};
            const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
            if (!raw) return {version: 1, entries: {}};
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || typeof parsed.entries !== 'object') {
                return {version: 1, entries: {}};
            }
            return {version: 1, entries: parsed.entries};
        } catch (_error) {
            return {version: 1, entries: {}};
        }
    }

    function recordPassiveLedger() {
        try {
            if (typeof localStorage === 'undefined' || typeof document.querySelectorAll !== 'function') return;
            const ledger = readLedger();
            const key = location.pathname || '/';
            const items = [...document.querySelectorAll('.game_cell')].slice(0, 80).map(cell => ({
                id: cell.getAttribute('data-game_id') || '',
                title: (cell.querySelector('.title, .object_title')?.textContent || '').trim().slice(0, 120),
                tags: extractCellTags(cell).slice(0, 6)
            }));
            ledger.entries[key] = {
                updatedAt: Date.now(),
                kind: document.body?.getAttribute('data-page_name') || 'page',
                count: items.length,
                items
            };
            const keys = Object.keys(ledger.entries);
            if (keys.length > MAX_LEDGER_ENTRIES) {
                keys.sort((a, b) => (ledger.entries[a]?.updatedAt || 0) - (ledger.entries[b]?.updatedAt || 0));
                for (const oldKey of keys.slice(0, keys.length - MAX_LEDGER_ENTRIES)) {
                    delete ledger.entries[oldKey];
                }
            }
            localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(ledger));
            logPhobos('Passive ledger updated for ' + key + ' (' + String(items.length) + ' items).');
        } catch (_error) {
            logPhobos('Passive ledger write skipped (storage quota/unavailable).');
        }
    }

    function gmRequest(details) {
        return new Promise((resolve, reject) => {
            let target;
            try {
                target = new URL(String(details.url || ''));
                if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1') throw new Error('Phobos requests are restricted to the local bridge');
            } catch (_error) {
                reject(new Error('Phobos requests are restricted to the local bridge'));
                return;
            }
            let settled = false;
            const finish = (fn, value) => {
                if (settled) return;
                settled = true;
                fn(value);
            };
            const options = {
                ...details,
                redirect: 'error',
                onload: response => {
                    try {
                        if (response.finalUrl) {
                            const finalUrl = new URL(response.finalUrl);
                            if (finalUrl.origin !== target.origin || finalUrl.pathname !== target.pathname) throw new Error('Phobos bridge request redirected outside its endpoint');
                        }
                        if (typeof response.responseText === 'string' && response.responseText.length > 65536) throw new Error('Phobos bridge response exceeded 64 KB');
                        finish(resolve, response);
                    } catch (error) { finish(reject, error); }
                },
                onerror: error => finish(reject, error),
                ontimeout: () => finish(reject, new Error('Phobos bridge request timed out'))
            };
            try {
                if (typeof GM_xmlhttpRequest === 'function') {
                    GM_xmlhttpRequest(options);
                } else if (globalThis.GM && typeof GM.xmlHttpRequest === 'function') {
                    const result = GM.xmlHttpRequest(options);
                    if (result && typeof result.then === 'function') {
                        result.then(
                            response => finish(resolve, response),
                            error => finish(reject, error)
                        );
                    }
                } else {
                    finish(reject, new Error('Userscript manager request API unavailable'));
                }
            } catch (error) {
                finish(reject, error);
            }
        });
    }

    async function gmGet(key, fallback) {
        if (typeof GM_getValue === 'function') return await GM_getValue(key, fallback);
        if (globalThis.GM && typeof GM.getValue === 'function') return await GM.getValue(key, fallback);
        return fallback;
    }

    async function gmSet(key, value) {
        if (typeof GM_setValue === 'function') return await GM_setValue(key, value);
        if (globalThis.GM && typeof GM.setValue === 'function') return await GM.setValue(key, value);
        throw new Error('Userscript manager storage API unavailable');
    }

    async function gmDelete(key) {
        if (typeof GM_deleteValue === 'function') return await GM_deleteValue(key);
        if (globalThis.GM && typeof GM.deleteValue === 'function') return await GM.deleteValue(key);
        throw new Error('Userscript manager storage API unavailable');
    }

    function parsePort(value) {
        const num = Number(value);
        return Number.isInteger(num) && num >= 1024 && num <= 65535 ? num : DEFAULT_PORT;
    }

    function sanitizePrefs(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const scale = Number(src.textScale);
        const weekOffset = Number(src.calcWeekOffset);
        return {
            theme: VALID_THEMES.has(src.theme) ? src.theme : DEFAULT_UI_PREFS.theme,
            layout: VALID_LAYOUTS.has(src.layout) ? src.layout : DEFAULT_UI_PREFS.layout,
            hinting: VALID_HINTING.has(src.hinting) ? src.hinting : DEFAULT_UI_PREFS.hinting,
            textScale: [90, 100, 110, 125].includes(scale) ? scale : DEFAULT_UI_PREFS.textScale,
            badgeSize: VALID_BADGE_SIZES.has(src.badgeSize) ? src.badgeSize : DEFAULT_UI_PREFS.badgeSize,
            badgeFont: VALID_BADGE_FONTS.has(src.badgeFont) ? src.badgeFont : DEFAULT_UI_PREFS.badgeFont,
            calendarMode: VALID_CALENDAR.has(src.calendarMode) ? src.calendarMode : DEFAULT_UI_PREFS.calendarMode,
            calcWeekOffset: Number.isFinite(weekOffset) ? Math.max(-26, Math.min(26, Math.trunc(weekOffset))) : 0,
            tickerScope: VALID_TICKER_SCOPE.has(src.tickerScope) ? src.tickerScope : DEFAULT_UI_PREFS.tickerScope,
            tickerPaused: Boolean(src.tickerPaused),
            showJamTicker: src.showJamTicker === undefined ? src.showTickers !== false : src.showJamTicker !== false,
            showFeedTicker: src.showFeedTicker === undefined ? src.showTickers !== false : src.showFeedTicker !== false,
            writingMode: VALID_WRITING_MODES.has(src.writingMode) ? src.writingMode : DEFAULT_UI_PREFS.writingMode
        };
    }

    async function loadUiPrefs() {
        try {
            const raw = await gmGet(UI_PREFS_KEY, null);
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            currentPrefs = sanitizePrefs(parsed);
            if (parsed && typeof parsed === 'object' && parsed.showTickers !== undefined && parsed.showJamTicker === undefined && parsed.showFeedTicker === undefined) {
                try { await gmSet(UI_PREFS_KEY, JSON.stringify(currentPrefs)); } catch (_migrationError) {}
            }
        } catch (_error) {
            currentPrefs = {...DEFAULT_UI_PREFS};
        }
        applyUiPrefs(currentPrefs);
        return currentPrefs;
    }

    async function saveUiPrefs(nextPrefs) {
        currentPrefs = sanitizePrefs(nextPrefs);
        applyUiPrefs(currentPrefs);
        try {
            await gmSet(UI_PREFS_KEY, JSON.stringify(currentPrefs));
        } catch (_error) {}
        return currentPrefs;
    }

    async function getPort() {
        try {
            return parsePort(await gmGet(PORT_KEY, DEFAULT_PORT));
        } catch (_error) {
            return DEFAULT_PORT;
        }
    }

    async function setPort(port) {
        const valid = parsePort(port);
        await gmSet(PORT_KEY, valid);
        return valid;
    }

    async function bridgeBaseUrl() {
        const port = await getPort();
        return 'http://127.0.0.1:' + String(port);
    }

    async function getToken() {
        return await gmGet(TOKEN_KEY, '');
    }

    async function setToken(token) {
        return await gmSet(TOKEN_KEY, token);
    }

    async function deleteToken() {
        return await gmDelete(TOKEN_KEY);
    }

    function notify(message) {
        if (typeof GM_notification === 'function') {
            GM_notification({title: 'Phobos', text: message, timeout: 5000});
        } else if (globalThis.GM && typeof GM.notification === 'function') {
            GM.notification({title: 'Phobos', text: message, timeout: 5000});
        } else {
            logPhobos(message);
        }
    }

    function extractCellTags(cell) {
        if (!cell || typeof cell.querySelectorAll !== 'function') return [];
        const raw = [];
        cell.querySelectorAll('.marte-result-tags [data-marte-tag], .sub.cell_tags a, .object_tags a').forEach(node => {
            const val = (node.dataset && node.dataset.marteTag) || node.textContent || '';
            const clean = val.replace(/^#+/, '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\\s+/g, ' ');
            if (clean && !raw.includes(clean)) raw.push(clean);
        });
        return raw;
    }

    function tagHueOffset(tag) {
        if (!tag) return 348;
        let hash = 0;
        for (let i = 0; i < tag.length; i++) hash = ((hash << 5) - hash + tag.charCodeAt(i)) | 0;
        return Math.abs(hash) % 360;
    }

    function buildPageRepairCSS() {
        return [
            ':root[data-phobos-theme="phobos-dark"]{--ph-bg:#111318;--ph-panel:#1b1e26;--ph-panel2:#242833;--ph-fg:#f2f3f7;--ph-muted:#adb3c2;--ph-line:#383e4c;--ph-accent:#e45a72;--ph-good:#80c995}',
            ':root[data-phobos-theme="phobos-light"]{--ph-bg:#f3f4f7;--ph-panel:#ffffff;--ph-panel2:#eef0f5;--ph-fg:#20232b;--ph-muted:#5c6372;--ph-line:#d6d9e1;--ph-accent:#bd334e;--ph-good:#257b43}',
            ':root[data-phobos-theme="oled-midnight"]{--ph-bg:#000000;--ph-panel:#0b0c10;--ph-panel2:#151821;--ph-fg:#f4f6fb;--ph-muted:#9ca3b5;--ph-line:#262b38;--ph-accent:#ff5c7a;--ph-good:#66d98c}',
            ':root[data-phobos-theme="high-contrast"]{--ph-bg:#000000;--ph-panel:#000000;--ph-panel2:#111111;--ph-fg:#ffffff;--ph-muted:#ffffff;--ph-line:#ffffff;--ph-accent:#ffea00;--ph-good:#7dff9b}',
            ':root[data-phobos-theme="native"][data-phobos-native-scheme="dark"]{--ph-bg:#191919;--ph-panel:#222222;--ph-panel2:#2b2b2b;--ph-fg:#eeeeee;--ph-muted:#b5b5b5;--ph-line:#444444;--ph-accent:#fa5c5c;--ph-good:#70c990}',
            ':root[data-phobos-theme="native"][data-phobos-native-scheme="light"]{--ph-bg:#f4f4f4;--ph-panel:#ffffff;--ph-panel2:#f9f9f9;--ph-fg:#222222;--ph-muted:#606060;--ph-line:#dadada;--ph-accent:#fa5c5c;--ph-good:#257b43}',
            ':root[data-phobos-badge-size="sm"]{--ph-badge-size:10.5px}',
            ':root[data-phobos-badge-size="md"]{--ph-badge-size:12.5px}',
            ':root[data-phobos-badge-size="lg"]{--ph-badge-size:14.5px}',
            ':root[data-phobos-badge-font="system"]{--ph-badge-font:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}',
            ':root[data-phobos-badge-font="mono"]{--ph-badge-font:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}',
            ':root[data-phobos-badge-font="serif"]{--ph-badge-font:Georgia,"Times New Roman",serif}',
            ':root[data-phobos-badge-font="dyslexic"]{--ph-badge-font:"OpenDyslexic","Atkinson Hyperlegible","Lexend",Verdana,sans-serif}',
            ':root[data-phobos-hinting="crisp"] body{-webkit-font-smoothing:auto;text-rendering:optimizeSpeed;font-synthesis:none}',
            ':root[data-phobos-hinting="smooth"] body{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}',
            ':root[data-phobos-writing="vertical-rl"] .phobos-nav-list,:root[data-phobos-writing="vertical-rl"] .phobos-ticker-track{writing-mode:vertical-rl;text-orientation:mixed}',
            ':root[data-phobos-writing="vertical-lr"] .phobos-nav-list,:root[data-phobos-writing="vertical-lr"] .phobos-ticker-track{writing-mode:vertical-lr;text-orientation:mixed}',
            '.phobos-sr-only{position:absolute !important;width:1px !important;height:1px !important;padding:0 !important;margin:-1px !important;overflow:hidden !important;clip:rect(0,0,0,0) !important;white-space:nowrap !important;border:0 !important}',
            '.phobos-filtered-out{display:none !important}',
            '.game_collection.phobos-collapsed .game_carousel_widget,.game_collection.phobos-collapsed .no_games_message{display:none !important}',
            '.library_base_page_page.phobos-focus-active .game_collection:not(.phobos-focused){display:none !important}',
            /* Minimal line-style progress bars (total page above header + per section) */
            '#phobos-page-progress{position:fixed;top:0;inset-inline:0;height:3px;z-index:2147483647;background:rgba(255,255,255,0.08);pointer-events:none;opacity:1;transition:opacity .25s ease}',
            '#phobos-page-progress.done{opacity:0}',
            '#phobos-page-progress>i,.phobos-section-progress>i{display:block;width:100%;height:100%;background:var(--ph-accent,#e45a72);transform:scaleX(0);transform-origin:start center;transition:transform .14s ease}',
            '.phobos-section-progress{width:100%;height:2px;margin:0 0 8px;background:rgba(255,255,255,0.12);border-radius:2px;overflow:hidden;pointer-events:none;opacity:1;transition:opacity .25s ease}',
            '.phobos-section-progress.done{opacity:0}',
            /* Top Running-Jams RSS Strip & Bottom Configurable RSS Ticker */
            '#phobos-top-jams-rss,#phobos-bottom-rss-ticker{position:fixed;inset-inline:0;width:100%;min-height:26px;display:flex;align-items:center;gap:8px;padding:3px 10px;background:var(--ph-panel,#1b1e26);color:var(--ph-fg,#f2f3f7);border-block:1px solid var(--ph-line,#383e4c);font-family:var(--ph-badge-font,system-ui,sans-serif);font-size:11.5px;overflow:hidden;box-sizing:border-box;z-index:2147483640}',
            '#phobos-top-jams-rss{top:0}',
            '#phobos-bottom-rss-ticker{bottom:0}',
            '#phobos-top-jams-space,#phobos-bottom-rss-space{display:block;width:100%;height:0;min-height:0;flex:0 0 auto;pointer-events:none}',
            '#phobos-bottom-rss-ticker{padding-right:112px}',
            '#phobos-top-jams-rss[hidden],#phobos-bottom-rss-ticker[hidden]{display:none}',
            '.phobos-ticker-tag{flex:0 0 auto;padding:1px 7px;border-radius:999px;background:var(--ph-accent,#e45a72);color:#fff;font-weight:700;font-size:10.5px}',
            '.phobos-ticker-track{flex:1 1 auto;min-width:0;display:block;overflow:hidden;white-space:nowrap}',
            '.phobos-ticker-track::-webkit-scrollbar{display:none}',
            '.phobos-ticker-loop{display:flex;width:max-content;will-change:transform}',
            '.phobos-ticker-items{display:flex;flex:0 0 auto;align-items:center;gap:14px;padding-inline-end:14px;white-space:nowrap}',
            '.phobos-ticker-item{display:inline-flex;align-items:center;gap:5px;color:var(--ph-fg,#f2f3f7);text-decoration:none;font-size:11.5px}',
            '.phobos-ticker-item:hover{text-decoration:underline}',
            '.phobos-ticker-pill{padding:0 5px;border-radius:999px;border:1px solid var(--ph-line,#555);color:var(--ph-muted,#adb3c2);font-size:10px}',
            '.phobos-ticker-ctrl{flex:0 0 auto;min-height:22px;padding-inline:7px;border-radius:6px;border:1px solid var(--ph-line,#555);background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);font:inherit;font-size:10.5px;font-weight:600;cursor:pointer}',
            /* 3-Mode Jam Calendar Wheel */
            '#phobos-jam-wheel{margin:0 0 16px;padding:14px;border-radius:12px;border:1px solid var(--ph-line,#383e4c);background:var(--ph-panel,#1b1e26);color:var(--ph-fg,#f2f3f7);box-sizing:border-box}',
            '.phobos-wheel-header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}',
            '.phobos-wheel-stage{display:grid;grid-template-columns:minmax(220px,320px) minmax(0,1fr);gap:14px;align-items:center}',
            '.phobos-wheel-svg{width:100%;max-width:320px;height:auto;display:block;margin-inline:auto}',
            '.phobos-wheel-ring{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:6px}',
            '.phobos-wheel-month{padding:7px 8px;border-radius:8px;border:1px solid var(--ph-line,#383e4c);background:var(--ph-panel2,#242833);font-size:11.5px;display:flex;flex-direction:column;gap:3px}',
            '.phobos-wheel-month.is-current{border-color:var(--ph-accent,#e45a72);box-shadow:inset 0 0 0 1px var(--ph-accent,#e45a72)}',
            /* Command Bar & Unclipped Collection Navigator */
            '.phobos-cmd-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin:0 0 14px;border-radius:12px;border:1px solid var(--ph-line,#383e4c);background:var(--ph-panel,#1b1e26);color:var(--ph-fg,#f2f3f7);position:sticky;top:34px;z-index:50;box-sizing:border-box}',
            '.phobos-cmd-group{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}',
            '.phobos-cmd-search{min-width:150px;flex:1 1 170px;min-height:28px;padding:4px 9px;border-radius:8px;border:1px solid var(--ph-line,#444);background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);font:inherit;font-size:12.5px;box-sizing:border-box}',
            '.phobos-cmd-pill,.phobos-cmd-btn,.phobos-sec-action{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:24px;min-width:24px;padding:3px 9px;border-radius:999px;border:1px solid var(--ph-line,#4a5060);background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);cursor:pointer;font-family:var(--ph-badge-font,system-ui,sans-serif);font-size:11.5px;font-weight:600;line-height:1.2;text-decoration:none;box-sizing:border-box}',
            '.phobos-cmd-pill[aria-pressed="true"],.phobos-cmd-btn.is-active,.phobos-sec-action.is-active{background:var(--ph-accent,#e45a72);color:#ffffff;border-color:var(--ph-accent,#e45a72)}',
            '.phobos-cmd-select{min-height:26px;max-width:100%;padding:3px 8px;border-radius:8px;border:1px solid var(--ph-line,#4a5060);background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);font-family:var(--ph-badge-font,system-ui,sans-serif);font-size:11.5px;font-weight:600;box-sizing:border-box}',
            '.library_sidebar{position:sticky;top:44px;max-height:calc(100dvh - 86px);overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box}',
            '.phobos-sidebar-toggle{display:flex;align-items:center;justify-content:center;gap:5px;min-height:28px;margin:0 0 8px;padding:4px 8px;border:1px solid var(--ph-line,#555);border-radius:7px;background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);font:inherit;font-size:11px;font-weight:700;cursor:pointer}',
            '.phobos-sidebar-collapsed{width:46px !important;min-width:46px !important;max-width:46px !important;overflow:hidden !important;padding:5px !important}',
            '.phobos-sidebar-collapsed>:not(.phobos-sidebar-toggle){display:none !important}',
            '.phobos-sidebar-collapsed>.phobos-sidebar-toggle{width:100%;padding:4px 0;writing-mode:vertical-rl}',
            '.phobos-purchase-toggle{display:flex;align-items:center;justify-content:center;width:100%;min-height:30px;margin:0 0 8px;padding:5px 9px;border:1px solid var(--ph-line,#555);border-radius:7px;background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);font:inherit;font-size:12px;font-weight:700;cursor:pointer;box-sizing:border-box}',
            '.phobos-purchase-collapsed>:not(.phobos-purchase-toggle){display:none !important}',
            '.theme_toggle_form.phobos-theme-control button{color:var(--ph-fg,#f2f3f7);cursor:pointer}',
            '.phobos-nav-box{margin-top:14px;padding-top:12px;border-top:1px solid var(--ph-line,#383e4c)}',
            '.phobos-nav-heading{margin:0 0 8px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--ph-muted,#adb3c2)}',
            '.phobos-nav-list{list-style:none;margin:0;padding:0;display:grid;gap:4px}',
            '.phobos-nav-item{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}',
            '.phobos-nav-jump{flex:1 1 auto;min-width:0;text-align:left;background:transparent;border:0;color:var(--ph-fg,#f2f3f7);cursor:pointer;padding:4px 6px;border-radius:6px;font:inherit;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.phobos-nav-jump:hover{background:var(--ph-panel2,#242833)}',
            '.phobos-nav-count{font-family:var(--ph-badge-font,monospace);font-size:10.5px;color:var(--ph-muted,#adb3c2);flex:0 0 auto}',
            '.phobos-mobile-jump{display:none;width:100%;margin-bottom:10px}',
            /* Theme & surface styling */
            ':root[data-phobos-theme] body,:root[data-phobos-theme] .main,:root[data-phobos-theme] .main_column,:root[data-phobos-theme] .primary_column,:root[data-phobos-theme] .page_widget,:root[data-phobos-theme] .header_widget,:root[data-phobos-theme] .primary_header,:root[data-phobos-theme] .feed_page,:root[data-phobos-theme] .browse_games_page,:root[data-phobos-theme] .game_page,:root[data-phobos-theme] #wrapper,:root[data-phobos-theme] #inner_column,:root[data-phobos-theme] .header,:root[data-phobos-theme] .columns,:root[data-phobos-theme] .formatted_description,:root[data-phobos-theme] .game_info_panel_widget,:root[data-phobos-theme] .header_buy_row,:root[data-phobos-theme] .left_col,:root[data-phobos-theme] .right_col{background-color:var(--ph-bg) !important;color:var(--ph-fg) !important}',
            ':root[data-phobos-theme] body :is(h1,h2,h3,h4,p,span,li,label,td,th,blockquote),:root[data-phobos-theme] .game_page :is(h1,h2,h3,h4,p,span,li,label,td,th,blockquote){color:var(--ph-fg) !important}',
            ':root[data-phobos-theme] body a,:root[data-phobos-theme] .header_widget a,:root[data-phobos-theme] .game_page a{color:var(--ph-accent) !important}',
            ':root[data-phobos-theme] .library_base_page_page .game_collection,:root[data-phobos-theme] .library_base_page_page .library_sidebar,:root[data-phobos-theme] .feed_page .event_row,:root[data-phobos-theme] .user_settings_page_page .content_column,:root[data-phobos-theme] .user_settings_page_page .tab_column,:root[data-phobos-theme] .game_info_panel_widget,:root[data-phobos-theme] .header_buy_row,:root[data-phobos-theme] .browse_sidebar,:root[data-phobos-theme] .index_sidebar,:root[data-phobos-theme] .sidebar_browse{background-color:var(--ph-panel) !important;color:var(--ph-fg) !important;border-color:var(--ph-line) !important;box-sizing:border-box}',
            ':root[data-phobos-theme]:not([data-phobos-theme="native"]) .library_base_page_page .game_collection{margin-bottom:16px}',
            ':root[data-phobos-theme]:not([data-phobos-theme="native"]) .library_base_page_page .game_cell{background:var(--ph-panel2);border:1px solid var(--ph-line);border-radius:10px;padding:8px;color:var(--ph-fg);box-sizing:border-box}',
            ':root[data-phobos-theme]:not([data-phobos-theme="native"]) .library_base_page_page .game_title a.title{color:var(--ph-fg);font-weight:700}',
            ':root[data-phobos-theme]:not([data-phobos-theme="native"]) .library_base_page_page .game_author a{color:var(--ph-muted)}',
            'a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--ph-accent,#e45a72);outline-offset:2px}',
            '.library_base_page_page .wide_layout_widget,.library_base_page_page .library_columns{max-width:min(1840px,96vw);margin-inline:auto;gap:18px}',
            '.library_base_page_page .list_header{position:sticky;top:78px;z-index:20;background:var(--ph-panel,#1b1e26);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:6px 4px;margin-bottom:6px;border-radius:8px}',
            '.library_base_page_page .list_tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
            '.game_carousel_widget .scrolling_outer{height:auto;min-height:0;overflow-y:visible}',
            '.game_carousel_widget .paddle_next,.game_carousel_widget .paddle_prev{height:100%}',
            '.game_carousel_widget.no_scrollbar .scrollbar_outer{display:none}',
            '.library_base_page_page .game_cell{position:relative;display:flex;flex-direction:column;box-sizing:border-box;min-width:0;max-width:100%;height:auto;margin:0}',
            '.game_cell.marte-hidden{display:none}',
            '.game_cell[data-phobos-offscreen="1"] *{transition:none;box-shadow:none}',
            '.game_thumb{position:relative;width:100%;aspect-ratio:315/250;overflow:hidden;border-radius:7px;flex:0 0 auto}',
            '.game_thumb img{width:100%;height:100%;object-fit:cover;display:block}',
            '.game_cell_data{display:flex;flex-direction:column;gap:4px;padding-top:8px;min-width:0;flex:1 1 auto}',
            '.game_title{font-size:calc(14px * var(--ph-scale,1));line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
            '.game_author{font-size:calc(12px * var(--ph-scale,1));overflow-wrap:anywhere}',
            '@media(min-width:520px) and (min-height:460px){@supports(content-visibility:auto){.library_base_page_page .game_collection:nth-of-type(n+3){content-visibility:auto;contain-intrinsic-size:auto 360px}}}',
            /* Download overlay button on top of thumbnail */
            '.game_thumb .phobos-thumb-download{position:absolute;right:8px;bottom:8px;z-index:10;display:flex;visibility:visible;opacity:1;margin:0;padding:0;pointer-events:auto}',
            '.game_thumb .phobos-thumb-download a.button{display:inline-flex;align-items:center;justify-content:center;min-height:26px;min-width:24px;padding:4px 11px;border-radius:999px;background:rgba(17,19,24,.92);color:#ffffff;border:1px solid var(--ph-accent,#e45a72);box-shadow:0 4px 12px rgba(0,0,0,.6);font-family:var(--ph-badge-font,system-ui,sans-serif);font-size:12px;font-weight:700;line-height:1.1;text-decoration:none;white-space:nowrap}',
            '.game_thumb .phobos-thumb-download a.button:hover{background:var(--ph-accent,#e45a72);color:#ffffff}',
            ':root[data-phobos-ua="blink"] .game_thumb .phobos-thumb-download a.button{backdrop-filter:blur(4px)}',
            ':root[data-phobos-ua="gecko"] body{scrollbar-width:thin}',
            ':root[data-phobos-ua="gecko"] .game_thumb .phobos-thumb-download a.button{backdrop-filter:none}',
            ':root[data-phobos-ua="webkit"] .scrolling_outer{-webkit-overflow-scrolling:touch}',
            '@media(prefers-reduced-motion:reduce){.game_thumb .phobos-thumb-download a.button{backdrop-filter:none}#phobos-page-progress>i,.phobos-section-progress>i,.game_thumb .gif_overlay{transition:none}}',
            '.rated_games_widget .library_current_rating_widget{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:4px;padding-top:4px;border-top:1px solid var(--ph-line,#383e4c)}',
            '.rated_games_widget .star_picker{display:inline-flex;align-items:center;gap:2px;white-space:nowrap}',
            '.rated_games_widget .edit_rating_button{display:inline-flex;align-items:center;justify-content:center;min-width:28px;min-height:28px;padding:3px;border-radius:6px}',
            /* Tag-aware metadata row & pills */
            '.phobos-meta-row{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:4px;line-height:1.2}',
            '.phobos-badge{display:inline-flex;align-items:center;min-height:20px;padding:2px 7px;border-radius:999px;border:1px solid var(--ph-line,#444);background:var(--ph-panel,#1b1e26);color:var(--ph-muted,#adb3c2);font-family:var(--ph-badge-font,ui-monospace,monospace);font-size:var(--ph-badge-size,10.5px);-webkit-font-smoothing:auto;text-rendering:optimizeSpeed}',
            '.phobos-badge.owned{border-color:var(--ph-good,#80c995);color:var(--ph-good,#80c995);font-weight:700}',
            '.phobos-badge.tag-pill{border-color:hsl(var(--ph-tag-hue,348) 65% 55% / .65);color:var(--ph-fg,#f2f3f7);cursor:pointer}',
            /* 1. Stickney Grid */
            ':root[data-phobos-layout="grid"] .library_base_page_page .game_carousel_widget .paddle_next,:root[data-phobos-layout="grid"] .library_base_page_page .game_carousel_widget .paddle_prev,:root[data-phobos-layout="grid"] .library_base_page_page .game_carousel_widget .scrollbar_outer{display:none !important}',
            ':root[data-phobos-layout="grid"] .library_base_page_page .game_carousel_widget .scrolling_outer{overflow:visible !important}',
            ':root[data-phobos-layout="grid"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{display:grid !important;grid-template-columns:repeat(auto-fill,minmax(195px,1fr)) !important;gap:14px !important;width:100% !important;transform:none !important;white-space:normal !important}',
            ':root[data-phobos-layout="grid"] .library_base_page_page .game_cell[data-phobos-primary-tag]{border-top:3px solid hsl(var(--ph-tag-hue,348) 70% 58%)}',
            /* 2. Regolith Wall */
            ':root[data-phobos-layout="wall"] .library_base_page_page .game_carousel_widget .paddle_next,:root[data-phobos-layout="wall"] .library_base_page_page .game_carousel_widget .paddle_prev,:root[data-phobos-layout="wall"] .library_base_page_page .game_carousel_widget .scrollbar_outer{display:none !important}',
            ':root[data-phobos-layout="wall"] .library_base_page_page .game_carousel_widget .scrolling_outer{overflow:visible !important}',
            ':root[data-phobos-layout="wall"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{display:grid !important;grid-template-columns:repeat(auto-fill,minmax(140px,1fr)) !important;gap:6px !important;width:100% !important;transform:none !important;white-space:normal !important}',
            ':root[data-phobos-layout="wall"] .library_base_page_page .game_cell{padding:4px !important;border-radius:6px !important;border-left:3px solid hsl(var(--ph-tag-hue,348) 70% 58%)}',
            ':root[data-phobos-layout="wall"] .library_base_page_page .marte-result-tags{display:none !important}',
            /* 3. Details List */
            ':root[data-phobos-layout="list"] .library_base_page_page .game_carousel_widget .paddle_next,:root[data-phobos-layout="list"] .library_base_page_page .game_carousel_widget .paddle_prev,:root[data-phobos-layout="list"] .library_base_page_page .game_carousel_widget .scrollbar_outer{display:none !important}',
            ':root[data-phobos-layout="list"] .library_base_page_page .game_carousel_widget .scrolling_outer{overflow:visible !important}',
            ':root[data-phobos-layout="list"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{display:grid !important;grid-template-columns:1fr !important;gap:8px !important;width:100% !important;transform:none !important}',
            ':root[data-phobos-layout="list"] .library_base_page_page .game_cell{display:grid !important;grid-template-columns:116px minmax(0,1fr) !important;gap:12px !important;align-items:center !important;border-left:4px solid hsl(var(--ph-tag-hue,348) 70% 58%)}',
            ':root[data-phobos-layout="list"] .library_base_page_page .game_cell_data{padding-top:0 !important}',
            /* 4. Horizon Carousel */
            ':root[data-phobos-layout="carousel"] .library_base_page_page .game_carousel_widget .scrolling_outer{overflow-x:auto !important;overflow-y:visible !important;padding-bottom:14px !important}',
            ':root[data-phobos-layout="carousel"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{display:flex !important;flex-direction:row !important;gap:12px !important;width:max-content !important;min-width:100% !important;transform:none !important}',
            ':root[data-phobos-layout="carousel"] .library_base_page_page .game_cell{flex:0 0 210px !important;border-top:3px solid hsl(var(--ph-tag-hue,348) 70% 58%)}',
            /* 5. Ares Focus Deck */
            ':root[data-phobos-layout="focus-deck"] .library_base_page_page .game_carousel_widget .paddle_next,:root[data-phobos-layout="focus-deck"] .library_base_page_page .game_carousel_widget .paddle_prev,:root[data-phobos-layout="focus-deck"] .library_base_page_page .game_carousel_widget .scrollbar_outer{display:none !important}',
            ':root[data-phobos-layout="focus-deck"] .library_base_page_page .game_carousel_widget .scrolling_outer{overflow:visible !important}',
            ':root[data-phobos-layout="focus-deck"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{display:grid !important;grid-template-columns:repeat(auto-fill,minmax(280px,1fr)) !important;gap:14px !important;width:100% !important;transform:none !important;white-space:normal !important}',
            ':root[data-phobos-layout="focus-deck"] .library_base_page_page .game_cell{display:grid !important;grid-template-columns:126px minmax(0,1fr) !important;gap:12px !important;align-items:start !important;padding:12px !important;border-left:4px solid hsl(var(--ph-tag-hue,348) 70% 58%)}',
            /* PiP hover preview */
            '.game_thumb .gif_overlay{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .12s ease;z-index:4}',
            '.game_thumb.phobos-gif-active .gif_overlay{opacity:1}',
            '.game_thumb .gif_overlay img.phobos-gif-preview{width:100%;height:100%;object-fit:cover;display:block}',
            '.game_thumb.phobos-gif-active .gif_label{opacity:0}',
            '#phobos-hover-card{position:fixed;z-index:2147483645;width:min(300px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow-y:auto;background:var(--ph-panel,#1b1e26);color:var(--ph-fg,#f2f3f7);border:2px solid var(--ph-line,#555);border-radius:12px;padding:10px 12px;box-shadow:0 14px 36px rgba(0,0,0,.8);font-family:var(--ph-badge-font,system-ui,sans-serif);font-size:13px;line-height:1.4;box-sizing:border-box}',
            '#phobos-hover-card[hidden]{display:none}',
            '.phobos-pip-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;margin-bottom:8px;border-bottom:1px solid var(--ph-line,#383e4c);font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--ph-muted,#adb3c2)}',
            '#phobos-hover-card h3{margin:0 0 6px;font-size:15px;font-weight:800;line-height:1.25}',
            '#phobos-hover-card p{margin:0 0 8px;color:var(--ph-muted,#adb3c2);font-size:12px}',
            '.phobos-pip-tags{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 10px}',
            '#phobos-hover-card a.phobos-hover-more{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:28px;padding:4px 10px;border-radius:8px;border:1px solid var(--ph-line,#555);background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);font-weight:700;font-size:12px;text-decoration:none;box-sizing:border-box}',
            '#phobos-hover-card a.phobos-hover-more:hover{background:var(--ph-accent,#e45a72);border-color:var(--ph-accent,#e45a72);color:#fff}',
            /* /user/settings Phobos & Marte panel */
            '#phobos-account-settings-section{margin-top:24px;padding-top:18px;border-top:1px solid var(--ph-line,#383e4c)}',
            '.phobos-settings-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin:12px 0}',
            '.phobos-settings-field{display:grid;gap:4px}',
            '.phobos-settings-field label{font-size:12px;font-weight:700}',
            '.phobos-settings-field input,.phobos-settings-field select{min-height:30px;padding:4px 8px;border-radius:6px;border:1px solid var(--ph-line,#555);background:var(--ph-panel2,#242833);color:var(--ph-fg,#f2f3f7);font:inherit;box-sizing:border-box}',
            /* High Contrast WCAG AAA */
            ':root[data-phobos-theme="high-contrast"] .phobos-cmd-bar,:root[data-phobos-theme="high-contrast"] #phobos-hover-card,:root[data-phobos-theme="high-contrast"] #phobos-account-settings-section,:root[data-phobos-theme="high-contrast"] #phobos-top-jams-rss,:root[data-phobos-theme="high-contrast"] #phobos-bottom-rss-ticker,:root[data-phobos-theme="high-contrast"] #phobos-jam-wheel{background:#000;color:#fff;border:2px solid #fff}',
            ':root[data-phobos-theme="high-contrast"] .phobos-cmd-pill[aria-pressed="true"],:root[data-phobos-theme="high-contrast"] .phobos-cmd-btn.is-active,:root[data-phobos-theme="high-contrast"] .phobos-sec-action.is-active,:root[data-phobos-theme="high-contrast"] .phobos-badge.owned,:root[data-phobos-theme="high-contrast"] .phobos-ticker-tag{background:#ffea00;color:#000;border-color:#ffea00}',
            /* Marte interop */
            '.marte-result-tags{margin-top:6px;gap:4px}',
            'html.marte-modal-open #phobos-launcher-host{opacity:0;pointer-events:none}',
            /* Breakpoints */
            '@media(max-width:1199px){.phobos-wheel-stage{grid-template-columns:1fr}:root[data-phobos-layout="grid"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{grid-template-columns:repeat(auto-fill,minmax(165px,1fr)) !important}:root[data-phobos-layout="wall"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{grid-template-columns:repeat(auto-fill,minmax(135px,1fr)) !important}:root[data-phobos-layout="focus-deck"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{grid-template-columns:1fr !important}}',
            '@media(max-width:767px){.library_base_page_page .library_columns{display:flex;flex-direction:column}.library_base_page_page .library_sidebar{display:block;max-height:none;position:static}.phobos-mobile-jump{display:block}.hover_tools{opacity:1;position:static;display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}}',
            '@media(max-width:400px),(max-height:400px){.header_widget .primary_header{flex-wrap:wrap;gap:6px;padding:6px 8px}.header_widget .header_buttons{overflow-x:auto;max-width:100%;white-space:nowrap}.phobos-cmd-bar{padding:8px;gap:6px}.game_collection{padding:8px}:root[data-phobos-layout="grid"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list,:root[data-phobos-layout="wall"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list,:root[data-phobos-layout="focus-deck"] .library_base_page_page .game_carousel_widget .scrolling_inner.game_list{grid-template-columns:1fr !important;gap:10px !important}:root[data-phobos-layout="list"] .library_base_page_page .game_cell,:root[data-phobos-layout="focus-deck"] .library_base_page_page .game_cell{grid-template-columns:1fr !important}.game_thumb .phobos-thumb-download{right:6px;bottom:6px}.game_thumb .phobos-thumb-download a.button{min-height:24px;padding:4px 9px;font-size:11px}}'
        ].join('\\n');
    }

    function ensurePageStyles() {
        if (!document.head || typeof document.getElementById !== 'function') return;
        let styleEl = document.getElementById('phobos-page-styles');
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'phobos-page-styles';
            styleEl.textContent = buildPageRepairCSS();
            document.head.append(styleEl);
        }
    }

    function enhancePageLandmarks() {
        if (typeof document.querySelector !== 'function') return;
        const sidebar = document.querySelector('.library_sidebar');
        if (sidebar && !sidebar.getAttribute('role')) {
            sidebar.setAttribute('role', 'navigation');
            sidebar.setAttribute('aria-label', 'Library and collections navigation');
        }
        const primary = document.querySelector('.primary_column, .main_column, .feed_column');
        if (primary && !primary.getAttribute('role') && !document.querySelector('main, [role="main"]')) {
            primary.setAttribute('role', 'main');
        }
        document.querySelectorAll('.game_collection').forEach((section, index) => {
            const heading = section.querySelector(':scope > .list_header h2');
            if (heading) {
                if (!heading.id) heading.id = 'phobos-collection-heading-' + String(index + 1);
                section.setAttribute('aria-labelledby', heading.id);
            }
        });
    }

    function getSectionTitle(section) {
        const heading = section.querySelector(':scope > .list_header h2 .collection_title_wrap, :scope > .list_header h2 a, :scope > .list_header h2');
        return heading ? heading.textContent.replace(/View all|Permalink/g, '').trim() : 'Collection';
    }

    function ensurePageProgressBar() {
        if (hasMarte() || !document.documentElement || typeof document.getElementById !== 'function') return null;
        let bar = document.getElementById('phobos-page-progress');
        if (!bar) {
            bar = el('div', {
                id: 'phobos-page-progress',
                role: 'progressbar',
                'aria-label': 'Page loading progress',
                'aria-valuemin': '0',
                'aria-valuemax': '100'
            }, el('i'));
            document.documentElement.append(bar);
        }
        return bar;
    }

    function ensureSectionProgressBar(section) {
        if (!section || typeof section.querySelector !== 'function') return null;
        let bar = section.querySelector(':scope > .phobos-section-progress');
        if (!bar) {
            bar = el('div', {
                className: 'phobos-section-progress',
                role: 'progressbar',
                'aria-label': 'Section loading progress',
                'aria-valuemin': '0',
                'aria-valuemax': '100'
            }, el('i'));
            const header = section.querySelector(':scope > .list_header');
            if (header && typeof header.insertAdjacentElement === 'function') header.insertAdjacentElement('afterend', bar);
            else if (typeof section.prepend === 'function') section.prepend(bar);
        }
        return bar;
    }

    function ensureSectionControls(section) {
        let info = sectionState.get(section);
        if (!info) {
            info = {status: 'queued', loadBtn: null, collapseBtn: null, focusBtn: null, promise: null};
            sectionState.set(section, info);
        }
        const header = section.querySelector(':scope > .list_header');
        if (!header) return info;
        const target = header.querySelector('.list_tools') || header;
        const secTitle = getSectionTitle(section);

        let collapseBtn = target.querySelector('.phobos-sec-collapse');
        if (!collapseBtn) {
            const collapsed = section.classList && section.classList.contains('phobos-collapsed');
            collapseBtn = el('button', {
                type: 'button',
                className: 'phobos-sec-action phobos-sec-collapse',
                'aria-expanded': collapsed ? 'false' : 'true',
                'aria-label': (collapsed ? 'Expand ' : 'Collapse ') + secTitle,
                textContent: collapsed ? 'Expand' : 'Collapse'
            });
            collapseBtn.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                const isNowCollapsed = section.classList.toggle('phobos-collapsed');
                collapseBtn.setAttribute('aria-expanded', isNowCollapsed ? 'false' : 'true');
                collapseBtn.setAttribute('aria-label', (isNowCollapsed ? 'Expand ' : 'Collapse ') + getSectionTitle(section));
                collapseBtn.textContent = isNowCollapsed ? 'Expand' : 'Collapse';
                announce((isNowCollapsed ? 'Collapsed ' : 'Expanded ') + getSectionTitle(section));
            });
            target.prepend(collapseBtn);
        }

        let focusBtn = target.querySelector('.phobos-sec-focus');
        if (!focusBtn) {
            const isFocused = focusedSection === section;
            focusBtn = el('button', {
                type: 'button',
                className: isFocused ? 'phobos-sec-action phobos-sec-focus is-active' : 'phobos-sec-action phobos-sec-focus',
                'aria-pressed': isFocused ? 'true' : 'false',
                'aria-label': 'Focus on ' + secTitle,
                textContent: isFocused ? 'Focused' : 'Focus'
            });
            focusBtn.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                toggleSectionFocus(section);
            });
            target.prepend(focusBtn);
        }

        if (!hasMarte()) {
            let loadBtn = target.querySelector('.phobos-force-load-btn');
            if (!loadBtn) {
                loadBtn = el('button', {
                    type: 'button',
                    className: 'phobos-sec-action phobos-force-load-btn',
                    'aria-label': 'Load ' + secTitle + ' now',
                    textContent: info.status === 'done' ? 'Loaded' : info.status === 'loading' ? 'Loading…' : 'Load now',
                    disabled: info.status !== 'queued'
                });
                loadBtn.addEventListener('click', event => {
                    event.preventDefault();
                    event.stopPropagation();
                    forceLoadSection(section);
                });
                target.prepend(loadBtn);
            }
            info.loadBtn = loadBtn;
        }

        info.collapseBtn = collapseBtn;
        info.focusBtn = focusBtn;
        return info;
    }

    function setSectionCollapsed(section, collapsed) {
        if (!section || !section.classList) return;
        section.classList.toggle('phobos-collapsed', collapsed);
        const btn = section.querySelector('.phobos-sec-collapse');
        if (btn) {
            btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
            btn.setAttribute('aria-label', (collapsed ? 'Expand ' : 'Collapse ') + getSectionTitle(section));
            btn.textContent = collapsed ? 'Expand' : 'Collapse';
        }
    }

    function toggleSectionFocus(section) {
        const container = document.querySelector('.library_base_page_page') || document.body;
        if (focusedSection === section) {
            focusedSection = null;
            if (container && container.classList) container.classList.remove('phobos-focus-active');
            section.classList.remove('phobos-focused');
            announce('Showing all collections');
        } else {
            document.querySelectorAll('.game_collection.phobos-focused').forEach(s => s.classList.remove('phobos-focused'));
            focusedSection = section;
            setSectionCollapsed(section, false);
            section.classList.add('phobos-focused');
            if (container && container.classList) container.classList.add('phobos-focus-active');
            if (typeof section.scrollIntoView === 'function') section.scrollIntoView({behavior: 'smooth', block: 'start'});
            announce('Focused collection: ' + getSectionTitle(section));
        }
        syncFocusButtons();
        updateCollectionNavigator();
    }

    function syncFocusButtons() {
        if (typeof document.querySelectorAll !== 'function') return;
        document.querySelectorAll('.game_collection').forEach(section => {
            const active = focusedSection === section;
            const btn = section.querySelector('.phobos-sec-focus');
            if (btn) {
                btn.classList.toggle('is-active', active);
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
                btn.textContent = active ? 'Focused' : 'Focus';
            }
        });
    }

    function updateSectionButton(section, status) {
        const info = ensureSectionControls(section);
        info.status = status;
        if (!info.loadBtn) return;
        const secTitle = getSectionTitle(section);
        info.loadBtn.textContent = status === 'done' ? 'Loaded' : status === 'loading' ? 'Loading…' : 'Load now';
        info.loadBtn.setAttribute('aria-label', status === 'done' ? secTitle + ' loaded' : status === 'loading' ? 'Loading ' + secTitle : 'Load ' + secTitle + ' now');
        info.loadBtn.disabled = status !== 'queued';
        info.loadBtn.classList.toggle('is-active', status === 'loading');
    }

    function updateProgressBars() {
        if (typeof document.querySelectorAll !== 'function') return;
        const sections = [...document.querySelectorAll('.game_collection')];
        let totalUnits = 0;
        let doneUnits = 0;
        for (const section of sections) {
            ensureSectionControls(section);
            const imgs = [...section.querySelectorAll('.game_thumb img[data-lazy_src], .game_thumb img[src]')];
            const hasPendingPagination = Boolean(section.getAttribute('data-list_url'));
            const secTotal = imgs.length + (hasPendingPagination ? 1 : 0);
            if (!secTotal) continue;
            let secDone = 0;
            for (const img of imgs) {
                if (doneCardImages.has(img) || (img.getAttribute('src') && img.complete)) {
                    doneCardImages.add(img);
                    secDone++;
                }
            }
            if (!hasPendingPagination && sectionState.get(section)?.status === 'done') secDone += 1;
            totalUnits += secTotal;
            doneUnits += secDone;
            const ratio = Math.min(1, secDone / secTotal);
            const bar = ensureSectionProgressBar(section);
            if (bar) {
                bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
                if (bar.firstElementChild) bar.firstElementChild.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
                bar.classList.toggle('done', ratio >= 1 && !hasPendingPagination && sectionState.get(section)?.status === 'done');
            }
        }
        if (!hasMarte() && totalUnits > 0) {
            const pageRatio = Math.min(1, doneUnits / totalUnits);
            const allDone = sections.length > 0 && sections.every(s => sectionState.get(s)?.status === 'done');
            const pageBar = ensurePageProgressBar();
            if (pageBar) {
                pageBar.setAttribute('aria-valuenow', String(Math.round(pageRatio * 100)));
                if (pageBar.firstElementChild) pageBar.firstElementChild.style.transform = 'scaleX(' + pageRatio.toFixed(4) + ')';
                pageBar.classList.toggle('done', pageRatio >= 1 && allDone);
            }
        }
    }

    function hydrateImageWithTimeout(img) {
        return new Promise(resolve => {
            if (!img || doneCardImages.has(img)) {
                resolve();
                return;
            }
            const lazySrc = img.getAttribute('data-lazy_src');
            if (!lazySrc || (img.getAttribute('src') && img.complete)) {
                doneCardImages.add(img);
                img.classList.add('lazy_loaded');
                resolve();
                return;
            }
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                doneCardImages.add(img);
                img.classList.add('lazy_loaded');
                updateProgressBars();
                resolve();
            };
            const timer = setTimeout(finish, IMAGE_LOAD_TIMEOUT_MS);
            img.referrerPolicy = 'no-referrer';
            img.decoding = 'async';
            img.loading = 'eager';
            img.addEventListener('load', finish, {once: true});
            img.addEventListener('error', finish, {once: true});
            img.setAttribute('src', lazySrc);
            if (img.complete) finish();
        });
    }

    async function hydrateSectionImages(section) {
        const imgs = [...section.querySelectorAll('.game_thumb img[data-lazy_src]')].filter(img => !doneCardImages.has(img));
        let index = 0;
        const worker = async () => {
            while (index < imgs.length) {
                const img = imgs[index++];
                await hydrateImageWithTimeout(img);
            }
        };
        const workers = [];
        for (let i = 0; i < Math.min(MAX_CONCURRENT_ROW_IMAGES, imgs.length); i++) workers.push(worker());
        await Promise.all(workers);
    }

    async function fetchCollectionMoreGames(section) {
        const listUrl = section.getAttribute('data-list_url');
        if (!listUrl || !listUrl.includes('/more-games/') || typeof fetch !== 'function') return;
        const listEl = section.querySelector('.game_list');
        if (!listEl) return;
        const existingIds = new Set([...listEl.querySelectorAll('.game_cell')].map(c => c.getAttribute('data-game_id')).filter(Boolean));
        let nextPage = 2;
        for (let step = 0; step < MAX_COLLECTION_PAGES && nextPage !== null; step++) {
            try {
                const url = new URL(listUrl, location.origin);
                url.searchParams.set('page', String(nextPage));
                const res = await fetch(url.toString(), {credentials: 'same-origin'});
                if (!res.ok) break;
                const contentType = (res.headers.get('content-type') || '').toLowerCase();
                let html = '';
                let explicitNext = nextPage + 1;
                if (contentType.includes('application/json')) {
                    const data = await res.json();
                    html = typeof data.content === 'string' ? data.content : (typeof data.html === 'string' ? data.html : '');
                    if (data.num_items === 0 || !html.trim()) break;
                    if (typeof data.next_page === 'number') explicitNext = data.next_page;
                    else if (data.has_more === false) explicitNext = null;
                } else if (contentType.includes('text/html') || !contentType) {
                    html = await res.text();
                } else {
                    break;
                }
                if (!html.trim()) break;
                const doc = new DOMParser().parseFromString(html, 'text/html');
                const newCells = [...doc.querySelectorAll('.game_cell')];
                if (!newCells.length) break;
                let added = 0;
                const loadMoreCell = listEl.querySelector('.load_more_cell');
                for (const cell of newCells) {
                    const gid = cell.getAttribute('data-game_id');
                    if (gid && existingIds.has(gid)) continue;
                    if (gid) existingIds.add(gid);
                    const imported = document.importNode(cell, true);
                    if (loadMoreCell) listEl.insertBefore(imported, loadMoreCell);
                    else listEl.append(imported);
                    enhanceCell(imported);
                    added++;
                }
                if (!added) break;
                nextPage = explicitNext;
                updateProgressBars();
            } catch (_error) {
                break;
            }
        }
        const loadMoreCell = listEl.querySelector('.load_more_cell');
        if (loadMoreCell) loadMoreCell.remove();
        section.removeAttribute('data-list_url');
    }

    async function loadCollectionSection(section, userForced = false) {
        const info = ensureSectionControls(section);
        if (info.status === 'done') return;
        if (info.promise) return info.promise;
        updateSectionButton(section, 'loading');
        if (userForced) announce('Loading ' + getSectionTitle(section));
        info.promise = (async () => {
            await fetchCollectionMoreGames(section);
            section.querySelectorAll('.game_cell').forEach(enhanceCell);
            updateProgressBars();
            await hydrateSectionImages(section);
            updateSectionButton(section, 'done');
            updateProgressBars();
            updateCollectionNavigator();
            logPhobos('Section completed: ' + getSectionTitle(section));
            if (userForced) {
                announce('Loaded ' + getSectionTitle(section) + ', ' + String(section.querySelectorAll('.game_cell').length) + ' items');
            }
        })();
        try {
            await info.promise;
        } finally {
            info.promise = null;
        }
    }

    function forceLoadSection(section) {
        const info = ensureSectionControls(section);
        if (info.status !== 'queued') return;
        if (!prioritySections.includes(section)) prioritySections.unshift(section);
        loadCollectionSection(section, true);
    }

    async function runCollectionsTopDown() {
        if (collectionRunnerActive || typeof document.querySelectorAll !== 'function') return;
        const sections = [...document.querySelectorAll('.game_collection')];
        if (!sections.length) return;
        collectionRunnerActive = true;
        try {
            while (true) {
                let next = null;
                while (prioritySections.length) {
                    const candidate = prioritySections.shift();
                    if (candidate && candidate.isConnected && sectionState.get(candidate)?.status === 'queued') {
                        next = candidate;
                        break;
                    }
                }
                if (!next) {
                    next = [...document.querySelectorAll('.game_collection')].find(
                        sec => ensureSectionControls(sec).status === 'queued'
                    ) || null;
                }
                if (!next) break;
                await loadCollectionSection(next, false);
            }
        } finally {
            collectionRunnerActive = false;
            updateProgressBars();
        }
    }

    function applyCardFilter(cell) {
        if (!cell || !cell.classList) return false;
        const title = (cell.querySelector('.title, .object_title')?.textContent || '').toLowerCase();
        const author = (cell.querySelector('.game_author, .user_row, .event_source_user')?.textContent || '').toLowerCase();
        const gameId = (cell.getAttribute('data-game_id') || '').toLowerCase();
        const tags = extractCellTags(cell);
        const q = filterQuery.trim().toLowerCase();
        const matchesQuery = !q || title.includes(q) || author.includes(q) || gameId.includes(q) || tags.some(t => t.includes(q));
        const isOwned = Boolean(cell.closest('.purchased_games_widget') || cell.querySelector('a.button[href*="/download/"]'));
        const isRated = Boolean(cell.querySelector('.library_current_rating_widget, .game_rating'));
        const isGif = Boolean(cell.querySelector('.gif_overlay[data-gif], .gif_label'));
        const matchesKind = filterKind === 'all' ||
            (filterKind === 'owned' && isOwned) ||
            (filterKind === 'rated' && isRated) ||
            (filterKind === 'gif' && isGif);
        const matchesTag = !filterTag || tags.includes(filterTag);
        const visible = matchesQuery && matchesKind && matchesTag;
        cell.classList.toggle('phobos-filtered-out', !visible);
        return visible && !cell.classList.contains('marte-hidden');
    }

    function refreshTagFilterSelect() {
        if (typeof document.getElementById !== 'function' || typeof document.querySelectorAll !== 'function') return;
        const select = document.getElementById('phobos-cmd-tag');
        if (!select) return;
        const tagSet = new Set();
        document.querySelectorAll('.game_cell').forEach(cell => {
            extractCellTags(cell).forEach(t => tagSet.add(t));
        });
        const sorted = [...tagSet].sort((a, b) => a.localeCompare(b));
        const previous = filterTag;
        select.replaceChildren(
            el('option', {value: '', textContent: 'All tags (' + String(sorted.length) + ')'}),
            ...sorted.map(tag => el('option', {value: tag, textContent: tag}))
        );
        if (previous && sorted.includes(previous)) select.value = previous;
        else {
            filterTag = '';
            select.value = '';
        }
    }

    function applyAllFilters() {
        if (typeof document.querySelectorAll !== 'function') return;
        refreshTagFilterSelect();
        const hasActiveFilter = Boolean(filterQuery.trim() || filterKind !== 'all' || filterTag);
        document.querySelectorAll('.game_collection').forEach(section => {
            const cells = [...section.querySelectorAll('.game_cell')];
            if (!cells.length) return;
            let shownCount = 0;
            for (const cell of cells) {
                if (applyCardFilter(cell)) shownCount++;
            }
            if (hasActiveFilter) section.classList.toggle('phobos-filtered-out', shownCount === 0);
            else section.classList.remove('phobos-filtered-out');
        });
        document.querySelectorAll('.game_cell').forEach(cell => {
            if (!cell.closest('.game_collection')) applyCardFilter(cell);
        });
        updateCollectionNavigator();
    }

    function updateCollectionNavigator() {
        if (typeof document.querySelectorAll !== 'function') return;
        const sections = [...document.querySelectorAll('.game_collection')];
        if (!sections.length) return;
        const navList = document.getElementById('phobos-nav-list');
        const mobileSelect = document.getElementById('phobos-mobile-jump');
        if (navList) navList.replaceChildren();
        if (mobileSelect) {
            mobileSelect.replaceChildren(el('option', {value: '', textContent: 'Jump to collection…'}));
        }
        sections.forEach((sec, idx) => {
            if (!sec.id) sec.id = 'phobos-section-' + String(idx + 1);
            const label = getSectionTitle(sec);
            const count = sec.querySelectorAll('.game_cell:not(.phobos-filtered-out):not(.marte-hidden)').length;
            if (navList) {
                const jumpBtn = el('button', {
                    type: 'button',
                    className: 'phobos-nav-jump',
                    textContent: label,
                    title: label
                });
                jumpBtn.addEventListener('click', () => {
                    setSectionCollapsed(sec, false);
                    if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({behavior: 'smooth', block: 'start'});
                    announce('Jumped to ' + label);
                });
                const focusMini = el('button', {
                    type: 'button',
                    className: focusedSection === sec ? 'phobos-sec-action is-active' : 'phobos-sec-action',
                    'aria-pressed': focusedSection === sec ? 'true' : 'false',
                    'aria-label': 'Focus ' + label,
                    textContent: 'Focus'
                });
                focusMini.addEventListener('click', () => toggleSectionFocus(sec));
                navList.append(el('li', {className: 'phobos-nav-item'},
                    jumpBtn,
                    el('span', {className: 'phobos-nav-count', textContent: String(count)}),
                    focusMini
                ));
            }
            if (mobileSelect) {
                mobileSelect.append(el('option', {value: sec.id, textContent: label + ' (' + String(count) + ')'}));
            }
        });
    }

    function ensureCommandBarAndNavigator() {
        if (typeof document.querySelector !== 'function') return;
        const primary = document.querySelector('.primary_column, .main_column');
        if (primary && !document.getElementById('phobos-cmd-bar')) {
            const searchInput = el('input', {
                type: 'search',
                id: 'phobos-cmd-search',
                className: 'phobos-cmd-search',
                placeholder: 'Filter by title, creator, tag, or #ID…',
                'aria-label': 'Filter items by title, creator, tag, or ID'
            });
            searchInput.addEventListener('input', () => {
                filterQuery = searchInput.value;
                applyAllFilters();
            });

            const tagSelect = el('select', {
                id: 'phobos-cmd-tag',
                className: 'phobos-cmd-select',
                'aria-label': 'Filter by tag'
            }, el('option', {value: '', textContent: 'All tags'}));
            tagSelect.addEventListener('change', () => {
                filterTag = tagSelect.value;
                applyAllFilters();
                announce(filterTag ? 'Filtered by tag ' + filterTag : 'Cleared tag filter');
            });

            const kindDefs = [
                ['all', 'All'],
                ['owned', 'Owned'],
                ['rated', 'Rated'],
                ['gif', 'GIFs']
            ];
            const pillButtons = kindDefs.map(([kind, text]) => {
                const btn = el('button', {
                    type: 'button',
                    className: 'phobos-cmd-pill',
                    'aria-pressed': filterKind === kind ? 'true' : 'false',
                    textContent: text
                });
                btn.addEventListener('click', () => {
                    filterKind = kind;
                    pillButtons.forEach(b => b.setAttribute('aria-pressed', 'false'));
                    btn.setAttribute('aria-pressed', 'true');
                    applyAllFilters();
                    announce('Showing ' + text + ' items');
                });
                return btn;
            });

            const layoutSelect = el('select', {
                id: 'phobos-cmd-layout',
                className: 'phobos-cmd-select',
                'aria-label': 'Library layout mode'
            },
                el('option', {value: 'grid', textContent: 'Stickney Grid'}),
                el('option', {value: 'wall', textContent: 'Regolith Wall'}),
                el('option', {value: 'list', textContent: 'Details List'}),
                el('option', {value: 'carousel', textContent: 'Horizon Carousel'}),
                el('option', {value: 'focus-deck', textContent: 'Ares Focus Deck'})
            );
            layoutSelect.value = currentPrefs.layout;
            layoutSelect.addEventListener('change', async () => {
                await saveUiPrefs({...currentPrefs, layout: layoutSelect.value});
                announce('Switched layout to ' + layoutSelect.options[layoutSelect.selectedIndex].text);
            });

            const expandBtn = el('button', {type: 'button', className: 'phobos-cmd-btn', textContent: 'Expand all'});
            expandBtn.addEventListener('click', () => {
                document.querySelectorAll('.game_collection').forEach(s => setSectionCollapsed(s, false));
                announce('Expanded all collections');
            });
            const collapseBtn = el('button', {type: 'button', className: 'phobos-cmd-btn', textContent: 'Collapse all'});
            collapseBtn.addEventListener('click', () => {
                document.querySelectorAll('.game_collection').forEach(s => setSectionCollapsed(s, true));
                announce('Collapsed all collections');
            });

            const mobileSelect = el('select', {
                id: 'phobos-mobile-jump',
                className: 'phobos-cmd-select phobos-mobile-jump',
                'aria-label': 'Jump to collection'
            });
            mobileSelect.addEventListener('change', () => {
                if (!mobileSelect.value) return;
                const targetSec = document.getElementById(mobileSelect.value);
                if (targetSec) {
                    setSectionCollapsed(targetSec, false);
                    if (typeof targetSec.scrollIntoView === 'function') targetSec.scrollIntoView({behavior: 'smooth', block: 'start'});
                }
            });

            const cmdBar = el('div', {
                id: 'phobos-cmd-bar',
                className: 'phobos-cmd-bar',
                role: 'region',
                'aria-label': 'View and filter controls'
            },
                el('div', {className: 'phobos-cmd-group'}, searchInput, tagSelect, ...pillButtons),
                el('div', {className: 'phobos-cmd-group'}, layoutSelect, expandBtn, collapseBtn)
            );
            primary.prepend(cmdBar, mobileSelect);
        }

        const sidebar = document.querySelector('.library_sidebar');
        if (sidebar && document.querySelector('.game_collection') && !document.getElementById('phobos-nav-box')) {
            const navBox = el('div', {id: 'phobos-nav-box', className: 'phobos-nav-box'},
                el('h3', {className: 'phobos-nav-heading', textContent: 'Collections'}),
                el('ul', {id: 'phobos-nav-list', className: 'phobos-nav-list'})
            );
            sidebar.append(navBox);
        }
        updateCollectionNavigator();
    }

    function buildWheelSvg(mode, nowFixed, calcWeek) {
        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', '0 0 240 240');
        svg.setAttribute('class', 'phobos-wheel-svg');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', mode === 'fixed13'
            ? 'International Fixed 13-Month Calendar Wheel'
            : mode === 'wheel-calc'
                ? 'Rotatable Week and Day Calculator Wheel'
                : 'Wheel of the Year Solar and Lunation Dial');

        const mk = (tag, attrs) => {
            const n = document.createElementNS(svgNS, tag);
            for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
            return n;
        };

        const sectors = mode === 'fixed13' ? FIXED_MONTHS : GREGORIAN_MONTHS;
        const count = sectors.length;
        const cx = 120;
        const cy = 120;
        const rOuter = 112;
        const rInner = mode === 'wheel-calc' ? 46 : 38;
        const activeIdx = mode === 'fixed13'
            ? nowFixed.monthIndex
            : ((new Date().getUTCMonth() + Math.floor(currentPrefs.calcWeekOffset / 4)) % 12 + 12) % 12;

        svg.append(mk('circle', {cx, cy, r: rOuter, fill: 'none', stroke: 'var(--ph-line, #555)', 'stroke-width': 2}));
        svg.append(mk('circle', {cx, cy, r: rInner, fill: 'var(--ph-panel2, #242833)', stroke: 'var(--ph-line, #555)', 'stroke-width': 1.5}));

        for (let i = 0; i < count; i++) {
            const a0 = (i / count) * Math.PI * 2 - Math.PI / 2;
            const a1 = ((i + 1) / count) * Math.PI * 2 - Math.PI / 2;
            const x1 = cx + Math.cos(a0) * rInner;
            const y1 = cy + Math.sin(a0) * rInner;
            const x2 = cx + Math.cos(a0) * rOuter;
            const y2 = cy + Math.sin(a0) * rOuter;
            svg.append(mk('line', {
                x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1),
                stroke: i === activeIdx ? 'var(--ph-accent, #e45a72)' : 'var(--ph-line, #444)',
                'stroke-width': i === activeIdx ? 2.5 : 1
            }));

            const mid = (a0 + a1) / 2;
            const rLabel = (rInner + rOuter) / 2;
            const tx = cx + Math.cos(mid) * rLabel;
            const ty = cy + Math.sin(mid) * rLabel;
            const txt = mk('text', {
                x: tx.toFixed(1), y: ty.toFixed(1),
                'text-anchor': 'middle', 'dominant-baseline': 'central',
                fill: i === activeIdx ? 'var(--ph-accent, #e45a72)' : 'var(--ph-fg, #f2f3f7)',
                'font-size': count === 13 ? '7.5' : '8.5',
                'font-weight': i === activeIdx ? '800' : '600'
            });
            txt.textContent = mode === 'fixed13' ? sectors[i].slice(0, 3) : sectors[i];
            svg.append(txt);
        }

        const pointerAngle = mode === 'wheel-calc'
            ? ((calcWeek - 1) / 52) * Math.PI * 2 - Math.PI / 2
            : (activeIdx / count) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(pointerAngle) * (rOuter - 8);
        const py = cy + Math.sin(pointerAngle) * (rOuter - 8);
        svg.append(mk('line', {x1: cx, y1: cy, x2: px.toFixed(1), y2: py.toFixed(1), stroke: 'var(--ph-good, #80c995)', 'stroke-width': 2.5}));

        const centerLabel = mk('text', {
            x: cx, y: cy - 4, 'text-anchor': 'middle', fill: 'var(--ph-fg, #f2f3f7)', 'font-size': '10', 'font-weight': '800'
        });
        centerLabel.textContent = mode === 'wheel-calc' ? 'W' + String(calcWeek) : (mode === 'fixed13' ? '13×28' : 'SOLAR');
        const centerSub = mk('text', {
            x: cx, y: cy + 10, 'text-anchor': 'middle', fill: 'var(--ph-muted, #adb3c2)', 'font-size': '8'
        });
        centerSub.textContent = mode === 'wheel-calc' ? 'Dial' : nowFixed.label;
        svg.append(centerLabel, centerSub);
        return svg;
    }

    function installJamCalendarWheel() {
        if (typeof document.querySelector !== 'function' || typeof document.querySelectorAll !== 'function') return;
        const isJamsPage = location.pathname.startsWith('/jams') || Boolean(document.querySelector('.jam_cell, .browse_jams_page'));
        const anchor = document.querySelector('.browse_header, .jams_header, .main_column .game_section');
        if (!isJamsPage || !anchor) return;

        let wheel = document.getElementById('phobos-jam-wheel');
        if (!wheel) {
            wheel = el('section', {id: 'phobos-jam-wheel', 'data-wheel-mode': 'ring', 'aria-label': 'Jam calendar wheel'});
            anchor.insertAdjacentElement('afterend', wheel);
        }

        const nowFixed = toFixed13Date(new Date());
        const calcWeek = ((nowFixed.week + currentPrefs.calcWeekOffset - 1) % 52 + 52) % 52 + 1;
        const jamCount = document.querySelectorAll('.jam_cell').length;

        const modeSelect = el('select', {
            className: 'phobos-cmd-select',
            'aria-label': 'Jam calendar wheel layout'
        },
            el('option', {value: 'wheel-year', textContent: '1. Wheel of the Year'}),
            el('option', {value: 'wheel-calc', textContent: '2. Rotatable Week/Day Dial'}),
            el('option', {value: 'fixed13', textContent: '3. Fixed 13-Month Ring'})
        );
        modeSelect.value = currentPrefs.calendarMode;
        modeSelect.addEventListener('change', async () => {
            await saveUiPrefs({...currentPrefs, calendarMode: modeSelect.value});
            logPhobos('Jam calendar wheel mode -> ' + modeSelect.value);
            installJamCalendarWheel();
            announce('Switched jam calendar to ' + modeSelect.options[modeSelect.selectedIndex].text);
        });

        const stepBackBtn = el('button', {type: 'button', className: 'phobos-cmd-btn', textContent: '-1w'});
        stepBackBtn.addEventListener('click', async () => {
            await saveUiPrefs({...currentPrefs, calcWeekOffset: currentPrefs.calcWeekOffset - 1});
            installJamCalendarWheel();
        });
        const stepFwdBtn = el('button', {type: 'button', className: 'phobos-cmd-btn', textContent: '+1w'});
        stepFwdBtn.addEventListener('click', async () => {
            await saveUiPrefs({...currentPrefs, calcWeekOffset: currentPrefs.calcWeekOffset + 1});
            installJamCalendarWheel();
        });

        const ring = el('div', {className: 'phobos-wheel-ring', role: 'list'});
        const entries = currentPrefs.calendarMode === 'fixed13'
            ? FIXED_MONTHS.map((name, idx) => ({
                label: String(idx + 1) + '. ' + name,
                sub: '28d Fixed',
                active: idx === nowFixed.monthIndex
            }))
            : GREGORIAN_MONTHS.map((name, idx) => ({
                label: name,
                sub: currentPrefs.calendarMode === 'wheel-calc' ? 'Offset ' + String(currentPrefs.calcWeekOffset) + 'w' : 'Solar arc',
                active: idx === new Date().getUTCMonth()
            }));
        entries.forEach(entry => {
            ring.append(el('div', {className: entry.active ? 'phobos-wheel-month is-current' : 'phobos-wheel-month', role: 'listitem'},
                el('strong', {textContent: entry.label}),
                el('span', {style: {color: 'var(--ph-muted)'}, textContent: entry.sub})
            ));
        });

        const svgDial = buildWheelSvg(currentPrefs.calendarMode, nowFixed, calcWeek);
        const stage = el('div', {className: 'phobos-wheel-stage'}, svgDial, ring);

        const header = el('div', {className: 'phobos-wheel-header'},
            el('strong', {
                textContent: nowFixed.label + ' · Week ' + String(calcWeek) + '/52 · ' + String(jamCount) + ' jams visible'
            }),
            el('div', {className: 'phobos-cmd-group'}, modeSelect, stepBackBtn, stepFwdBtn)
        );
        const jamList = el('section', {className: 'phobos-calendar-jams', 'aria-label': 'Jam feed events'},
            el('h3', {textContent: 'Jams from itch.io'}),
            el('p', {className: 'phobos-calendar-jams-status', role: 'status', 'aria-live': 'polite', textContent: 'Loading jam feed…'})
        );
        if (Array.isArray(jamRibbonCache.items)) renderCalendarJamItems(jamList, jamRibbonCache.items);
        else fetchSameOriginFeedItems('/jams', 12).then(items => {
            jamRibbonCache.items = items;
            if (wheel.isConnected) renderCalendarJamItems(jamList, items);
        });
        wheel.replaceChildren(header, stage, jamList);
    }

    function renderCalendarJamItems(container, items) {
        if (!items) {
            const status = container.querySelector('.phobos-calendar-jams-status');
            if (status) status.textContent = 'The jam feed could not be loaded. Reload the page to retry.';
            return;
        }
        if (!items.length) {
            const status = container.querySelector('.phobos-calendar-jams-status');
            if (status) status.textContent = 'No jam events were found in the feed.';
            return;
        }
        container.replaceChildren(
            el('h3', {textContent: 'Jams from itch.io'}),
            el('ul', null, ...items.map(item => el('li', null,
                el('a', {href: item.href, textContent: item.title}),
                item.date ? el('span', {className: 'phobos-calendar-jam-date', textContent: ' · ' + item.date}) : null,
                item.tags?.length ? el('span', {className: 'phobos-calendar-jam-tags', textContent: ' · ' + item.tags.map(tag => '#' + tag).join(' ')}) : null
            )))
        );
    }

    async function fetchSameOriginFeedItems(pathUrl, limit = 12) {
        if (typeof fetch !== 'function') return null;
        try {
            const target = new URL(pathUrl, location.origin).toString();
            logPhobos('Idle prefetching ' + pathUrl);
            const res = await fetch(target, {credentials: 'same-origin'});
            if (!res.ok) return null;
            const html = await res.text();
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const out = [];
            doc.querySelectorAll('.event_row, .jam_cell').forEach(row => {
                if (out.length >= limit) return;
                const link = row.querySelector('.object_title, .title a, a[href*="/jam/"]');
                const title = (link ? link.textContent : '').trim().replace(/\\s+/g, ' ').slice(0, 90);
                if (!title) return;
                let href = link && link.getAttribute('href') ? new URL(link.getAttribute('href'), location.origin).href : location.href;
                if (new URL(href).origin !== location.origin) href = location.origin + '/jams';
                const dateNode = row.querySelector('time, .jam_dates, .jam_date, .date');
                const date = dateNode ? (dateNode.getAttribute('datetime') || dateNode.textContent || '').trim().slice(0, 100) : '';
                const tags = [...row.querySelectorAll('.object_tags .tag, [data-marte-tag]')].slice(0, 2)
                    .map(t => (t.dataset && t.dataset.marteTag ? t.dataset.marteTag : t.textContent || '').replace(/^#/, '').trim()).filter(Boolean);
                out.push({title, href, date, tags});
            });
            return out;
        } catch (_error) {
            return null;
        }
    }

    function resolveTickerScope() {
        if (currentPrefs.tickerScope !== 'current') return currentPrefs.tickerScope;
        const p = location.pathname || '';
        if (p.startsWith('/featured-games-feed')) return 'featured';
        if (p.startsWith('/feed')) return 'global';
        return 'my_feed';
    }

    function installTickerMotion(track) {
        if (!track || track.dataset.phobosTickerMotion === '1') return;
        track.dataset.phobosTickerMotion = '1';
        let hovering = false;
        let speed = 0;
        let offset = 0;
        let lastTime = 0;
        const measure = () => {
            const rect = track.firstElementChild?.firstElementChild?.getBoundingClientRect();
            track._phobosLoopWidth = currentPrefs.writingMode.startsWith('vertical-') ? (rect?.height || 0) : (rect?.width || 0);
            if (track._phobosLoopWidth) offset %= track._phobosLoopWidth;
        };
        track._phobosMeasureTicker = measure;
        measure();
        if (typeof ResizeObserver === 'function' && track.firstElementChild) {
            track._phobosTickerResizeObserver = new ResizeObserver(measure);
            track._phobosTickerResizeObserver.observe(track.firstElementChild.firstElementChild || track.firstElementChild);
            track._phobosTickerResizeObserver.observe(track);
        }
        const setHover = value => { hovering = value; };
        track.addEventListener('pointerenter', () => setHover(true));
        track.addEventListener('pointerleave', () => setHover(false));
        track.addEventListener('focusin', () => setHover(true));
        track.addEventListener('focusout', event => {
            if (!event.relatedTarget || !track.contains(event.relatedTarget)) setHover(false);
        });
        const reducedMotion = typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
        const requestFrame = window.requestAnimationFrame || (callback => window.setTimeout(() => callback(Date.now()), 16));
        const step = time => {
            if (!track.isConnected) return;
            const delta = lastTime ? Math.min(100, time - lastTime) : 0;
            lastTime = time;
            const isJams = track.closest('#phobos-top-jams-rss');
            const visible = isJams ? currentPrefs.showJamTicker : currentPrefs.showFeedTicker;
            const paused = !visible || currentPrefs.tickerPaused || document.hidden || track.closest('[hidden]') || reducedMotion?.matches;
            const target = paused ? 0 : hovering ? 4 : 22;
            speed = paused ? 0 : speed + (target - speed) * Math.min(1, delta / 900);
            const loopWidth = track._phobosLoopWidth || 0;
            const loop = track.firstElementChild;
            const vertical = currentPrefs.writingMode.startsWith('vertical-');
            const clientLength = vertical ? track.clientHeight : track.clientWidth;
            if (loopWidth > 0 && loopWidth <= clientLength) {
                if (loop) loop.style.transform = 'translate3d(0,0,0)';
                offset = 0;
            } else if (loopWidth > 0 && speed > 0.05 && delta > 0) {
                offset = (offset + speed * delta / 1000) % loopWidth;
                if (loop) loop.style.transform = vertical
                    ? 'translate3d(0,' + String(-offset) + 'px,0)'
                    : 'translate3d(' + String(-offset) + 'px,0,0)';
            }
            requestFrame(step);
        };
        requestFrame(step);
    }

    function renderTickerItems(track, itemNodes) {
        const row = el('div', {className: 'phobos-ticker-items'}, ...itemNodes);
        const duplicate = row.cloneNode(true);
        duplicate.setAttribute('aria-hidden', 'true');
        duplicate.querySelectorAll('a').forEach(link => { link.tabIndex = -1; });
        const loop = el('div', {className: 'phobos-ticker-loop'}, row, duplicate);
        track.replaceChildren(loop);
        if (track.dataset.phobosTickerMotion === '1') {
            track._phobosTickerResizeObserver?.disconnect();
            track._phobosTickerResizeObserver?.observe(row);
            track._phobosTickerResizeObserver?.observe(track);
            track._phobosMeasureTicker?.();
        } else installTickerMotion(track);
    }

    function installProfileContextMenu() {
        const root = document.documentElement;
        if (!root || root.dataset.phobosProfileContextMenu === '1') return;
        root.dataset.phobosProfileContextMenu = '1';
        document.addEventListener('contextmenu', event => {
            const target = event.target instanceof Element ? event.target : null;
            const selection = typeof window.getSelection === 'function' ? String(window.getSelection() || '').trim() : '';
            if (!target || selection || target.closest('a,button,input,textarea,select,option,[contenteditable="true"],img,video,audio,canvas,iframe,object,embed')) return;
            const menuWrap = document.querySelector('.drop_menu_wrap');
            const menuToggle = menuWrap?.querySelector('.menu_tick');
            if (!menuToggle || menuToggle.getAttribute('aria-expanded') === 'true' || menuWrap.classList.contains('open')) return;
            event.preventDefault();
            menuToggle.click();
        }, true);
    }

    function installPhobosPageControls() {
        installProfileContextMenu();
        const themeForm = document.querySelector('.theme_toggle_form');
        const themeButton = themeForm?.querySelector('button');
        if (themeForm && themeButton) {
            themeForm.classList.add('phobos-theme-control');
            themeButton.type = 'button';
            themeButton.setAttribute('aria-label', 'Switch Phobos between light and dark themes');
            themeButton.title = 'Switch Phobos theme';
        }
        const root = document.documentElement;
        if (root && root.dataset.phobosNativeThemeControl !== '1') {
            root.dataset.phobosNativeThemeControl = '1';
            document.addEventListener('click', event => {
                const target = event.target instanceof Element ? event.target : null;
                const button = target?.closest('.theme_toggle_form button');
                if (!button) return;
                event.preventDefault();
                const nextTheme = currentPrefs.theme === 'phobos-light' ? 'phobos-dark' : 'phobos-light';
                saveUiPrefs({...currentPrefs, theme: nextTheme});
            }, true);
            document.addEventListener('submit', event => {
                const form = event.target instanceof Element ? event.target.closest('.theme_toggle_form') : null;
                if (form) event.preventDefault();
            }, true);
        }

        const sidebarSelector = '.library_sidebar, .browse_sidebar, .index_sidebar, .sidebar_browse, .right_col.column';
        const candidates = [...document.querySelectorAll(sidebarSelector)];
        const sidebars = candidates.filter(sidebar => !candidates.some(other => other !== sidebar && other.contains(sidebar)));
        for (const sidebar of sidebars) {
            if (sidebar.querySelector(':scope > .phobos-sidebar-toggle')) continue;
            const toggle = el('button', {
                type: 'button', className: 'phobos-sidebar-toggle',
                'aria-expanded': sidebar.classList.contains('phobos-sidebar-collapsed') ? 'false' : 'true',
                textContent: sidebar.classList.contains('phobos-sidebar-collapsed') ? 'Show sidebar' : 'Collapse sidebar'
            });
            toggle.addEventListener('click', () => {
                const collapsed = sidebar.classList.toggle('phobos-sidebar-collapsed');
                toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
                toggle.textContent = collapsed ? 'Show sidebar' : 'Collapse sidebar';
            });
            sidebar.prepend(toggle);
        }

        const purchaseSelector = '.header_buy_row, .game_purchase, .purchase_banner, #game_purchase, .buy_row';
        const purchaseCandidates = [...document.querySelectorAll(purchaseSelector)];
        const purchasePanels = purchaseCandidates.filter(panel =>
            !purchaseCandidates.some(other => other !== panel && other.contains(panel))
        );
        for (const panel of purchasePanels) {
            if (panel.querySelector(':scope > .phobos-purchase-toggle')) continue;
            const toggle = el('button', {
                type: 'button', className: 'phobos-purchase-toggle',
                'aria-expanded': panel.classList.contains('phobos-purchase-collapsed') ? 'false' : 'true',
                textContent: panel.classList.contains('phobos-purchase-collapsed') ? 'Expand purchase header' : 'Collapse purchase header'
            });
            toggle.addEventListener('click', () => {
                const collapsed = panel.classList.toggle('phobos-purchase-collapsed');
                toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
                toggle.textContent = collapsed ? 'Expand purchase header' : 'Collapse purchase header';
            });
            panel.prepend(toggle);
        }
    }

    function syncTickerReservedSpace() {
        const root = document.documentElement;
        let changed = false;
        const spaceFor = (barId, spaceId, edge) => {
            const bar = document.getElementById(barId);
            const space = document.getElementById(spaceId);
            if (!bar || !space) return 0;
            const hidden = bar.hasAttribute('hidden');
            const height = hidden ? 0 : Math.ceil(bar.getBoundingClientRect?.().height || 32);
            const cssHeight = String(height) + 'px';
            if (space.style.height !== cssHeight) space.style.height = cssHeight;
            if (tickerSpaceState[edge] !== height) {
                tickerSpaceState[edge] = height;
                changed = true;
            }
            return height;
        };
        spaceFor('phobos-top-jams-rss', 'phobos-top-jams-space', 'top');
        const bottomHeight = spaceFor('phobos-bottom-rss-ticker', 'phobos-bottom-rss-space', 'bottom');
        if (root?.style?.setProperty) root.style.setProperty('--phobos-feed-ticker-reserve', String(bottomHeight) + 'px');
        if (changed && typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            document.dispatchEvent(new CustomEvent('phobos:ticker-layout-changed'));
        }
    }

    async function installTickers() {
        if (!document.body || typeof document.createElement !== 'function') return;
        document.body.classList.toggle('phobos-tickers-active', Boolean(currentPrefs.showJamTicker || currentPrefs.showFeedTicker));

        let topBar = document.getElementById('phobos-top-jams-rss');
        if (!topBar) {
            const topTrack = el('div', {className: 'phobos-ticker-track'});
            const topHide = el('button', {type: 'button', className: 'phobos-ticker-ctrl', textContent: 'Hide', 'aria-label': 'Hide running jams scroller'});
            topHide.addEventListener('click', () => saveUiPrefs({...currentPrefs, showJamTicker: false}));
            topBar = el('div', {id: 'phobos-top-jams-rss', role: 'region', 'aria-label': 'Running jams RSS feed'},
                el('span', {className: 'phobos-ticker-tag', textContent: 'JAMS RSS'}),
                topTrack,
                topHide
            );
        }
        let topSpace = document.getElementById('phobos-top-jams-space');
        if (!topSpace) topSpace = el('div', {id: 'phobos-top-jams-space', 'aria-hidden': 'true'});
        document.body.prepend(topBar, topSpace);
        topBar.toggleAttribute('hidden', !currentPrefs.showJamTicker);

        let bottomBar = document.getElementById('phobos-bottom-rss-ticker');
        if (!bottomBar) {
            const bottomTrack = el('div', {className: 'phobos-ticker-track'});
            const scopeSel = el('select', {className: 'phobos-ticker-ctrl', 'aria-label': 'RSS ticker feed filter'},
                el('option', {value: 'current', textContent: 'Current feed'}),
                el('option', {value: 'my_feed', textContent: 'My feed'}),
                el('option', {value: 'featured', textContent: 'Featured'}),
                el('option', {value: 'global', textContent: 'Global'})
            );
            scopeSel.value = currentPrefs.tickerScope;
            scopeSel.addEventListener('change', async () => {
                await saveUiPrefs({...currentPrefs, tickerScope: scopeSel.value});
                feedTickerCache.fetchedAt = 0;
                installTickers();
            });
            const pauseBtn = el('button', {
                type: 'button',
                className: 'phobos-ticker-ctrl',
                textContent: currentPrefs.tickerPaused ? 'Resume' : 'Pause'
            });
            pauseBtn.addEventListener('click', async () => {
                const nextPaused = !currentPrefs.tickerPaused;
                await saveUiPrefs({...currentPrefs, tickerPaused: nextPaused});
                pauseBtn.textContent = nextPaused ? 'Resume' : 'Pause';
            });
            const bottomHide = el('button', {type: 'button', className: 'phobos-ticker-ctrl', textContent: 'Hide', 'aria-label': 'Hide feed news scroller'});
            bottomHide.addEventListener('click', () => saveUiPrefs({...currentPrefs, showFeedTicker: false}));
            bottomBar = el('div', {id: 'phobos-bottom-rss-ticker', role: 'region', 'aria-label': 'Feed RSS ticker'},
                el('span', {className: 'phobos-ticker-tag', textContent: 'FEED RSS'}),
                bottomTrack,
                scopeSel,
                pauseBtn,
                bottomHide
            );
        }
        let bottomSpace = document.getElementById('phobos-bottom-rss-space');
        if (!bottomSpace) bottomSpace = el('div', {id: 'phobos-bottom-rss-space', 'aria-hidden': 'true'});
        document.body.append(bottomSpace, bottomBar);
        bottomBar.toggleAttribute('hidden', !currentPrefs.showFeedTicker);
        syncTickerReservedSpace();
        if (typeof ResizeObserver === 'function') {
            if (!tickerSpaceObserver) tickerSpaceObserver = new ResizeObserver(syncTickerReservedSpace);
            tickerSpaceObserver.observe(topBar);
            tickerSpaceObserver.observe(bottomBar);
        }

        const now = Date.now();
        if (now - jamRibbonCache.fetchedAt > 300000) {
            jamRibbonCache.fetchedAt = now;
            const domJams = [...document.querySelectorAll('.jam_cell')].slice(0, 8).map(row => ({
                title: (row.querySelector('.title')?.textContent || '').trim(),
                href: row.querySelector('a[href*="/jam/"]')?.href || '/jams',
                tags: []
            })).filter(i => i.title);
            if (domJams.length) {
                jamRibbonCache.items = domJams;
            } else {
                scheduleIdle(async () => {
                    jamRibbonCache.items = await fetchSameOriginFeedItems('/jams', 8);
                    renderTopJamTrack(topBar);
                });
            }
        }
        renderTopJamTrack(topBar);

        const effectiveScope = resolveTickerScope();
        if (feedTickerCache.scope !== effectiveScope || now - feedTickerCache.fetchedAt > 180000) {
            feedTickerCache.scope = effectiveScope;
            feedTickerCache.fetchedAt = now;
            const sourcePath = effectiveScope === 'global' ? '/feed'
                : effectiveScope === 'featured' ? '/featured-games-feed' : '/my-feed';
            const domEvents = (location.pathname === sourcePath)
                ? [...document.querySelectorAll('.event_row:not(.marte-hidden)')].slice(0, 12).map(row => ({
                    title: (row.querySelector('.object_title')?.textContent || '').trim(),
                    href: row.querySelector('.object_title')?.href || sourcePath,
                    tags: [...row.querySelectorAll('.object_tags .tag, [data-marte-tag]')].slice(0, 2)
                        .map(t => (t.dataset && t.dataset.marteTag ? t.dataset.marteTag : t.textContent || '').replace(/^#/, '').trim()).filter(Boolean)
                })).filter(i => i.title)
                : [];
            if (domEvents.length) {
                feedTickerCache.items = domEvents;
            } else {
                scheduleIdle(async () => {
                    feedTickerCache.items = await fetchSameOriginFeedItems(sourcePath, 12);
                    renderBottomFeedTrack(bottomBar, effectiveScope);
                });
            }
        }
        renderBottomFeedTrack(bottomBar, effectiveScope);
    }

    function renderTopJamTrack(topBar) {
        const topTrack = topBar?.querySelector('.phobos-ticker-track');
        if (!topTrack) return;
        const items = Array.isArray(jamRibbonCache.items) && jamRibbonCache.items.length ? jamRibbonCache.items : [{title: 'Browse running jams', href: '/jams', tags: []}];
        renderTickerItems(topTrack, items.map(it => el('a', {className: 'phobos-ticker-item', href: it.href, textContent: it.title})));
    }

    function renderBottomFeedTrack(bottomBar, effectiveScope) {
        const bottomTrack = bottomBar?.querySelector('.phobos-ticker-track');
        if (!bottomTrack) return;
        const items = feedTickerCache.items.length ? feedTickerCache.items : [{title: 'Open My feed', href: '/my-feed', tags: []}];
        renderTickerItems(bottomTrack, items.map(it => {
            const tagNodes = effectiveScope === 'global'
                ? it.tags.slice(0, 2).map(tag => el('span', {className: 'phobos-ticker-pill', textContent: '#' + tag}))
                : [];
            return el('a', {className: 'phobos-ticker-item', href: it.href},
                document.createTextNode(it.title),
                ...tagNodes
            );
        }));
    }

    function installAccountSettingsSection() {
        if (typeof document.querySelector !== 'function') return;
        const settingsPage = document.querySelector('.user_settings_page_page');
        const contentCol = settingsPage ? settingsPage.querySelector('.content_column') : null;
        if (!settingsPage || !contentCol || document.getElementById('phobos-account-settings-section')) return;

        const tabCol = settingsPage.querySelector('.tab_column');
        if (tabCol && !tabCol.querySelector('.phobos-settings-nav-link')) {
            tabCol.append(el('a', {
                className: 'tab_btn phobos-settings-nav-link',
                href: '#phobos-account-settings-section',
                textContent: 'Phobos & Marte'
            }));
        }

        const layoutSel = el('select', {id: 'phobos-acc-layout'},
            el('option', {value: 'grid', textContent: 'Stickney Grid'}),
            el('option', {value: 'wall', textContent: 'Regolith Wall'}),
            el('option', {value: 'list', textContent: 'Details List'}),
            el('option', {value: 'carousel', textContent: 'Horizon Carousel'}),
            el('option', {value: 'focus-deck', textContent: 'Ares Focus Deck'})
        );
        layoutSel.value = currentPrefs.layout;

        const themeSel = el('select', {id: 'phobos-acc-theme'},
            el('option', {value: 'phobos-dark', textContent: 'Phobos Dark'}),
            el('option', {value: 'phobos-light', textContent: 'Phobos Light'}),
            el('option', {value: 'oled-midnight', textContent: 'OLED Midnight'}),
            el('option', {value: 'high-contrast', textContent: 'High Contrast (AAA)'}),
            el('option', {value: 'native', textContent: 'Follow itch.io/system scheme'})
        );
        themeSel.value = currentPrefs.theme;

        const calSel = el('select', {id: 'phobos-acc-calendar'},
            el('option', {value: 'wheel-year', textContent: 'Wheel of the Year'}),
            el('option', {value: 'wheel-calc', textContent: 'Rotatable Week/Day Dial'}),
            el('option', {value: 'fixed13', textContent: 'Fixed 13-Month Ring'})
        );
        calSel.value = currentPrefs.calendarMode;

        const writeSel = el('select', {id: 'phobos-acc-writing'},
            el('option', {value: 'horizontal-tb', textContent: 'Horizontal (LTR/RTL auto)'}),
            el('option', {value: 'vertical-rl', textContent: 'Vertical (right-to-left)'}),
            el('option', {value: 'vertical-lr', textContent: 'Vertical (left-to-right)'})
        );
        writeSel.value = currentPrefs.writingMode;

        const portInput = el('input', {
            id: 'phobos-acc-port',
            type: 'number',
            min: '1024',
            max: '65535',
            value: String(DEFAULT_PORT)
        });
        getPort().then(p => { portInput.value = String(p); });

        const statusNote = el('p', {role: 'status', 'aria-live': 'polite'});
        const marteStatus = document.getElementById('marte-tag-status')?.textContent || 'Marte panel available on page.';
        const marteInfo = el('p', {textContent: 'Marte status: ' + marteStatus});

        const saveBtn = el('button', {type: 'button', className: 'button', textContent: 'Save Phobos settings'});
        saveBtn.addEventListener('click', async () => {
            const savedPort = await setPort(Number(portInput.value));
            portInput.value = String(savedPort);
            await saveUiPrefs({
                ...currentPrefs,
                layout: layoutSel.value,
                theme: themeSel.value,
                calendarMode: calSel.value,
                writingMode: writeSel.value
            });
            statusNote.textContent = 'Saved Phobos preferences and loopback port ' + String(savedPort) + '.';
            announce('Saved Phobos settings');
        });

        const openMarteBtn = el('button', {type: 'button', className: 'button outline', textContent: 'Toggle Marte panel'});
        openMarteBtn.addEventListener('click', () => {
            const heart = document.getElementById('marte-heart');
            if (heart) heart.click();
        });

        const section = el('section', {id: 'phobos-account-settings-section', 'aria-label': 'Phobos and Marte settings'},
            el('h2', {textContent: 'Phobos & Marte'}),
            el('p', {textContent: 'Companion settings for layouts, native theme harmony, 3-mode jam wheels, writing direction, bridge port, and Marte curation.'}),
            el('div', {className: 'phobos-settings-grid'},
                el('div', {className: 'phobos-settings-field'}, el('label', {for: 'phobos-acc-layout', textContent: 'Default layout'}), layoutSel),
                el('div', {className: 'phobos-settings-field'}, el('label', {for: 'phobos-acc-theme', textContent: 'Theme'}), themeSel),
                el('div', {className: 'phobos-settings-field'}, el('label', {for: 'phobos-acc-calendar', textContent: 'Jam calendar wheel'}), calSel),
                el('div', {className: 'phobos-settings-field'}, el('label', {for: 'phobos-acc-writing', textContent: 'Script direction'}), writeSel),
                el('div', {className: 'phobos-settings-field'}, el('label', {for: 'phobos-acc-port', textContent: 'Bridge port (127.0.0.1)'}), portInput)
            ),
            marteInfo,
            statusNote,
            el('div', {style: {display: 'flex', flexWrap: 'wrap', gap: '8px'}}, saveBtn, openMarteBtn)
        );
        contentCol.append(section);
    }

    function applyUiPrefs(prefs) {
        const root = document.documentElement;
        if (!root || typeof root.setAttribute !== 'function') return;
        root.setAttribute('data-phobos-ua', detectEngine());
        root.setAttribute('data-phobos-theme', prefs.theme);
        root.setAttribute('data-phobos-native-scheme', isNativeLightTheme() ? 'light' : 'dark');
        root.setAttribute('data-phobos-layout', prefs.layout);
        root.setAttribute('data-phobos-hinting', prefs.hinting);
        root.setAttribute('data-phobos-badge-size', prefs.badgeSize);
        root.setAttribute('data-phobos-badge-font', prefs.badgeFont);
        root.setAttribute('data-phobos-writing', prefs.writingMode || 'horizontal-tb');
        document.body?.classList.toggle('phobos-tickers-active', Boolean(prefs.showJamTicker || prefs.showFeedTicker));
        document.getElementById('phobos-top-jams-rss')?.toggleAttribute('hidden', !prefs.showJamTicker);
        document.getElementById('phobos-bottom-rss-ticker')?.toggleAttribute('hidden', !prefs.showFeedTicker);
        syncTickerReservedSpace();
        document.querySelectorAll('.phobos-ticker-track').forEach(track => track._phobosMeasureTicker?.());
        if (root.style && typeof root.style.setProperty === 'function') {
            root.style.setProperty('--ph-scale', String((prefs.textScale || 100) / 100));
        }
        ensurePageStyles();
        const cmdLayout = typeof document.getElementById === 'function' ? document.getElementById('phobos-cmd-layout') : null;
        if (cmdLayout) cmdLayout.value = prefs.layout;
    }

    function ensureCullObserver() {
        if (cullObserver || typeof IntersectionObserver !== 'function') return cullObserver;
        cullObserver = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const cell = entry.target;
                if (entry.isIntersecting) cell.removeAttribute('data-phobos-offscreen');
                else cell.setAttribute('data-phobos-offscreen', '1');
            }
        }, {rootMargin: '400px 0px', threshold: 0});
        return cullObserver;
    }

    function enhanceCell(cell) {
        if (!cell) return;
        if (!cell.getAttribute('dir')) cell.setAttribute('dir', 'auto');
        const tags = extractCellTags(cell);
        const primaryTag = tags[0] || '';
        if (primaryTag) {
            cell.setAttribute('data-phobos-primary-tag', primaryTag);
            if (cell.style && typeof cell.style.setProperty === 'function') {
                cell.style.setProperty('--ph-tag-hue', String(tagHueOffset(primaryTag)));
            }
        }

        const titleEl = cell.querySelector('.title, .object_title');
        const titleText = (titleEl ? titleEl.textContent : 'Untitled').trim();
        if (titleEl && !titleEl.getAttribute('title')) titleEl.setAttribute('title', titleText);

        const thumb = cell.querySelector('.game_thumb');
        if (thumb) {
            thumb.querySelectorAll('img').forEach(img => {
                img.decoding = 'async';
                img.loading = 'eager';
                img.referrerPolicy = 'no-referrer';
                if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
            });
            const btnWrap = cell.querySelector('.button_wrapper');
            if (btnWrap && btnWrap.querySelector('a.button') && btnWrap.parentElement !== thumb) {
                btnWrap.classList.add('phobos-thumb-download');
                thumb.append(btnWrap);
            }
        }
        const dlLink = cell.querySelector('a.button[href*="/download/"]');
        if (dlLink && !dlLink.getAttribute('aria-label')) {
            dlLink.setAttribute('aria-label', 'Download ' + titleText);
        }

        const dataCol = cell.querySelector('.game_cell_data');
        if (dataCol && !dataCol.querySelector('.phobos-meta-row')) {
            const gameId = cell.getAttribute('data-game_id');
            const isOwned = Boolean(cell.closest('.purchased_games_widget') || dlLink);
            const metaRow = el('div', {className: 'phobos-meta-row'});
            if (isOwned) metaRow.append(el('span', {className: 'phobos-badge owned', textContent: 'Owned'}));
            if (gameId) metaRow.append(el('span', {className: 'phobos-badge', textContent: '#' + gameId}));
            tags.slice(0, 3).forEach(tag => {
                const pill = el('button', {
                    type: 'button',
                    className: 'phobos-badge tag-pill',
                    style: {'--ph-tag-hue': String(tagHueOffset(tag))},
                    'aria-label': 'Filter by tag ' + tag,
                    textContent: '#' + tag
                });
                pill.addEventListener('click', event => {
                    event.preventDefault();
                    event.stopPropagation();
                    filterTag = filterTag === tag ? '' : tag;
                    applyAllFilters();
                    announce(filterTag ? 'Filtered by tag ' + filterTag : 'Cleared tag filter');
                });
                metaRow.append(pill);
            });
            if (metaRow.children.length) dataCol.append(metaRow);
        }

        if (!enhancedCells.has(cell)) {
            enhancedCells.add(cell);
            const observer = ensureCullObserver();
            if (observer) observer.observe(cell);
        }
        applyCardFilter(cell);
    }

    function installHoverPreview() {
        if (hasMarte() || !document.body || typeof document.createElement !== 'function') return;
        if (document.getElementById('phobos-hover-card')) return;
        const card = el('aside', {
            id: 'phobos-hover-card',
            role: 'dialog',
            'aria-label': 'Picture-in-picture item preview',
            hidden: true
        });
        document.body.append(card);

        let activeCell = null;
        let showTimer = null;
        let hideTimer = null;

        const stopGif = cell => {
            if (!cell) return;
            const thumb = cell.querySelector('.game_thumb');
            const overlay = cell.querySelector('.gif_overlay');
            if (thumb) thumb.classList.remove('phobos-gif-active');
            if (overlay) overlay.replaceChildren();
        };

        const startGif = cell => {
            if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const thumb = cell.querySelector('.game_thumb');
            const overlay = cell.querySelector('.gif_overlay[data-gif]');
            if (!thumb || !overlay) return;
            const gifUrl = overlay.getAttribute('data-gif') || '';
            if (!/^https:\\/\\/img\\.itch\\.zone\\//.test(gifUrl)) return;
            if (!overlay.querySelector('img.phobos-gif-preview')) {
                overlay.replaceChildren(el('img', {
                    className: 'phobos-gif-preview',
                    alt: '',
                    referrerpolicy: 'no-referrer',
                    decoding: 'async',
                    src: gifUrl
                }));
            }
            thumb.classList.add('phobos-gif-active');
        };

        const hidePopover = () => {
            clearTimeout(showTimer);
            card.hidden = true;
            stopGif(activeCell);
            activeCell = null;
        };

        const showPopover = cell => {
            if (!cell || cell.classList.contains('marte-hidden') || cell.classList.contains('phobos-filtered-out')) return;
            const title = cell.querySelector('.title, .object_title')?.textContent.trim() || 'Untitled';
            const author = cell.querySelector('.game_author, .user_row, .event_source_user')?.textContent.trim() || '';
            const gameId = cell.getAttribute('data-game_id') || '';
            const price = cell.querySelector('.price_tag, .free_tag, .web_tag')?.textContent.trim() || '';
            const ratingText = cell.querySelector('.star_picker .screenreader_only, .game_rating .screenreader_only')?.textContent.trim() || '';
            const isOwned = Boolean(cell.closest('.purchased_games_widget') || cell.querySelector('a.button[href*="/download/"]'));
            const tags = extractCellTags(cell);
            const metaLine = [author, price, isOwned ? 'Owned' : '', ratingText, gameId ? '#' + gameId : ''].filter(Boolean).join(' · ');

            const pipBar = el('div', {className: 'phobos-pip-bar'},
                el('span', {textContent: 'Phobos PiP'}),
                el('span', {textContent: gameId ? 'ID ' + gameId : 'Preview'})
            );
            const children = [pipBar, el('h3', {dir: 'auto', textContent: title})];
            if (metaLine) children.push(el('p', {dir: 'auto', textContent: metaLine}));
            if (tags.length) {
                children.push(el('div', {className: 'phobos-pip-tags'},
                    ...tags.slice(0, 6).map(tag => el('span', {
                        className: 'phobos-badge tag-pill',
                        style: {'--ph-tag-hue': String(tagHueOffset(tag))},
                        textContent: '#' + tag
                    }))
                ));
            }
            if (/^\\d+$/.test(gameId)) {
                children.push(el('a', {
                    className: 'phobos-hover-more',
                    href: 'https://itch.io/games/similar-to-' + gameId,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    textContent: 'More like this'
                }));
            }
            card.replaceChildren(...children);
            card.hidden = false;
            const rect = cell.getBoundingClientRect();
            const w = Math.min(300, (window.innerWidth || 1024) - 24);
            let left = rect.right + 12;
            if (left + w > (window.innerWidth || 1024) - 12) left = rect.left - w - 12;
            if (left < 12) left = Math.max(12, Math.min(rect.left, (window.innerWidth || 1024) - w - 12));
            const top = Math.max(34, Math.min(rect.top, (window.innerHeight || 768) - card.offsetHeight - 38));
            card.style.left = String(Math.round(left)) + 'px';
            card.style.top = String(Math.round(top)) + 'px';
        };

        document.addEventListener('pointerover', event => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            if (target.closest('#phobos-hover-card')) {
                clearTimeout(hideTimer);
                return;
            }
            const cell = target.closest('.game_cell');
            if (!cell || cell === activeCell) return;
            clearTimeout(hideTimer);
            clearTimeout(showTimer);
            stopGif(activeCell);
            activeCell = cell;
            startGif(cell);
            showTimer = setTimeout(() => showPopover(cell), 240);
        });

        document.addEventListener('pointerout', event => {
            const target = event.target instanceof Element ? event.target : null;
            const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
            if (!target) return;
            if (related && (related.closest('#phobos-hover-card') || related.closest('.game_cell') === activeCell)) return;
            if (target.closest('.game_cell') === activeCell || target.closest('#phobos-hover-card')) {
                clearTimeout(showTimer);
                hideTimer = setTimeout(hidePopover, 180);
            }
        });

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !card.hidden) hidePopover();
        });
    }

    function enhanceLibraryPage(nodes) {
        ensureAnnouncer();
        enhancePageLandmarks();
        installPhobosPageControls();
        ensureCommandBarAndNavigator();
        installJamCalendarWheel();
        installAccountSettingsSection();
        installTickers();
        installHoverPreview();
        const targets = (nodes && nodes.length)
            ? [...nodes]
            : (typeof document.querySelectorAll === 'function'
                ? [...document.querySelectorAll('.game_cell')]
                : []);
        for (const cell of targets) enhanceCell(cell);
        refreshTagFilterSelect();
        updateProgressBars();
        if (!idlePrefetchScheduled) {
            idlePrefetchScheduled = true;
            scheduleIdle(() => recordPassiveLedger());
        }
        if (typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            document.dispatchEvent(new CustomEvent('phobos:dom-enhanced', {
                detail: {version: '0.3.6', path: location.pathname || '/', count: targets.length}
            }));
        }
        runCollectionsTopDown();
    }

    async function pair() {
        try {
            if (await getToken()) {
                const message = 'Already paired. Use "Check Phobos bridge" to verify the connection.';
                notify(message);
                return message;
            }
            const base = await bridgeBaseUrl();
            const response = await gmRequest({
                method: 'POST',
                url: base + '/v1/pair',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Io-Pairing': 'io-browser-pair-v1'
                },
                timeout: 70000,
                anonymous: true
            });
            if (response.status !== 200) throw new Error('Pairing rejected (' + response.status + ').');
            const payload = JSON.parse(response.responseText || '');
            if (typeof payload.token !== 'string' || payload.token.length < 40 || payload.apiVersion !== 1) {
                throw new Error('Bridge returned an invalid pairing response.');
            }
            await setToken(payload.token);
            const message = 'Paired. Phobos bridge is ready.';
            notify(message);
            return message;
        } catch (error) {
            const message = error && error.message ? error.message : 'Pairing failed. Is the Phobos bridge running?';
            notify(message);
            return message;
        }
    }

    async function checkBridge() {
        try {
            const token = await getToken();
            if (!token) {
                const message = 'Not paired. Start the Phobos bridge and choose "Pair with Phobos bridge".';
                notify(message);
                return message;
            }
            const base = await bridgeBaseUrl();
            const response = await gmRequest({
                method: 'GET',
                url: base + '/v1/status',
                headers: {'X-Io-Token': token},
                timeout: 10000,
                anonymous: true
            });
            if (response.status === 401) {
                await deleteToken();
                throw new Error('Saved pairing expired. Pair with Phobos again.');
            }
            if (response.status !== 200) throw new Error('Bridge rejected the saved pairing (' + response.status + ').');
            const status = JSON.parse(response.responseText || '');
            if (status.service !== 'Phobos' || status.apiVersion !== 1 || typeof status.version !== 'string') {
                throw new Error('Bridge returned an unsupported status response.');
            }
            const message = 'Connected to Phobos ' + status.version + '; butlerd: ' + status.butlerd + '.';
            notify(message);
            return message;
        } catch (error) {
            const message = error && error.message ? error.message : 'Could not reach Phobos bridge.';
            notify(message);
            return message;
        }
    }

    function createSelectField(id, labelText, options, selectedValue) {
        const wrap = el('div', {className: 'field'});
        const label = el('label', {for: id, textContent: labelText});
        const select = el('select', {id},
            ...options.map(([value, text]) => el('option', {
                value,
                selected: String(value) === String(selectedValue),
                textContent: text
            }))
        );
        wrap.append(label, select);
        return {wrap, select};
    }

    async function openSettings() {
        if (settingsOpen) return;
        settingsOpen = true;
        const host = el('div');
        const root = host.attachShadow({mode: 'closed'});
        const styleEl = el('style', {
            textContent: ':host{all:initial}dialog{box-sizing:border-box;width:calc(100vw - 1.5rem);max-width:36rem;max-height:calc(100vh - 1.5rem);max-height:calc(100dvh - 1.5rem);overflow:auto;border:1px solid #777;border-radius:.6rem;background:#171717;color:#f5f5f5;padding:1rem;font:15px/1.45 system-ui,sans-serif}dialog::backdrop{background:#0009}h2{font-size:1.15rem;margin:0 0 .5rem}fieldset{border:1px solid #444;border-radius:.4rem;padding:.6rem .75rem;margin:.6rem 0}legend{padding:0 .35rem;font-size:.85rem;color:#ddd}label{display:block;margin:.35rem 0 .2rem;font-size:.85rem;color:#ccc}input,select{font:inherit;min-height:30px;padding:.35rem .55rem;color:#fff;background:#262626;border:1px solid #666;border-radius:.3rem;width:100%;box-sizing:border-box}button{font:inherit;min-height:32px;min-width:32px;padding:.45rem .75rem;color:inherit;background:#333;border:1px solid #777;border-radius:.3rem;cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #83bfff;outline-offset:2px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem}.field{display:grid;gap:.2rem}.actions{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.7rem}ul{padding-left:1.3rem}[role=status]{min-height:1.4em;margin:.5rem 0}.error{color:#ff9b9b}@media(max-width:400px),(max-height:400px){dialog{width:100vw;max-width:100vw;max-height:100dvh;border-radius:0;padding:.6rem}.grid{grid-template-columns:1fr}}'
        });
        const dialog = el('dialog', {'aria-labelledby': 'io-settings-title'});
        const heading = el('h2', {id: 'io-settings-title', textContent: 'Phobos settings and diagnostics'});
        const intro = el('p', {
            textContent: 'Engine: ' + detectEngine() + ' · Configure Stickney/Regolith layouts, theme, calendar, RSS tickers, bridge port, and diagnostics.'
        });

        const layoutField = createSelectField('phobos-layout', 'Library layout', [
            ['grid', 'Stickney Grid (default)'],
            ['wall', 'Regolith Wall'],
            ['list', 'Details List'],
            ['carousel', 'Horizon Carousel'],
            ['focus-deck', 'Ares Focus Deck']
        ], currentPrefs.layout);
        const themeField = createSelectField('phobos-theme', 'Theme', [
            ['phobos-dark', 'Phobos Dark'],
            ['phobos-light', 'Phobos Light'],
            ['oled-midnight', 'OLED Midnight'],
            ['high-contrast', 'High Contrast (AAA)'],
            ['native', 'Follow itch.io/system scheme']
        ], currentPrefs.theme);
        const hintingField = createSelectField('phobos-hinting', 'Text hinting', [
            ['crisp', 'Crisp (sharp)'],
            ['smooth', 'Smooth (antialiased)'],
            ['default', 'Browser default']
        ], currentPrefs.hinting);
        const scaleField = createSelectField('phobos-scale', 'Text scale', [
            ['90', '90%'],
            ['100', '100%'],
            ['110', '110%'],
            ['125', '125%']
        ], currentPrefs.textScale);
        const calendarField = createSelectField('phobos-calendar', 'Jam calendar wheel', [
            ['wheel-year', 'Wheel of the Year'],
            ['wheel-calc', 'Rotatable Week/Day Dial'],
            ['fixed13', 'Fixed 13-Month Ring']
        ], currentPrefs.calendarMode);
        const tickerField = createSelectField('phobos-ticker-scope', 'Bottom RSS ticker', [
            ['current', 'Current feed (default)'],
            ['my_feed', 'My feed'],
            ['featured', 'Featured'],
            ['global', 'Global (minimal tags)']
        ], currentPrefs.tickerScope);
        const showJamTicker = el('input', {type: 'checkbox', checked: currentPrefs.showJamTicker});
        const showFeedTicker = el('input', {type: 'checkbox', checked: currentPrefs.showFeedTicker});

        const displayGrid = el('div', {className: 'grid'},
            layoutField.wrap, themeField.wrap, hintingField.wrap, scaleField.wrap, calendarField.wrap, tickerField.wrap,
            el('label', {className: 'phobos-settings-field'}, el('span', {textContent: 'Show jams scroller'}), showJamTicker),
            el('label', {className: 'phobos-settings-field'}, el('span', {textContent: 'Show news scroller'}), showFeedTicker)
        );
        const displaySet = el('fieldset', null, el('legend', {textContent: 'Display, Calendar & Tickers'}), displayGrid);

        const portInput = el('input', {
            id: 'phobos-port-input',
            type: 'number',
            min: '1024',
            max: '65535',
            value: String(await getPort()),
            'aria-errormessage': 'phobos-port-error'
        });
        const portError = el('p', {id: 'phobos-port-error', className: 'error', role: 'alert'});
        const bridgeSet = el('fieldset', null,
            el('legend', {textContent: 'Local Bridge'}),
            el('label', {for: 'phobos-port-input', textContent: 'Bridge port (127.0.0.1, 1024–65535)'}),
            portInput,
            portError
        );

        const status = el('p', {role: 'status', 'aria-live': 'polite'});
        const list = el('ul');
        const saveButton = el('button', {type: 'button', textContent: 'Save settings'});
        const doctorButton = el('button', {type: 'button', textContent: 'Run doctor'});
        const diagnosticsButton = el('button', {type: 'button', textContent: 'Run diagnostics'});
        const checkButton = el('button', {type: 'button', textContent: 'Check bridge'});
        const closeButton = el('button', {type: 'button', textContent: 'Close'});
        const actions = el('div', {className: 'actions'}, saveButton, doctorButton, diagnosticsButton, checkButton, closeButton);

        dialog.append(heading, intro, displaySet, bridgeSet, status, list, actions);
        root.append(styleEl, dialog);
        document.documentElement.append(host);

        const remove = () => { settingsOpen = false; host.remove(); };
        closeButton.addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', remove, {once: true});
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dialog.close();
        });
        saveButton.addEventListener('click', async () => {
            const rawPort = Number(portInput.value);
            if (!Number.isInteger(rawPort) || rawPort < 1024 || rawPort > 65535) {
                portInput.setAttribute('aria-invalid', 'true');
                portError.textContent = 'Enter a valid loopback port between 1024 and 65535.';
                portInput.focus();
                return;
            }
            portInput.removeAttribute('aria-invalid');
            portError.textContent = '';
            const savedPort = await setPort(rawPort);
            portInput.value = String(savedPort);
            await saveUiPrefs({
                ...currentPrefs,
                layout: layoutField.select.value,
                theme: themeField.select.value,
                hinting: hintingField.select.value,
                textScale: Number(scaleField.select.value),
                calendarMode: calendarField.select.value,
                tickerScope: tickerField.select.value,
                showJamTicker: showJamTicker.checked,
                showFeedTicker: showFeedTicker.checked
            });
            enhanceLibraryPage();
            status.className = '';
            status.textContent = 'Saved UI preferences and bridge port ' + String(savedPort) + '.';
        });
        checkButton.addEventListener('click', async () => {
            status.className = '';
            status.textContent = 'Checking bridge…';
            status.textContent = await checkBridge();
        });
        doctorButton.addEventListener('click', async () => {
            doctorButton.disabled = true;
            list.replaceChildren();
            status.className = '';
            status.textContent = 'Running Phobos doctor…';
            try {
                const token = await getToken();
                if (!token) throw new Error('Pair Phobos with the local bridge first.');
                const base = await bridgeBaseUrl();
                const response = await gmRequest({
                    method: 'GET',
                    url: base + '/v1/doctor',
                    headers: {'X-Io-Token': token},
                    timeout: 15000,
                    anonymous: true
                });
                if (response.status === 401) {
                    await deleteToken();
                    throw new Error('Pairing expired. Pair Phobos with the bridge again.');
                }
                if (response.status !== 200) throw new Error('Doctor request failed (' + response.status + ').');
                const report = JSON.parse(response.responseText || '');
                if (report.apiVersion !== 1 || !Array.isArray(report.checks)) throw new Error('Unsupported doctor response.');
                for (const check of report.checks) {
                    if (!check || typeof check.id !== 'string' || typeof check.passed !== 'boolean') continue;
                    list.append(el('li', {textContent: (check.passed ? '✓ ' : '✗ ') + check.id + ': ' + String(check.detail || '')}));
                }
                status.textContent = report.ok === true ? 'Phobos doctor: all checks passed.' : 'Phobos doctor found issues.';
            } catch (error) {
                status.className = 'error';
                status.textContent = error && typeof error.message === 'string' ? error.message : 'Doctor could not run.';
            } finally {
                doctorButton.disabled = false;
            }
        });
        diagnosticsButton.addEventListener('click', async () => {
            diagnosticsButton.disabled = true;
            list.replaceChildren();
            status.className = '';
            status.textContent = 'Running local diagnostics…';
            try {
                const token = await getToken();
                if (!token) throw new Error('Pair Phobos with the local bridge first.');
                const base = await bridgeBaseUrl();
                const response = await gmRequest({
                    method: 'GET',
                    url: base + '/v1/diagnostics',
                    headers: {'X-Io-Token': token},
                    timeout: 80000,
                    anonymous: true
                });
                if (response.status === 401) {
                    await deleteToken();
                    throw new Error('Pairing expired. Pair Phobos with the bridge again.');
                }
                if (response.status !== 200) throw new Error('The bridge rejected diagnostics.');
                const report = JSON.parse(response.responseText || '');
                const allowed = new Set(['io-js-syntax', 'userscript-syntax', 'python-tests']);
                if (report.apiVersion !== 1 || !Array.isArray(report.checks)) throw new Error('Unsupported diagnostics response.');
                for (const check of report.checks) {
                    if (!check || !allowed.has(check.id) || typeof check.passed !== 'boolean') continue;
                    const label = check.id === 'io-js-syntax' ? 'Phobos launcher syntax'
                        : check.id === 'userscript-syntax' ? 'Userscript syntax' : 'Python test suite';
                    const counts = check.id === 'python-tests' && Number.isInteger(check.tests) && Number.isInteger(check.failures)
                        ? ' (' + check.tests + ' tests, ' + check.failures + ' failures)' : '';
                    list.append(el('li', {textContent: label + ': ' + (check.passed ? 'passed' : 'failed') + counts}));
                }
                status.textContent = report.ok === true ? 'All diagnostics passed.' : 'Some diagnostics need attention.';
                if (report.error === 'runtime-unavailable') status.textContent = 'Node.js is unavailable to the local bridge.';
            } catch (error) {
                status.className = 'error';
                status.textContent = error && typeof error.message === 'string' ? error.message : 'Diagnostics could not run.';
            } finally {
                diagnosticsButton.disabled = false;
            }
        });
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        closeButton.focus();
    }

    function installLauncher() {
        const host = el('div', {id: 'phobos-launcher-host'});
        host.style.position = 'fixed';
        host.style.zIndex = '2147483647';
        host.style.width = '88px';
        host.style.height = '40px';
        host.style.pointerEvents = 'none';
        const root = host.attachShadow({mode: 'closed'});
        const styleEl = el('style', {
            textContent: ':host{all:initial;display:flex;align-items:center;gap:8px}button{box-sizing:border-box;display:grid;place-items:center;width:40px;height:40px;padding:8px;overflow:hidden;border:1px solid #716c80;border-radius:50%;background:#282632;color:#c6c8ce;cursor:pointer;pointer-events:auto;box-shadow:0 4px 12px #0008;transition:transform .16s ease,background .16s ease}button svg{display:block;width:100%;height:100%}button.deimos{color:#a94f3b;border-color:#854536;background:#261d1b}button:hover{transform:scale(1.06);background:#393548}button:focus-visible{outline:3px solid #d8c9ff;outline-offset:3px}@media(max-width:400px),(max-height:400px){button{width:32px;height:32px}}@media(prefers-reduced-motion:reduce){button{transition:none}}'
        });
        const makeMoon = (tone, shadow) => {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('aria-hidden', 'true');
            const moon = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            moon.setAttribute('cx', '12'); moon.setAttribute('cy', '12'); moon.setAttribute('r', '9'); moon.setAttribute('fill', tone);
            const phase = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            phase.setAttribute('d', 'M12 3a9 9 0 0 0 0 18c-3.8-2.2-5.6-5.1-5.6-9S8.2 5.2 12 3Z');
            phase.setAttribute('fill', shadow);
            svg.append(moon, phase);
            return svg;
        };
        const deimosButton = el('button', {
            type: 'button', className: 'deimos', title: 'Deimos translation settings',
            'aria-label': 'Open Deimos translation settings', 'aria-haspopup': 'dialog'
        }, makeMoon('#a94f3b', '#261d1b'));
        deimosButton.addEventListener('click', () => {
            if (!document.querySelector('[data-deimos-ready]')) {
                announce('Deimos is not installed on this page.');
                return;
            }
            document.dispatchEvent(new CustomEvent('deimos:suite-open-settings', {detail: {interfaceVersion: 1}}));
        });
        const button = el('button', {
            type: 'button',
            title: 'Phobos settings',
            'aria-label': 'Open Phobos settings and diagnostics',
            'aria-haspopup': 'dialog'
        });
        button.append(makeMoon('#c6c8ce', '#282632'));
        button.addEventListener('click', openSettings);
        document.addEventListener('deimos:suite-localize-labels', event => {
            if (event.detail?.interfaceVersion !== 1 || !event.detail.labels) return;
            const labels = event.detail.labels;
            if (labels.deimosSettings) {
                deimosButton.title = labels.deimosSettings;
                deimosButton.setAttribute('aria-label', labels.deimosSettings);
            }
            if (labels.phobosSettings) {
                button.title = labels.phobosSettings;
                button.setAttribute('aria-label', labels.phobosSettings);
            }
        });
        root.append(styleEl, deimosButton, button);
        document.documentElement.append(host);
        document.dispatchEvent(new CustomEvent('deimos:suite-labels-request', {detail: {interfaceVersion: 1}}));

        const place = () => {
            const marteButton = document.getElementById('marte-heart');
            const compact = (window.innerWidth || 1024) <= 400 || (window.innerHeight || 768) <= 400;
            const size = compact ? 32 : 40;
            const rowWidth = size * 2 + 8;
            const bottomOffset = compact ? 8 : 20;
            host.style.width = String(rowWidth) + 'px';
            host.style.height = String(size) + 'px';
            if (marteButton && marteButton.isConnected) {
                const rect = marteButton.getBoundingClientRect();
                const idealLeft = rect.left - (rowWidth + 10);
                if (idealLeft >= 8) {
                    host.style.left = String(idealLeft) + 'px';
                    host.style.top = String(Math.max(32, rect.top + (rect.height - size) / 2)) + 'px';
                } else {
                    host.style.left = String(Math.max(8, Math.min(rect.right - rowWidth, (window.innerWidth || 1024) - rowWidth - 8))) + 'px';
                    host.style.top = String(Math.max(32, rect.top - size - 8)) + 'px';
                }
                host.style.right = 'auto';
                host.style.bottom = 'auto';
            } else {
                const inset = compact ? '8px' : '20px';
                host.style.left = 'auto';
                host.style.top = 'auto';
                host.style.right = 'max(' + inset + ', env(safe-area-inset-right))';
                host.style.bottom = 'calc(max(' + String(bottomOffset) + 'px, env(safe-area-inset-bottom) + ' + String(bottomOffset) + 'px) + var(--phobos-feed-ticker-reserve, 0px))';
            }
            const feedTicker = document.getElementById('phobos-bottom-rss-ticker');
            if (!marteButton?.isConnected && currentPrefs.showFeedTicker && feedTicker && !feedTicker.hidden) {
                const launcherRect = host.getBoundingClientRect();
                const tickerTop = feedTicker.getBoundingClientRect().top;
                if (launcherRect.bottom > tickerTop - 8) {
                    host.style.bottom = 'auto';
                    host.style.top = String(Math.max(32, launcherRect.top - (launcherRect.bottom - tickerTop + 8))) + 'px';
                }
            }
        };
        let scheduled = false;
        const pendingCells = new Set();
        const scheduleWork = () => {
            if (scheduled) return;
            scheduled = true;
            const requestFrame = window.requestAnimationFrame || (callback => window.setTimeout(callback, 16));
            requestFrame(() => {
                scheduled = false;
                applyUiPrefs(currentPrefs);
                place();
                if (pendingCells.size) {
                    const batch = [...pendingCells];
                    pendingCells.clear();
                    enhanceLibraryPage(batch);
                } else {
                    updateProgressBars();
                    updateCollectionNavigator();
                }
            });
        };
        place();
        window.addEventListener('resize', scheduleWork, {passive: true});
        document.addEventListener('phobos:ticker-layout-changed', scheduleWork);
        if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleWork, {passive: true});
        const observer = new MutationObserver(records => {
            let needsPlace = false;
            for (const record of records) {
                for (const node of record.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.id === 'marte-heart') needsPlace = true;
                    if (node.classList && node.classList.contains('game_cell')) pendingCells.add(node);
                    else if (typeof node.querySelectorAll === 'function') {
                        if (node.querySelector('#marte-heart')) needsPlace = true;
                        node.querySelectorAll('.game_cell').forEach(cell => pendingCells.add(cell));
                    }
                }
                for (const node of record.removedNodes) {
                    if (node.nodeType === 1 && node.id === 'marte-heart') needsPlace = true;
                }
            }
            if (needsPlace || pendingCells.size) scheduleWork();
        });
        observer.observe(document.documentElement, {childList: true, subtree: true});
    }

    function register(label, callback) {
        if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(label, callback);
        else if (globalThis.GM && typeof GM.registerMenuCommand === 'function') GM.registerMenuCommand(label, callback);
    }

    logPhobos('Booting Phobos v0.3.6 on ' + (location.pathname || '/'));
    applyUiPrefs(currentPrefs);
    const syncNativeScheme = () => {
        const root = document.documentElement;
        if (root) root.setAttribute('data-phobos-native-scheme', isNativeLightTheme() ? 'light' : 'dark');
    };
    if (document.body && typeof MutationObserver === 'function') {
        new MutationObserver(syncNativeScheme).observe(document.body, {attributes: true, attributeFilter: ['class']});
    }
    if (typeof window.matchMedia === 'function') {
        const colorScheme = window.matchMedia('(prefers-color-scheme: light)');
        if (typeof colorScheme.addEventListener === 'function') colorScheme.addEventListener('change', syncNativeScheme);
        else if (typeof colorScheme.addListener === 'function') colorScheme.addListener(syncNativeScheme);
    }
    loadUiPrefs().then(() => enhanceLibraryPage());
    enhanceLibraryPage();
    installLauncher();
    register('Pair with Phobos bridge', pair);
    register('Check Phobos bridge', checkBridge);
    register('🌘 Phobos Settings & Diagnostics', openSettings);
    document.addEventListener('phobos:suite-open-settings', event => {
        if (!event.detail || event.detail.interfaceVersion === 1) openSettings();
    });
    document.addEventListener('phobos:suite-toggle-theme', async event => {
        if (event.detail && event.detail.interfaceVersion !== 1) return;
        const isLight = currentPrefs.theme === 'native' ? isNativeLightTheme() : currentPrefs.theme === 'phobos-light';
        await saveUiPrefs({...currentPrefs, theme: isLight ? 'phobos-dark' : 'phobos-light'});
        announce('Phobos ' + (isLight ? 'dark' : 'light') + ' theme enabled');
    });
})();
`;

if (typeof process !== 'object' || !process.versions || !process.versions.node) {
    (0, eval)(USERSCRIPT_SOURCE);
} else {
    if (typeof process.getBuiltinModule !== 'function') {
        process.stderr.write('Phobos requires Node.js 22.3 or newer.\n');
        process.exit(2);
    }

const builtin = process.getBuiltinModule.bind(process);
const path = builtin('node:path');
const fs = builtin('node:fs');
const os = builtin('node:os');
const vm = builtin('node:vm');
const {spawn, spawnSync} = builtin('node:child_process');

const SCRIPT_PATH = path.resolve(process.argv[1] || '.');
const ROOT = path.dirname(SCRIPT_PATH);
const PYTHON = process.env.IO_PYTHON || 'python3';

const BUNDLED_ASSETS = {
    'phobos_bridge.py': `#!/usr/bin/env python3
"""Phobos loopback pairing bridge, install locations, doctor, and minimal butlerd handshake."""

from __future__ import annotations

import argparse
import errno
import hmac
import ipaddress
import json
import os
import queue
import secrets
import shutil
import socket
import stat
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable
from urllib.parse import urlsplit


VERSION = "0.3.6"
API_VERSION = 1
HOST = "127.0.0.1"
DEFAULT_PORT = 47615
PORT_FALLBACK_SPAN = 16
SAFETY_MARGIN_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB safety margin
PAIR_PATH = "/v1/pair"
STATUS_PATH = "/v1/status"
DIAGNOSTICS_PATH = "/v1/diagnostics"
FORGET_PATH = "/v1/pairing/forget"
LOCATIONS_PATH = "/v1/locations"
LOCATIONS_DEFAULT_PATH = "/v1/locations/default"
DOCTOR_PATH = "/v1/doctor"
MAX_BODY_BYTES = 4096
MAX_BUTLER_LINE_BYTES = 8192
DIAGNOSTIC_IDS = {"io-js-syntax", "userscript-syntax", "python-tests"}
FORBIDDEN_SYSTEM_ROOTS = {
    "/", "/bin", "/boot", "/dev", "/etc", "/lib", "/lib64",
    "/proc", "/root", "/run", "/sbin", "/sys", "/usr", "/var",
}


def run_io_diagnostics() -> dict:
    """Run Phobos fixed local diagnostics and expose only its bounded summary."""
    node = shutil.which("node")
    if not node:
        return {"apiVersion": API_VERSION, "ok": False, "checks": [], "error": "runtime-unavailable"}
    executable = Path(os.environ.get("IO_EXECUTABLE", ""))
    runtime = Path(os.environ.get("IO_RUNTIME_DIR", Path(__file__).resolve().parent))
    if not executable.is_absolute() or executable.name != "phobos.js" or not runtime.is_absolute():
        return {"apiVersion": API_VERSION, "ok": False, "checks": [], "error": "diagnostics-failed"}
    try:
        result = subprocess.run(
            [node, str(executable), "diagnostics", "--json"], cwd=runtime,
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=75, check=False, shell=False, close_fds=True,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
        )
        if len(result.stdout) > 65536:
            raise ValueError("oversized report")
        report = json.loads(result.stdout.decode("utf-8"))
        if (not isinstance(report, dict) or report.get("apiVersion") != API_VERSION
                or not isinstance(report.get("ok"), bool) or not isinstance(report.get("checks"), list)):
            raise ValueError("invalid report")
        checks = []
        for check in report["checks"]:
            if not isinstance(check, dict) or check.get("id") not in DIAGNOSTIC_IDS or not isinstance(check.get("passed"), bool):
                raise ValueError("invalid check")
            safe = {"id": check["id"], "passed": check["passed"]}
            if check["id"] == "python-tests":
                for key in ("tests", "failures"):
                    value = check.get(key)
                    if not isinstance(value, int) or value < 0 or value > 1000:
                        raise ValueError("invalid test count")
                    safe[key] = value
            checks.append(safe)
        if {check["id"] for check in checks} != DIAGNOSTIC_IDS or len(checks) != len(DIAGNOSTIC_IDS):
            raise ValueError("incomplete report")
        return {"apiVersion": API_VERSION, "ok": report["ok"] and result.returncode == 0, "checks": checks}
    except (OSError, subprocess.TimeoutExpired, ValueError, UnicodeError, json.JSONDecodeError):
        return {"apiVersion": API_VERSION, "ok": False, "checks": [], "error": "diagnostics-failed"}


def config_directory() -> Path:
    base = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    if not base.is_absolute():
        raise ValueError("XDG_CONFIG_HOME must be an absolute path")
    return base / "phobos"


def data_directory() -> Path:
    base = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share"))
    if not base.is_absolute():
        raise ValueError("XDG_DATA_HOME must be an absolute path")
    return base / "phobos"


def ensure_private_directory(path: Path) -> None:
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name == "posix":
        info = path.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid():
            raise PermissionError("Phobos data directory must be a real directory owned by this user")
        if stat.S_IMODE(info.st_mode) & 0o077:
            os.chmod(path, 0o700)
            info = path.lstat()
        if stat.S_IMODE(info.st_mode) & 0o077:
            raise PermissionError("Phobos data directory must be owned by this user and private")


def write_private_text(path: Path, text: str) -> None:
    ensure_private_directory(path.parent)
    if path.exists() and os.name == "posix":
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
            raise PermissionError("Phobos state file must be a regular file owned by this user")
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(path, flags, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    if os.name == "posix":
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
            raise PermissionError("Phobos state file must be a regular file owned by this user")
        if stat.S_IMODE(info.st_mode) != 0o600:
            os.chmod(path, 0o600)


def ensure_private_config(config_dir: Path, bridge_port: int) -> Path:
    config_path = config_dir / "config.toml"
    write_private_text(config_path, f"version = 1\\nbridge_port = {bridge_port}\\n")
    return config_path


def validate_location_path(raw_path: str) -> Path:
    """Validate an install location path: absolute, non-system, non-symlink, writable directory."""
    if not isinstance(raw_path, str) or not raw_path or len(raw_path) > 512 or "\\x00" in raw_path:
        raise ValueError("invalid install location path")
    candidate = Path(raw_path)
    if not candidate.is_absolute():
        raise ValueError("install location must be an absolute path")
    normalized = os.path.normpath(str(candidate))
    if normalized in FORBIDDEN_SYSTEM_ROOTS or any(
        normalized.startswith(root + "/") for root in FORBIDDEN_SYSTEM_ROOTS if root != "/"
    ):
        raise ValueError("system directories cannot be used as install locations")
    target = Path(normalized)
    if target.is_symlink():
        raise ValueError("install location cannot be a symbolic link")
    if target.exists():
        info = target.lstat()
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError("install location must be a directory")
    else:
        parent = target.parent
        if not parent.exists() or parent.is_symlink() or not parent.is_dir():
            raise ValueError("install location parent directory does not exist")
        if not os.access(parent, os.W_OK | os.X_OK):
            raise ValueError("install location parent directory is not writable")
        target.mkdir(mode=0o755, exist_ok=True)
    if not os.access(target, os.R_OK | os.W_OK | os.X_OK):
        raise ValueError("install location is not writable")
    return target


class LocationStore:
    """Manages validated install locations and default selection in private 0600 storage."""

    def __init__(
        self,
        directory: Path,
        default_install_dir: Path | None = None,
        disk_usage_fn: Callable[[Path], object] = shutil.disk_usage,
    ):
        self.directory = directory
        self.path = directory / "locations.json"
        self.default_install_dir = default_install_dir or (Path.home() / "Games" / "Phobos")
        self.disk_usage_fn = disk_usage_fn
        self._lock = threading.Lock()

    def _load_raw(self) -> list[dict]:
        if not self.path.exists():
            default_dir = self.default_install_dir
            default_dir.mkdir(parents=True, exist_ok=True)
            entries = [{
                "id": "default",
                "label": "Games",
                "path": str(default_dir),
                "isDefault": True,
                "removable": False,
            }]
            write_private_text(self.path, json.dumps({"version": 1, "locations": entries}, separators=(",", ":")))
            return entries
        data = json.loads(self.path.read_text(encoding="utf-8"))
        items = data.get("locations") if isinstance(data, dict) else None
        return items if isinstance(items, list) else []

    def _save_raw(self, entries: list[dict]) -> None:
        write_private_text(self.path, json.dumps({"version": 1, "locations": entries}, separators=(",", ":")))

    def _enrich(self, entry: dict) -> dict:
        target = Path(entry["path"])
        exists = target.exists() and not target.is_symlink() and target.is_dir()
        writable = exists and os.access(target, os.R_OK | os.W_OK | os.X_OK)
        free_bytes = 0
        if exists:
            try:
                usage = self.disk_usage_fn(target)
                free_bytes = int(getattr(usage, "free", 0))
            except OSError:
                free_bytes = 0
        return {
            "id": entry["id"],
            "label": entry["label"],
            "path": entry["path"],
            "isDefault": bool(entry.get("isDefault", False)),
            "removable": bool(entry.get("removable", False)),
            "exists": exists,
            "writable": writable,
            "freeBytes": free_bytes,
            "meetsSafetyMargin": free_bytes >= SAFETY_MARGIN_BYTES,
        }

    def list_locations(self) -> list[dict]:
        with self._lock:
            return [self._enrich(entry) for entry in self._load_raw()]

    def add_location(self, label: str, raw_path: str, removable: bool = False, set_default: bool = False) -> tuple[dict, list[dict]]:
        clean_label = label.strip() if isinstance(label, str) else ""
        if not clean_label or len(clean_label) > 80:
            raise ValueError("location label must be 1 to 80 characters")
        target = validate_location_path(raw_path)
        with self._lock:
            entries = self._load_raw()
            if len(entries) >= 32:
                raise ValueError("maximum number of install locations reached")
            if any(item["path"] == str(target) for item in entries):
                raise ValueError("install location already exists")
            if set_default:
                for item in entries:
                    item["isDefault"] = False
            new_entry = {
                "id": "loc-" + secrets.token_hex(6),
                "label": clean_label,
                "path": str(target),
                "isDefault": bool(set_default) or not any(item.get("isDefault") for item in entries),
                "removable": bool(removable),
            }
            entries.append(new_entry)
            self._save_raw(entries)
            return self._enrich(new_entry), [self._enrich(item) for item in entries]

    def set_default(self, location_id: str) -> list[dict] | None:
        if not isinstance(location_id, str) or not location_id or len(location_id) > 64:
            raise ValueError("invalid location id")
        with self._lock:
            entries = self._load_raw()
            if not any(item["id"] == location_id for item in entries):
                return None
            for item in entries:
                item["isDefault"] = item["id"] == location_id
            self._save_raw(entries)
            return [self._enrich(item) for item in entries]

    def default_location(self) -> dict | None:
        locations = self.list_locations()
        for item in locations:
            if item["isDefault"]:
                return item
        return locations[0] if locations else None


def run_doctor_checks(config_path: Path | None, location_store: LocationStore, server_port: int) -> dict:
    """Evaluate local Phobos health: config perms, install dir, free space, bridge port, protocol."""
    checks: list[dict] = []

    config_ok = False
    config_detail = "config file not initialized"
    if config_path is not None and config_path.exists():
        if os.name == "posix":
            info = config_path.lstat()
            config_ok = stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o600
            config_detail = "private 0600 permissions" if config_ok else "permissions must be 0600 owned by user"
        else:
            config_ok = config_path.is_file()
            config_detail = "config file present" if config_ok else "config file missing"
    checks.append({"id": "config-permissions", "passed": config_ok, "detail": config_detail})

    default_loc = location_store.default_location()
    dir_ok = bool(default_loc and default_loc["exists"] and default_loc["writable"])
    dir_detail = f"writable ({default_loc['label']})" if dir_ok and default_loc else "default install directory is not writable"
    checks.append({"id": "install-dir-writable", "passed": dir_ok, "detail": dir_detail})

    space_ok = bool(default_loc and default_loc["meetsSafetyMargin"])
    free_gb = (default_loc["freeBytes"] / (1024 ** 3)) if default_loc else 0.0
    space_detail = (
        f"{free_gb:.1f} GiB free (above 2.0 GiB margin)"
        if space_ok else f"{free_gb:.1f} GiB free (below 2.0 GiB safety margin)"
    )
    checks.append({"id": "free-space", "passed": space_ok, "detail": space_detail})

    port_ok = isinstance(server_port, int) and 1024 <= server_port <= 65535
    checks.append({
        "id": "bridge-port",
        "passed": port_ok,
        "detail": f"bound on {HOST}:{server_port}" if port_ok else "bridge port out of range",
    })

    checks.append({
        "id": "userscript-protocol",
        "passed": True,
        "detail": f"API v{API_VERSION} compatible",
    })

    return {
        "apiVersion": API_VERSION,
        "ok": all(item["passed"] for item in checks),
        "safetyMarginBytes": SAFETY_MARGIN_BYTES,
        "checks": checks,
    }


def bind_clean_server(
    preferred_port: int | None,
    token_store: PairingTokenStore,
    butler: ButlerDaemon | None = None,
    approve_pairing=None,
    location_store: LocationStore | None = None,
    config_path: Path | None = None,
) -> IoHTTPServer:
    """Bind to an explicit port, or probe for a clean unused loopback port starting at DEFAULT_PORT."""
    kwargs = {"butler": butler, "location_store": location_store, "config_path": config_path}
    if approve_pairing is not None:
        kwargs["approve_pairing"] = approve_pairing
    if preferred_port is not None:
        return IoHTTPServer((HOST, preferred_port), token_store, **kwargs)
    for candidate in range(DEFAULT_PORT, DEFAULT_PORT + PORT_FALLBACK_SPAN):
        try:
            return IoHTTPServer((HOST, candidate), token_store, **kwargs)
        except OSError as error:
            if error.errno not in (errno.EADDRINUSE, getattr(errno, "WSAEADDRINUSE", 10048)):
                raise
    return IoHTTPServer((HOST, 0), token_store, **kwargs)


class PairingTokenStore:
    """Stores the shared token outside the web origin with owner-only access."""

    def __init__(self, directory: Path):
        self.directory = directory
        self.path = directory / "browser-token"
        self._lock = threading.Lock()

    def create_after_approval(self) -> str | None:
        with self._lock:
            ensure_private_directory(self.directory)
            if self.path.exists():
                return None
            token = secrets.token_urlsafe(32)
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
            flags |= getattr(os, "O_NOFOLLOW", 0)
            try:
                descriptor = os.open(self.path, flags, 0o600)
            except FileExistsError:
                return None
            try:
                with os.fdopen(descriptor, "w", encoding="ascii") as output:
                    output.write(token)
                    output.flush()
                    os.fsync(output.fileno())
            except Exception:
                try:
                    self.path.unlink()
                except OSError:
                    pass
                raise
            return token

    def matches(self, candidate: str) -> bool:
        if not candidate or len(candidate) > 128:
            return False
        try:
            if os.name == "posix":
                info = self.path.lstat()
                if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
                    return False
                if stat.S_IMODE(info.st_mode) & 0o077:
                    return False
            stored = self.path.read_text(encoding="ascii").strip()
        except (OSError, UnicodeError):
            return False
        return bool(stored) and hmac.compare_digest(stored, candidate)

    def clear(self) -> None:
        with self._lock:
            try:
                self.path.unlink()
            except FileNotFoundError:
                pass


def confirm_pairing_with_zenity() -> bool:
    """Show a trusted native confirmation; page-controlled strings never enter it."""
    candidates = (Path("/usr/bin/zenity"), Path("/usr/local/bin/zenity"))
    binary = next((item for item in candidates if item.is_file() and os.access(item, os.X_OK)), None)
    if binary is None:
        return False
    try:
        result = subprocess.run(
            [str(binary), "--question", "--title=Pair Phobos", "--timeout=60",
             "--text=Allow the Phobos browser userscript on itch.io to pair with this computer?"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=65,
            check=False,
        )
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


class ButlerDaemon:
    """Starts a locally configured butlerd and authenticates its documented TCP session."""

    def __init__(self, executable: str | None, directory: Path):
        self.executable = executable
        self.directory = directory
        self.process: subprocess.Popen[str] | None = None
        self.ready = False
        self._reader: threading.Thread | None = None
        self._messages: queue.Queue[dict | None] = queue.Queue()
        self._rpc_lock = threading.Lock()
        self._rpc_id = 1
        self._connection: socket.socket | None = None
        self._stream = None

    def start(self) -> bool:
        if not self.executable:
            return False
        executable = Path(self.executable).expanduser()
        if not executable.is_absolute() or not executable.is_file() or not os.access(executable, os.X_OK):
            raise ValueError("butler path must be an absolute executable file")
        ensure_private_directory(self.directory)
        self.process = subprocess.Popen(
            [str(executable), "daemon", "--json", "--transport", "tcp", "--keep-alive",
             "--dbpath", str(self.directory / "butler.db"), "--address", "https://itch.io",
             "--user-agent", f"Phobos/{VERSION}", "--destiny-pid", str(os.getpid())],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            close_fds=True,
        )
        self._reader = threading.Thread(target=self._read_notifications, daemon=True)
        self._reader.start()
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                self.stop()
                return False
            try:
                message = self._messages.get(timeout=min(0.25, max(0, deadline - time.monotonic())))
            except queue.Empty:
                continue
            if message is None:
                break
            if message.get("type") == "butlerd/listen-notification":
                try:
                    self._authenticate(message)
                except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError):
                    self.stop()
                    return False
                self.ready = True
                return True
        self.stop()
        return False

    def _read_notifications(self) -> None:
        assert self.process and self.process.stdout
        try:
            for line in self.process.stdout:
                if len(line.encode("utf-8", "replace")) > MAX_BUTLER_LINE_BYTES:
                    self._messages.put(None)
                    return
                try:
                    item = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(item, dict):
                    self._messages.put(item)
        finally:
            self._messages.put(None)

    @staticmethod
    def _parse_loopback_address(value: str) -> tuple[str, int]:
        parsed = urlsplit(f"//{value}")
        if not parsed.hostname or parsed.port is None or parsed.path or parsed.query or parsed.fragment:
            raise ValueError("invalid butlerd listen address")
        address = ipaddress.ip_address(parsed.hostname)
        if not address.is_loopback:
            raise ValueError("butlerd must listen on a loopback address")
        return parsed.hostname, parsed.port

    def _authenticate(self, notification: dict) -> None:
        secret = notification.get("secret")
        tcp = notification.get("tcp")
        if not isinstance(secret, str) or not secret or len(secret) > 512 or not isinstance(tcp, dict):
            raise ValueError("invalid butlerd listen notification")
        host, port = self._parse_loopback_address(tcp.get("address", ""))
        request = json.dumps({
            "jsonrpc": "2.0", "id": 1, "method": "Meta.Authenticate", "params": {"secret": secret}
        }, separators=(",", ":")).encode("utf-8") + b"\\n"
        connection = socket.create_connection((host, port), timeout=5)
        connection.settimeout(15)
        connection.sendall(request)
        stream = connection.makefile("rb")
        response_line = stream.readline(MAX_BUTLER_LINE_BYTES + 1)
        if len(response_line) > MAX_BUTLER_LINE_BYTES:
            raise ValueError("butlerd handshake response exceeded limit")
        response = json.loads(response_line)
        result = response.get("result") if isinstance(response, dict) else None
        if not isinstance(response, dict) or response.get("id") != 1 or not isinstance(result, dict) or result.get("ok") is not True:
            stream.close()
            connection.close()
            raise ValueError("butlerd authentication failed")
        self._connection = connection
        self._stream = stream

    def call(self, method: str, params: dict | None = None) -> dict:
        if method not in {"Profile.List", "Profile.UseSavedLogin", "Fetch.ProfileOwnedKeys", "Fetch.Caves"}:
            raise ValueError("unsupported butlerd method")
        with self._rpc_lock:
            if not self.ready or self._connection is None or self._stream is None:
                raise ConnectionError("butlerd is not ready")
            self._rpc_id += 1
            request_id = self._rpc_id
            payload = json.dumps({"jsonrpc": "2.0", "id": request_id, "method": method,
                                  "params": params or {}}, separators=(",", ":")).encode("utf-8") + b"\\n"
            self._connection.sendall(payload)
            while True:
                line = self._stream.readline(MAX_BUTLER_LINE_BYTES + 1)
                if not line or len(line) > MAX_BUTLER_LINE_BYTES:
                    self.ready = False
                    raise ConnectionError("butlerd connection closed or sent an oversized message")
                message = json.loads(line)
                if not isinstance(message, dict):
                    continue
                if message.get("id") != request_id:
                    if "method" in message and "id" in message:
                        reply = {"jsonrpc": "2.0", "id": message["id"], "error": {"code": -32601, "message": "Method not found"}}
                        self._connection.sendall(json.dumps(reply, separators=(",", ":")).encode("utf-8") + b"\\n")
                    continue
                if "error" in message:
                    raise ValueError("butlerd request failed")
                result = message.get("result")
                if not isinstance(result, dict):
                    raise ValueError("butlerd returned an invalid result")
                return result

    def stop(self) -> None:
        self.ready = False
        if self._stream:
            try:
                self._stream.close()
            except OSError:
                pass
            self._stream = None
        if self._connection:
            try:
                self._connection.close()
            except OSError:
                pass
            self._connection = None
        process = self.process
        if process and process.poll() is None:
            try:
                process.terminate()
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=3)
        if self._reader and self._reader is not threading.current_thread():
            self._reader.join(timeout=1)
        if process and process.stdout:
            process.stdout.close()
        self.process = None


class IoHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, address: tuple[str, int], token_store: PairingTokenStore,
                 approve_pairing=confirm_pairing_with_zenity, butler: ButlerDaemon | None = None,
                 diagnostics_runner=run_io_diagnostics, location_store: LocationStore | None = None,
                 config_path: Path | None = None):
        self.token_store = token_store
        self.approve_pairing = approve_pairing
        self.butler = butler
        self.diagnostics_runner = diagnostics_runner
        self.location_store = location_store or LocationStore(token_store.directory)
        self.config_path = config_path
        self.pairing_lock = threading.Lock()
        self.diagnostics_lock = threading.Lock()
        self.butler_lock = threading.Lock()
        self.last_pair_attempt = 0.0
        super().__init__(address, IoRequestHandler)
        self.expected_host = f"{HOST}:{self.server_port}"


class IoRequestHandler(BaseHTTPRequestHandler):
    server: IoHTTPServer
    protocol_version = "HTTP/1.1"

    def log_message(self, _format: str, *_args: object) -> None:
        return

    def _send_json(self, code: int, data: dict) -> None:
        payload = json.dumps(data, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(payload)

    def _valid_request_origin(self) -> bool:
        origin = self.headers.get("Origin")
        if origin is None:
            return True
        try:
            parsed = urlsplit(origin)
            host = (parsed.hostname or "").lower()
            return (parsed.scheme == "https" and not parsed.path and not parsed.query and not parsed.fragment
                    and parsed.port is None and not parsed.username and not parsed.password
                    and (host == "itch.io" or host.endswith(".itch.io")))
        except ValueError:
            return False

    def _valid_request_host(self) -> bool:
        try:
            remote = ipaddress.ip_address(self.client_address[0])
            return remote.is_loopback and self.headers.get("Host") == self.server.expected_host
        except (ValueError, KeyError):
            return False

    def _read_bounded_body(self) -> bytes | None:
        if self.headers.get("Transfer-Encoding"):
            return None
        raw_length = self.headers.get("Content-Length", "0")
        if not raw_length.isascii() or not raw_length.isdigit():
            return None
        length = int(raw_length)
        if length > MAX_BODY_BYTES:
            return None
        return self.rfile.read(length)

    def _require_token(self) -> bool:
        supplied = self.headers.get("X-Io-Token", "")
        if not self.server.token_store.matches(supplied):
            self._send_json(401, {"error": "unauthorized"})
            return False
        return True

    def do_POST(self) -> None:
        if not self._valid_request_host() or not self._valid_request_origin():
            self._send_json(403, {"error": "request rejected"})
            return
        if self.headers.get_content_type() != "application/json":
            self._send_json(415, {"error": "content type rejected"})
            return
        parsed = urlsplit(self.path)
        if parsed.query or parsed.fragment:
            self._send_json(404, {"error": "not found"})
            return
        body = self._read_bounded_body()
        if body is None:
            self._send_json(413, {"error": "request body rejected"})
            return
        payload = {}
        if body and parsed.path in {PAIR_PATH, STATUS_PATH, DIAGNOSTICS_PATH}:
            self._send_json(400, {"error": "request body must be empty"})
            return
        if body:
            try:
                payload = json.loads(body)
            except (UnicodeDecodeError, json.JSONDecodeError):
                self._send_json(400, {"error": "invalid JSON"})
                return
            if not isinstance(payload, dict):
                self._send_json(400, {"error": "invalid request"})
                return

        if parsed.path == PAIR_PATH:
            if payload:
                self._send_json(400, {"error": "unknown fields"})
            else:
                self._handle_pair()
        elif parsed.path == FORGET_PATH:
            if payload:
                self._send_json(400, {"error": "unknown fields"})
            else:
                self._handle_forget()
        elif parsed.path == LOCATIONS_PATH:
            self._handle_add_location(payload)
        elif parsed.path == LOCATIONS_DEFAULT_PATH:
            self._handle_set_default_location(payload)
        else:
            self._send_json(404, {"error": "not found"})

    def _handle_pair(self) -> None:
        if self.headers.get("X-Io-Pairing") != "io-browser-pair-v1":
            self._send_json(403, {"error": "pairing requires the Phobos userscript"})
            return
        if not self.server.pairing_lock.acquire(blocking=False):
            self._send_json(429, {"error": "pairing request already in progress"})
            return
        try:
            now = time.monotonic()
            if now - self.server.last_pair_attempt < 60:
                self._send_json(429, {"error": "pairing is rate limited"})
                return
            self.server.last_pair_attempt = now
            if self.server.token_store.path.exists():
                self._send_json(409, {"error": "already paired; reset pairing locally first"})
                return
            try:
                approved = bool(self.server.approve_pairing())
            except Exception:
                approved = False
            if not approved:
                self._send_json(403, {"error": "pairing was not approved"})
                return
            try:
                token = self.server.token_store.create_after_approval()
            except OSError:
                token = None
            if token is None:
                self._send_json(409, {"error": "pairing is already active or storage is unavailable"})
                return
            self._send_json(200, {"token": token, "version": VERSION, "apiVersion": API_VERSION})
        finally:
            self.server.pairing_lock.release()

    def _handle_status(self) -> None:
        if not self._require_token():
            return
        self._send_json(200, {
            "service": "Phobos", "version": VERSION, "apiVersion": API_VERSION,
            "butlerd": "ready" if self.server.butler and self.server.butler.ready else "not-configured",
        })

    def _handle_diagnostics(self) -> None:
        if not self._require_token():
            return
        if not self.server.diagnostics_lock.acquire(blocking=False):
            self._send_json(429, {"error": "diagnostics already running"})
            return
        try:
            report = self.server.diagnostics_runner()
            self._send_json(200, report if isinstance(report, dict) else {
                "apiVersion": API_VERSION, "ok": False, "checks": [], "error": "diagnostics-failed"
            })
        except Exception:
            self._send_json(200, {"apiVersion": API_VERSION, "ok": False, "checks": [], "error": "diagnostics-failed"})
        finally:
            self.server.diagnostics_lock.release()

    def _handle_list_locations(self) -> None:
        if not self._require_token():
            return
        self._send_json(200, {
            "apiVersion": API_VERSION,
            "safetyMarginBytes": SAFETY_MARGIN_BYTES,
            "locations": self.server.location_store.list_locations(),
        })

    def _handle_add_location(self, payload: dict) -> None:
        if not self._require_token():
            return
        allowed = {"label", "path", "removable", "setDefault"}
        if not set(payload).issubset(allowed) or "label" not in payload or "path" not in payload:
            self._send_json(400, {"error": "invalid location payload"})
            return
        removable = payload.get("removable", False)
        set_default = payload.get("setDefault", False)
        if not isinstance(removable, bool) or not isinstance(set_default, bool):
            self._send_json(400, {"error": "invalid boolean flag"})
            return
        try:
            created, locations = self.server.location_store.add_location(
                payload["label"], payload["path"], removable=removable, set_default=set_default
            )
            self._send_json(200, {"apiVersion": API_VERSION, "location": created, "locations": locations})
        except (ValueError, OSError) as error:
            self._send_json(400, {"error": str(error)})

    def _handle_set_default_location(self, payload: dict) -> None:
        if not self._require_token():
            return
        if set(payload) != {"id"}:
            self._send_json(400, {"error": "invalid default location payload"})
            return
        try:
            locations = self.server.location_store.set_default(payload["id"])
        except (ValueError, OSError) as error:
            self._send_json(400, {"error": str(error)})
            return
        if locations is None:
            self._send_json(404, {"error": "location not found"})
            return
        self._send_json(200, {"apiVersion": API_VERSION, "locations": locations})

    def _handle_doctor(self) -> None:
        if not self._require_token():
            return
        report = run_doctor_checks(self.server.config_path, self.server.location_store, self.server.server_port)
        self._send_json(200, report)

    def _handle_forget(self) -> None:
        if not self._require_token():
            return
        self.server.token_store.clear()
        self._send_json(200, {"forgotten": True})

    def do_GET(self) -> None:
        if not self._valid_request_host() or not self._valid_request_origin():
            self._send_json(403, {"error": "request rejected"})
            return
        parsed = urlsplit(self.path)
        if parsed.query or parsed.fragment:
            self._send_json(404, {"error": "not found"})
            return
        if parsed.path == STATUS_PATH:
            self._handle_status()
        elif parsed.path == DIAGNOSTICS_PATH:
            self._handle_diagnostics()
        elif parsed.path == LOCATIONS_PATH:
            self._handle_list_locations()
        elif parsed.path == DOCTOR_PATH:
            self._handle_doctor()
        else:
            self._send_json(404, {"error": "not found"})

    def do_OPTIONS(self) -> None:
        self._send_json(405, {"error": "method not allowed"})


def _default_is_root() -> bool:
    return hasattr(os, "geteuid") and os.geteuid() == 0


def main(argv: list[str] | None = None, is_root: Callable[[], bool] = _default_is_root) -> int:
    parser = argparse.ArgumentParser(description="Phobos loopback bridge")
    parser.add_argument("--port", type=int, default=None, help="explicit loopback port (1024-65535); defaults to clean port starting at 47615")
    parser.add_argument("--butler", help="absolute path to a trusted butler executable")
    parser.add_argument("--reset-pairing", action="store_true", help="remove the local browser pairing token and exit")
    args = parser.parse_args(argv)
    if args.port is not None and not 1024 <= args.port <= 65535:
        parser.error("--port must be between 1024 and 65535")

    if is_root():
        print("Phobos refuses to run as root.", file=sys.stderr)
        return 1
    directory = data_directory()
    ensure_private_directory(directory)
    config_dir = config_directory()
    token_store = PairingTokenStore(directory)
    location_store = LocationStore(directory)
    if args.reset_pairing:
        token_store.clear()
        print("Phobos pairing token removed.")
        return 0

    butler = ButlerDaemon(args.butler, directory)
    if args.butler:
        try:
            if not butler.start():
                print("Phobos: butlerd did not complete its authenticated handshake; bridge will start without it.", file=sys.stderr)
        except (OSError, ValueError) as error:
            butler.stop()
            print(f"Phobos: butlerd could not be started: {error}", file=sys.stderr)
    try:
        server = bind_clean_server(args.port, token_store, butler=butler, location_store=location_store)
    except OSError as error:
        butler.stop()
        print(f"Phobos bridge could not bind to loopback: {error}", file=sys.stderr)
        return 1
    server.config_path = ensure_private_config(config_dir, server.server_port)
    print(f"Phobos bridge listening at http://{HOST}:{server.server_port}")
    print("Pairing requires approval in a native confirmation dialog.")
    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        butler.stop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`,
    'test_phobos_bridge.py': `import http.client
import json
import os
import socket
import stat
import tempfile
import threading
import unittest
from collections import namedtuple
from pathlib import Path

from phobos_bridge import (
    ButlerDaemon,
    IoHTTPServer,
    LocationStore,
    PairingTokenStore,
    SAFETY_MARGIN_BYTES,
    bind_clean_server,
    ensure_private_config,
    main as bridge_main,
)

DiskUsage = namedtuple("DiskUsage", ["total", "used", "free"])


class IoBridgeTests(unittest.TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tempdir.cleanup)
        base = Path(self.tempdir.name)
        self.data_dir = base / "io-data"
        self.default_games_dir = base / "games-default"
        self.config_path = ensure_private_config(base / "cfg", 47615)
        self.token_store = PairingTokenStore(self.data_dir)
        self.location_store = LocationStore(
            self.data_dir,
            default_install_dir=self.default_games_dir,
            disk_usage_fn=lambda _p: DiskUsage(100 * 1024**3, 10 * 1024**3, 90 * 1024**3),
        )
        self.server = IoHTTPServer(
            ("127.0.0.1", 0),
            self.token_store,
            approve_pairing=lambda: True,
            location_store=self.location_store,
            config_path=self.config_path,
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._close_server)

    def _close_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def request(self, path, headers=None, body=None, method="POST"):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        self.addCleanup(connection.close)
        request_headers = {"Content-Type": "application/json", **(headers or {})}
        connection.request(method, path, body=body, headers=request_headers)
        response = connection.getresponse()
        return response.status, response.headers, response.read()

    def paired_token(self):
        status, headers, body = self.request("/v1/pair", {"X-Io-Pairing": "io-browser-pair-v1"})
        self.assertEqual(status, 200)
        self.assertNotIn("Access-Control-Allow-Origin", headers)
        token = json.loads(body)["token"]
        self.assertGreaterEqual(len(token), 40)
        return token

    def test_pairing_needs_approval_and_saves_a_private_random_token(self):
        token = self.paired_token()
        self.assertTrue(self.token_store.matches(token))
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(self.token_store.path.stat().st_mode), 0o600)
            self.assertEqual(stat.S_IMODE(self.token_store.directory.stat().st_mode), 0o700)
        status, _, _ = self.request("/v1/pair", {"X-Io-Pairing": "io-browser-pair-v1"})
        self.assertEqual(status, 429)

    def test_unapproved_pairing_does_not_create_a_token(self):
        self.server.approve_pairing = lambda: False
        status, _, body = self.request("/v1/pair", {"X-Io-Pairing": "io-browser-pair-v1"})
        self.assertEqual(status, 403)
        self.assertFalse(self.token_store.path.exists())
        self.assertEqual(json.loads(body)["error"], "pairing was not approved")

    def test_plain_web_post_cannot_start_pairing_prompt(self):
        status, _, body = self.request("/v1/pair")
        self.assertEqual(status, 403)
        self.assertEqual(json.loads(body)["error"], "pairing requires the Phobos userscript")
        self.assertFalse(self.token_store.path.exists())

    def test_dns_rebinding_host_is_rejected(self):
        token = self.paired_token()
        status, _, _ = self.request("/v1/status", {"Host": "localhost:" + str(self.server.server_port), "X-Io-Token": token}, method="GET")
        self.assertEqual(status, 403)
        status, _, _ = self.request("/v1/status", {"Host": "attacker.example:" + str(self.server.server_port), "X-Io-Token": token}, method="GET")
        self.assertEqual(status, 403)

    def test_routes_use_only_the_configured_methods_and_forget_invalidates_token(self):
        token = self.paired_token()
        status, _, _ = self.request("/v1/status", {"X-Io-Token": token}, method="GET")
        self.assertEqual(status, 200)
        status, _, _ = self.request("/v1/status", {"X-Io-Token": token}, method="POST")
        self.assertEqual(status, 404)
        status, _, _ = self.request("/v1/pairing/forget", {"X-Io-Token": token})
        self.assertEqual(status, 200)
        self.assertFalse(self.token_store.matches(token))
        status, _, _ = self.request("/v1/status", {"X-Io-Token": token}, method="GET")
        self.assertEqual(status, 401)

    def test_wrong_content_type_is_rejected(self):
        token = self.paired_token()
        status, _, body = self.request("/v1/pairing/forget", {"X-Io-Token": token, "Content-Type": "text/plain"})
        self.assertEqual(status, 415)
        self.assertEqual(json.loads(body)["error"], "content type rejected")

    def test_unknown_fields_and_action_are_rejected(self):
        token = self.paired_token()
        status, _, _ = self.request("/v1/pairing/forget", {"X-Io-Token": token}, body='{"unexpected":true}')
        self.assertEqual(status, 400)
        status, _, _ = self.request("/v1/unknown-action", {"X-Io-Token": token})
        self.assertEqual(status, 404)

    def test_status_rejects_missing_token(self):
        status, _, body = self.request("/v1/status", method="GET")
        self.assertEqual(status, 401)
        self.assertEqual(json.loads(body)["error"], "unauthorized")

    def test_status_requires_exact_host_and_correct_token(self):
        token = self.paired_token()
        status, _, _ = self.request("/v1/status", {"X-Io-Token": "wrong"}, method="GET")
        self.assertEqual(status, 401)
        status, _, _ = self.request("/v1/status", {"Host": "127.0.0.1:1", "X-Io-Token": token}, method="GET")
        self.assertEqual(status, 403)
        status, _, _ = self.request("/v1/status", {"Origin": "https://attacker.invalid", "X-Io-Token": token}, method="GET")
        self.assertEqual(status, 403)
        status, _, _ = self.request("/v1/status", {"Origin": "https://itch.io/unexpected-path", "X-Io-Token": token}, method="GET")
        self.assertEqual(status, 403)
        status, _, body = self.request("/v1/status", {"X-Io-Token": token}, method="GET")
        self.assertEqual(status, 200)
        payload = json.loads(body)
        self.assertEqual(payload["service"], "Phobos")
        self.assertEqual(payload["apiVersion"], 1)

    def test_only_fixed_empty_post_routes_are_available(self):
        token = self.paired_token()
        status, _, _ = self.request("/v1/status?method=Launch", {"X-Io-Token": token})
        self.assertEqual(status, 404)
        status, _, _ = self.request("/v1/pair", {"X-Io-Pairing": "io-browser-pair-v1"}, body="{}")
        self.assertEqual(status, 400)
        status, _, _ = self.request("/v1/pairing/forget", {"X-Io-Token": token, "Transfer-Encoding": "chunked"})
        self.assertEqual(status, 413)

    def test_diagnostics_requires_pairing_and_returns_the_fixed_safe_report(self):
        safe_report = {"apiVersion": 1, "ok": True, "checks": [
            {"id": "io-js-syntax", "passed": True},
            {"id": "userscript-syntax", "passed": True},
            {"id": "python-tests", "passed": True, "tests": 10, "failures": 0},
        ]}
        self.server.diagnostics_runner = lambda: safe_report
        status, _, _ = self.request("/v1/diagnostics", {"X-Io-Token": "wrong"}, method="GET")
        self.assertEqual(status, 401)
        token = self.paired_token()
        status, headers, body = self.request("/v1/diagnostics", {"X-Io-Token": token}, method="GET")
        self.assertEqual(status, 200)
        self.assertNotIn("Access-Control-Allow-Origin", headers)
        self.assertEqual(json.loads(body), safe_report)

    def test_root_execution_is_refused_via_injectable_check(self):
        code = bridge_main([], is_root=lambda: True)
        self.assertEqual(code, 1)

    def test_config_file_uses_private_0600_permissions(self):
        cfg_dir = Path(self.tempdir.name) / "cfg2"
        cfg_path = ensure_private_config(cfg_dir, 47615)
        self.assertIn("bridge_port = 47615", cfg_path.read_text(encoding="utf-8"))
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(cfg_dir.stat().st_mode), 0o700)
            self.assertEqual(stat.S_IMODE(cfg_path.stat().st_mode), 0o600)

    def test_bind_clean_server_falls_back_to_unused_loopback_port(self):
        clean_server = bind_clean_server(None, self.token_store, approve_pairing=lambda: True, location_store=self.location_store)
        try:
            self.assertGreaterEqual(clean_server.server_port, 1024)
            self.assertEqual(clean_server.expected_host, f"127.0.0.1:{clean_server.server_port}")
        finally:
            clean_server.server_close()

    def test_locations_default_add_switch_and_private_storage(self):
        token = self.paired_token()
        status, _, body = self.request("/v1/locations", {"X-Io-Token": token}, method="GET")
        self.assertEqual(status, 200)
        data = json.loads(body)
        self.assertEqual(data["safetyMarginBytes"], SAFETY_MARGIN_BYTES)
        self.assertEqual(len(data["locations"]), 1)
        self.assertTrue(data["locations"][0]["isDefault"])
        self.assertTrue(data["locations"][0]["meetsSafetyMargin"])

        second_dir = Path(self.tempdir.name) / "archive-drive"
        second_dir.mkdir()
        status, _, body = self.request(
            "/v1/locations",
            {"X-Io-Token": token},
            body=json.dumps({"label": "Archive Drive", "path": str(second_dir), "removable": True, "setDefault": False}),
        )
        self.assertEqual(status, 200)
        created = json.loads(body)["location"]
        self.assertEqual(created["label"], "Archive Drive")
        self.assertTrue(created["removable"])
        self.assertFalse(created["isDefault"])

        status, _, body = self.request(
            "/v1/locations/default",
            {"X-Io-Token": token},
            body=json.dumps({"id": created["id"]}),
        )
        self.assertEqual(status, 200)
        locs = json.loads(body)["locations"]
        self.assertTrue(any(loc["id"] == created["id"] and loc["isDefault"] for loc in locs))
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(self.location_store.path.stat().st_mode), 0o600)

    def test_locations_rejects_system_paths_relative_paths_symlinks_and_unknown_fields(self):
        token = self.paired_token()
        for bad_path in ("/etc", "relative/games", "/usr/bin"):
            status, _, _ = self.request(
                "/v1/locations",
                {"X-Io-Token": token},
                body=json.dumps({"label": "Bad", "path": bad_path}),
            )
            self.assertEqual(status, 400)
        if os.name == "posix":
            link_path = Path(self.tempdir.name) / "sym-games"
            link_path.symlink_to(self.default_games_dir)
            status, _, _ = self.request(
                "/v1/locations",
                {"X-Io-Token": token},
                body=json.dumps({"label": "Link", "path": str(link_path)}),
            )
            self.assertEqual(status, 400)
        status, _, _ = self.request(
            "/v1/locations",
            {"X-Io-Token": token},
            body=json.dumps({"label": "Extra", "path": str(self.default_games_dir), "extra": 1}),
        )
        self.assertEqual(status, 400)

    def test_doctor_reports_pass_and_flags_low_free_space_below_safety_margin(self):
        status, _, _ = self.request("/v1/doctor", method="GET")
        self.assertEqual(status, 401)
        token = self.paired_token()
        status, _, body = self.request("/v1/doctor", {"X-Io-Token": token}, method="GET")
        self.assertEqual(status, 200)
        report = json.loads(body)
        self.assertTrue(report["ok"])
        self.assertEqual(len(report["checks"]), 5)

        self.location_store.disk_usage_fn = lambda _p: DiskUsage(10 * 1024**3, 9 * 1024**3, 512 * 1024**2)
        status, _, body = self.request("/v1/doctor", {"X-Io-Token": token}, method="GET")
        self.assertEqual(status, 200)
        report = json.loads(body)
        self.assertFalse(report["ok"])
        space_check = next(c for c in report["checks"] if c["id"] == "free-space")
        self.assertFalse(space_check["passed"])

    def test_butlerd_handshake_sends_only_the_documented_auth_request_to_loopback(self):
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        self.addCleanup(listener.close)
        observed = {}

        def fake_butlerd():
            connection, _ = listener.accept()
            with connection:
                line = connection.makefile("rb").readline(8193)
                observed.update(json.loads(line))
                connection.sendall(b'{"jsonrpc":"2.0","id":1,"result":{"ok":true}}\\n')

        worker = threading.Thread(target=fake_butlerd, daemon=True)
        worker.start()
        daemon = ButlerDaemon(None, Path(self.tempdir.name))
        daemon._authenticate({
            "type": "butlerd/listen-notification",
            "secret": "test-secret",
            "tcp": {"address": f"127.0.0.1:{listener.getsockname()[1]}"},
        })
        worker.join(timeout=2)
        self.assertEqual(observed["method"], "Meta.Authenticate")
        self.assertEqual(observed["params"], {"secret": "test-secret"})
        with self.assertRaises(ValueError):
            daemon._parse_loopback_address("192.0.2.10:1234")

    def test_butler_rpc_exposes_only_fixed_wo2_calls_and_shapes(self):
        source = Path(__file__).with_name("phobos_bridge.py").read_text(encoding="utf-8")
        for method in ("Profile.List", "Profile.UseSavedLogin", "Fetch.ProfileOwnedKeys", "Fetch.Caves"):
            self.assertIn(method, source)
        self.assertIn('method not in {"Profile.List", "Profile.UseSavedLogin", "Fetch.ProfileOwnedKeys", "Fetch.Caves"}', source)


if __name__ == "__main__":
    unittest.main()
`,
    'test_io_userscript.py': `import unittest
from pathlib import Path
import shutil
import subprocess


class IoUserscriptTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = (Path(__file__).parent / "io.user.js").read_text(encoding="utf-8")

    def test_bridge_permissions_are_exact_loopback_only(self):
        self.assertIn("// @connect      127.0.0.1", self.source)
        self.assertNotIn("// @connect      *", self.source)
        self.assertIn("const DEFAULT_PORT = 47615;", self.source)

    def test_pairing_secret_uses_userscript_storage_not_page_storage(self):
        self.assertIn("GM_setValue", self.source)
        self.assertIn("GM.getValue", self.source)
        self.assertNotIn("localStorage.setItem(TOKEN_KEY", self.source)
        self.assertNotIn("textContent = token", self.source)
        self.assertIn("'X-Io-Token': token", self.source)

    def test_only_fixed_bridge_routes_are_called(self):
        self.assertIn("/v1/pair", self.source)
        self.assertIn("/v1/status", self.source)
        self.assertIn("/v1/diagnostics", self.source)
        self.assertIn("/v1/doctor", self.source)
        self.assertNotIn("/jsonrpc", self.source)
        self.assertIn("'X-Io-Pairing': 'io-browser-pair-v1'", self.source)

    def test_settings_exposes_safe_authenticated_diagnostics(self):
        self.assertIn("Phobos Settings & Diagnostics", self.source)
        self.assertIn("host.attachShadow({mode: 'closed'})", self.source)
        self.assertIn("aria-live", self.source)
        self.assertIn("el('li', {textContent: label + ': ' + (check.passed ? 'passed' : 'failed') + counts})", self.source)
        self.assertNotIn("innerHTML", self.source)

    def test_my_collections_responsive_css_thumbnail_overlay_and_marte_interop(self):
        self.assertIn("phobos-thumb-download", self.source)
        self.assertIn("rated_games_widget", self.source)
        self.assertIn("purchased_games_widget", self.source)
        self.assertIn("@media(max-width:400px),(max-height:400px)", self.source)
        self.assertIn("html.marte-modal-open #phobos-launcher-host", self.source)
        self.assertIn("marte-hidden", self.source)

    def test_v034_three_wheels_ledger_tickers_and_deimos_hook(self):
        self.assertIn("wheel-year", self.source)
        self.assertIn("wheel-calc", self.source)
        self.assertIn("fixed13", self.source)
        self.assertIn("GREGORIAN_MONTHS", self.source)
        self.assertIn("phobos_ledger_v1", self.source)
        self.assertIn("phobos:dom-enhanced", self.source)
        self.assertIn("phobos-top-jams-rss", self.source)
        self.assertIn("phobos-bottom-rss-ticker", self.source)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required to inspect the embedded userscript")
    def test_userscript_matches_the_copy_embedded_in_io_js(self):
        result = subprocess.run(
            [shutil.which("node"), str(Path(__file__).parent / "phobos.js"), "userscript", "--stdout"],
            cwd=Path("/"), stdin=subprocess.DEVNULL, capture_output=True, text=True,
            timeout=10, check=False, shell=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, self.source)

    def test_phobos_identity_and_marte_relative_launcher(self):
        self.assertIn("// @name         🌘 Phobos", self.source)
        self.assertIn("// @author       Armando Cornaglia", self.source)
        self.assertIn("// @license      MIT", self.source)
        self.assertIn("// @icon         https://itch.io/favicon.ico", self.source)
        self.assertIn("const makeMoon = (tone, shadow) =>", self.source)
        self.assertIn("className: 'deimos'", self.source)
        self.assertIn("const idealLeft = rect.left - (rowWidth + 10)", self.source)
        self.assertIn("getElementById('marte-heart')", self.source)


if __name__ == "__main__":
    unittest.main()
`,
    'test_io_cli.py': `import shutil
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).parent


class IoCliTests(unittest.TestCase):
    def test_io_needs_no_module_imports_or_package_manifest(self):
        source = (ROOT / "phobos.js").read_text(encoding="utf-8")
        self.assertIn("process.getBuiltinModule", source)
        self.assertNotRegex(source, r"(?m)^import\s+path\s+from")
        self.assertNotRegex(source, r"""require\(['"]node:path['"]\)""")
        self.assertTrue(source.startswith("// ==UserScript==\\n") or "// ==UserScript==\\n" in source[:200])

    def test_setup_runs_diagnostics_before_starting_bridge(self):
        source = (ROOT / "phobos.js").read_text(encoding="utf-8")
        setup = source.split("function setupAndStart(args) {", 1)[1].split("\\n}", 1)[0]
        self.assertLess(setup.index("runDiagnostics()"), setup.index("startBridge(args)"))
        self.assertIn("if (!report.ok)", setup)

    @unittest.skipUnless(shutil.which("node"), "Node.js is required to execute phobos.js")
    def test_executable_help_documents_single_setup_entrypoint(self):
        result = subprocess.run(
            [shutil.which("node"), str(ROOT / "phobos.js"), "--help"],
            cwd=Path("/"), stdin=subprocess.DEVNULL, capture_output=True, text=True,
            timeout=10, check=False, shell=False,
        )
        self.assertEqual(result.returncode, 0)
        self.assertIn("Usage: node ./phobos.js [setup", result.stdout)


if __name__ == "__main__":
    unittest.main()
`
};

function runtimeDirectory() {
    const cacheRoot = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
    if (!path.isAbsolute(cacheRoot)) throw new Error('XDG_CACHE_HOME must be an absolute path.');
    return path.join(cacheRoot, 'io', 'runtime-v1');
}

function writePrivateFile(directory, name, contents, mode = 0o600) {
    const destination = path.join(directory, name);
    const noFollow = fs.constants.O_NOFOLLOW || 0;
    const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | noFollow;
    const fd = fs.openSync(destination, flags, mode);
    try {
        if (!fs.fstatSync(fd).isFile()) throw new Error('Phobos runtime entry is not a regular file.');
        if (typeof fs.fchmodSync === 'function') fs.fchmodSync(fd, mode);
        fs.writeFileSync(fd, contents);
    } finally {
        fs.closeSync(fd);
    }
    return destination;
}

function prepareRuntime() {
    const directory = runtimeDirectory();
    fs.mkdirSync(directory, {recursive: true, mode: 0o700});
    const info = fs.lstatSync(directory);
    if (!info.isDirectory() || info.isSymbolicLink() ||
        (typeof process.getuid === 'function' && info.uid !== process.getuid())) {
        throw new Error('Phobos runtime directory must be a private directory owned by this user.');
    }
    if ((info.mode & 0o077) !== 0) fs.chmodSync(directory, 0o700);
    for (const [name, contents] of Object.entries(BUNDLED_ASSETS)) {
        writePrivateFile(directory, name, Buffer.from(contents, 'utf8'));
    }
    writePrivateFile(directory, 'io.user.js', USERSCRIPT_SOURCE);
    const bundledEntry = path.join(directory, 'phobos.js');
    if (path.resolve(SCRIPT_PATH) !== path.resolve(bundledEntry)) {
        writePrivateFile(directory, 'phobos.js', fs.readFileSync(SCRIPT_PATH), 0o700);
    }
    return directory;
}

function runCheck(id, executable, args, parse, options = {}) {
    const result = spawnSync(executable, args, {
        cwd: options.cwd || ROOT,
        encoding: 'utf8',
        env: {...process.env, ...options.env, PYTHONDONTWRITEBYTECODE: '1'},
        shell: false,
        timeout: 45000,
        maxBuffer: 1024 * 1024,
        windowsHide: true
    });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    const parsed = parse ? parse(output, result) : {};
    return {id, passed: !result.error && result.status === 0, ...parsed};
}

function parsePythonTests(output, result) {
    const ran = output.match(/Ran (\d+) tests?/);
    const failed = output.match(/FAILED \((?:failures=(\d+))?(?:, )?(?:errors=(\d+))?\)/);
    const tests = ran ? Number(ran[1]) : 0;
    const count = (failed ? Number(failed[1] || 0) + Number(failed[2] || 0) : 0);
    return {tests: Math.min(tests, 1000), failures: Math.min(count || (result.status === 0 ? 0 : 1), 1000)};
}

function runDiagnostics() {
    const runtime = prepareRuntime();
    let userscriptSyntaxPassed = true;
    try {
        new vm.Script(USERSCRIPT_SOURCE, {filename: 'io.user.js'});
        const registeredCommands = [];
        const launcherHosts = [];
        const marteRect = {left: 320, top: 500, width: 40, height: 40};
        const fakeMarte = {isConnected: true, getBoundingClientRect: () => marteRect};
        const fakeElement = (tag = 'div') => ({
            tagName: String(tag).toUpperCase(),
            style: {setProperty() {}}, attributes: {}, dataset: {}, children: [],
            classList: {toggle() {}, add() {}, remove() {}, contains: () => false},
            setAttribute(name, value) { this.attributes[name] = value; },
            removeAttribute(name) { delete this.attributes[name]; },
            getAttribute(name) { return this.attributes[name] ?? null; },
            hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); },
            toggleAttribute(name, force) {
                const enabled = force === undefined ? !this.hasAttribute(name) : Boolean(force);
                if (enabled) this.setAttribute(name, '');
                else this.removeAttribute(name);
                return enabled;
            },
            addEventListener() {},
            append(...children) { this.children.push(...children); },
            prepend(...children) { this.children.unshift(...children); },
            replaceChildren(...children) { this.children = children; },
            insertAdjacentElement() {},
            querySelector: () => null,
            querySelectorAll: () => [],
            closest: () => null,
            attachShadow() { return {append(...children) { this.children = children; }}; }
        });
        class FakeMutationObserver { observe() {} }
        class FakeIntersectionObserver { observe() {} }
        const launcher = new vm.Script(fs.readFileSync(SCRIPT_PATH, 'utf8'), {filename: 'phobos.js'});
        launcher.runInNewContext({
            process: undefined,
            location: {pathname: '/my-collections', href: 'https://itch.io/my-collections', origin: 'https://itch.io'},
            navigator: {userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0'},
            GM_registerMenuCommand: label => registeredCommands.push(label),
            document: {
                head: {append() {}},
                body: fakeElement('body'),
                createElement: fakeElement,
                createElementNS: (_ns, tag) => fakeElement(tag),
                querySelector: () => null,
                querySelectorAll: () => [],
                addEventListener() {},
                dispatchEvent() {},
                documentElement: {
                    style: {setProperty() {}},
                    dataset: {},
                    setAttribute() {},
                    append(...elements) { launcherHosts.push(...elements); }
                },
                getElementById: id => id === 'marte-heart' ? fakeMarte : null
            },
            window: {innerWidth: 1280, innerHeight: 800, addEventListener() {}, requestAnimationFrame: callback => callback(), setTimeout() {}, visualViewport: null},
            MutationObserver: FakeMutationObserver,
            IntersectionObserver: FakeIntersectionObserver,
            CustomEvent: class FakeCustomEvent {
                constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
            },
            console: {info() {}}
        }, {timeout: 1500});
        userscriptSyntaxPassed = [
            'Pair with Phobos bridge', 'Check Phobos bridge', '🌘 Phobos Settings & Diagnostics'
        ].every(label => registeredCommands.includes(label)) && launcherHosts.length === 1 &&
            launcherHosts[0].getAttribute('id') === 'phobos-launcher-host' &&
            Number.parseFloat(launcherHosts[0].style.left) < marteRect.left;
    } catch (_error) {
        userscriptSyntaxPassed = false;
    }
    const checks = [
        runCheck('io-js-syntax', process.execPath, ['--check', SCRIPT_PATH]),
        {id: 'userscript-syntax', passed: userscriptSyntaxPassed},
        runCheck('python-tests', PYTHON, ['-m', 'unittest', '-v'], parsePythonTests, {
            cwd: runtime,
            env: {IO_RUNTIME_DIR: runtime, IO_EXECUTABLE: SCRIPT_PATH}
        })
    ];
    return {apiVersion: 1, ok: checks.every(check => check.passed), checks};
}

function printDiagnostics(report, jsonOutput, verbose) {
    if (jsonOutput) {
        process.stdout.write(`${JSON.stringify(report)}\n`);
    } else {
        for (const check of report.checks) {
            const result = check.id === 'python-tests'
                ? `${check.tests || 0} tests, ${check.failures || 0} failures`
                : check.passed ? 'syntax valid' : 'syntax check failed';
            process.stdout.write(`${check.passed ? 'PASS' : 'FAIL'} ${check.id}: ${result}\n`);
        }
        if (verbose) process.stdout.write('Verbose test output is intentionally unavailable through the browser diagnostics endpoint.\n');
        process.stdout.write(report.ok ? 'Phobos diagnostics passed.\n' : 'Phobos diagnostics found issues.\n');
    }
    process.exitCode = report.ok ? 0 : 1;
}

function startBridge(args) {
    const runtime = prepareRuntime();
    const bridgeArgs = [];
    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (arg === '--port') {
            const value = args[++index];
            if (!value || !/^\d{1,5}$/.test(value) || Number(value) < 1024 || Number(value) > 65535) {
                throw new Error('--port must be an integer from 1024 to 65535');
            }
            bridgeArgs.push('--port', value);
        } else if (arg === '--butler') {
            const value = args[++index];
            if (!value || !path.isAbsolute(value)) throw new Error('--butler requires an absolute local path');
            bridgeArgs.push('--butler', value);
        } else if (arg === '--reset-pairing') {
            bridgeArgs.push(arg);
        } else {
            throw new Error(`unsupported start option: ${arg}`);
        }
    }
    const child = spawn(PYTHON, [path.join(runtime, 'phobos_bridge.py'), ...bridgeArgs], {
        cwd: ROOT,
        env: {...process.env, IO_EXECUTABLE: SCRIPT_PATH, IO_RUNTIME_DIR: runtime},
        shell: false,
        stdio: 'inherit',
        windowsHide: true
    });
    child.on('error', () => {
        process.stderr.write('Phobos could not start the local bridge runtime.\n');
        process.exitCode = 1;
    });
    child.on('exit', (code, signal) => {
        process.exitCode = code === null ? (signal ? 1 : 0) : code;
    });
}

function setupAndStart(args) {
    const runtime = prepareRuntime();
    process.stdout.write(`Import this userscript once in your browser manager: ${path.join(runtime, 'io.user.js')}\n`);
    const report = runDiagnostics();
    printDiagnostics(report, false, false);
    if (!report.ok) {
        process.stderr.write('Phobos setup stopped because a prerequisite check failed.\n');
        return;
    }
    startBridge(args);
}

function main(argv) {
    const [command = 'start', ...args] = argv;
    if (command === '--help' || command === 'help' ||
        (args.length === 1 && args[0] === '--help' && ['setup', 'start', 'diagnostics', 'userscript'].includes(command))) {
        process.stdout.write('Usage: node ./phobos.js [setup [--port PORT] [--butler ABSOLUTE_PATH]]\n');
        process.stdout.write('       node ./phobos.js start [--port PORT] [--butler ABSOLUTE_PATH] [--reset-pairing]\n');
        process.stdout.write('       node ./phobos.js diagnostics [--json]\n');
        process.stdout.write('       node ./phobos.js userscript [--stdout]\n');
        process.stdout.write('Setup exports the bundled browser script, runs diagnostics, then starts the bridge.\n');
        process.stdout.write('Import the exported .user.js once in Tampermonkey or Violentmonkey.\n');
        process.stdout.write('Requires Node.js 22.3+, Python 3, and Zenity for browser pairing.\n');
        return;
    }
    if (command === 'setup') {
        setupAndStart(args);
        return;
    }
    if (command === 'start') {
        startBridge(args);
        return;
    }
    if (command === 'diagnostics') {
        const jsonOutput = args.length === 1 && args[0] === '--json';
        if (args.length > 0 && !jsonOutput) throw new Error('diagnostics accepts only --json');
        printDiagnostics(runDiagnostics(), jsonOutput, false);
        return;
    }
    if (command === 'userscript') {
        const runtime = prepareRuntime();
        if (args.length === 1 && args[0] === '--stdout') {
            process.stdout.write(USERSCRIPT_SOURCE);
            return;
        }
        if (args.length > 0) throw new Error('userscript accepts only --stdout');
        process.stdout.write(`Import this userscript in Tampermonkey or Violentmonkey: ${path.join(runtime, 'io.user.js')}\n`);
        return;
    }
    throw new Error('unknown command');
}

try {
    main(process.argv.slice(2));
} catch (error) {
    process.stderr.write(`${error && error.message ? error.message : 'Phobos command failed.'}\n`);
    process.exitCode = 2;
}

}
