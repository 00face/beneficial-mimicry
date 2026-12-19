// marte.js — UI + Service + Data layers for itch.io curation, sequential collection hydration, hover previews, WCAG 2.2 accessibility, and live tag filtering
// ==UserScript==
// @name         Marte - itch.io Power Suite
// @namespace    http://tampermonkey.net/
// @version      4.18
// @description  Curate itch.io with live tag/game/creator filtering, silent infinite load, sequential collection hydration, hover GIF & info previews, WCAG 2.2 accessibility, and Markdown backup.
// @author       Armando Cornaglia
// @license      MIT
// @match        https://itch.io/*
// @match        https://*.itch.io/*
// @icon         https://itch.io/favicon.ico
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @connect      itch.io
// @connect      *.itch.io
// @run-at       document-end
// ==/UserScript==

(async function() {
    'use strict';

    console.log("Marte v4.18: Hardened Accessible Tag, Preview & Top-Down Hydration Engine Online.");

    const STORAGE_KEY = 'marte_data_v3';
    const LEGACY_MIGRATION_MARKER = 'marte_legacy_migrated_v3';
    const GAME_TAG_CACHE_KEY = 'marte_game_tags_v1';
    const GAME_TAG_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
    const MAX_TAG_CACHE_ENTRIES = 1000;
    const MAX_BLOCKED_TAG_LENGTH = 200;
    const LEGACY_STORAGE_KEYS = ['marte_data_v2', 'marte_data_v1'];
    const VALID_TAG_SIZES = new Set(['sm', 'md', 'lg', 'xl']);
    const VALID_TAG_FONTS = new Set(['system', 'mono', 'serif', 'dyslexic']);
    const defaultState = () => ({
        games: [],
        users: [],
        comments: [],
        tags: [],
        tagMatchMode: 'tags-and-text',
        showCardTags: true,
        highContrast: false,
        tagTextSize: 'sm',
        tagFont: 'system'
    });
    const unicodeSeparator = (() => {
        try { return new RegExp('[^\\p{L}\\p{N}]+', 'gu'); }
        catch (e) { return /[^\w\u0080-\uFFFF]+/g; }
    })();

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

    function normalizeTag(value) {
        let text = String(value || '');
        if (typeof text.normalize === 'function') text = text.normalize('NFKC');
        return text.toLowerCase().trim().replace(/^#+/, '').replace(unicodeSeparator, ' ').trim().replace(/\s+/g, ' ');
    }

    function normalizeTagList(values) {
        return values.reduce((result, value) => {
            if (value) String(value).split(/[\n,]+/).forEach(tag => {
                const normalized = normalizeTag(tag);
                if (normalized) result.push(normalized);
            });
            return result;
        }, []);
    }

    function validateState(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Marte settings');
        const data = defaultState();
        data.games = Array.isArray(value.games) ? value.games.filter(g => g && (typeof g.id === 'string' || typeof g.id === 'number'))
            .slice(0, 10000).map(g => ({id: String(g.id).slice(0, 200), title: String(g.title || 'Unknown Game').slice(0, 500), date: Number(g.date) || 0})) : [];
        data.users = Array.isArray(value.users) ? value.users.filter(u => u && typeof u.slug === 'string' && u.slug.length <= 200)
            .slice(0, 10000).map(u => ({slug: u.slug.toLowerCase(), date: Number(u.date) || 0})) : [];
        data.comments = Array.isArray(value.comments) ? value.comments.filter(c => typeof c === 'string' || typeof c === 'number')
            .slice(0, 10000).map(c => String(c).slice(0, 500)) : [];
        data.tags = Array.isArray(value.tags) ? [...new Set(normalizeTagList(value.tags.filter(t => typeof t === 'string' && t.length <= MAX_BLOCKED_TAG_LENGTH)))].slice(0, 2000) : [];
        if (value.tagMatchMode === 'tags-only' || value.tagMatchMode === 'tags-and-text') data.tagMatchMode = value.tagMatchMode;
        data.showCardTags = value.showCardTags !== false;
        data.highContrast = Boolean(value.highContrast);
        data.tagTextSize = VALID_TAG_SIZES.has(value.tagTextSize) ? value.tagTextSize : 'sm';
        data.tagFont = VALID_TAG_FONTS.has(value.tagFont) ? value.tagFont : 'system';
        return data;
    }

    function validateImport(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value) ||
            !Array.isArray(value.games) || !Array.isArray(value.users) || !Array.isArray(value.comments) ||
            (value.tags !== undefined && !Array.isArray(value.tags))) {
            throw new Error('Backup does not contain expected Marte lists');
        }
        return validateState(value);
    }

    function mergeState(primary, legacy) {
        const merged = defaultState();
        merged.games = [...new Map([...primary.games, ...legacy.games].map(game => [game.id, game])).values()];
        merged.users = [...new Map([...primary.users, ...legacy.users].map(user => [user.slug, user])).values()];
        merged.comments = [...new Set([...primary.comments, ...legacy.comments])];
        merged.tags = [...new Set([...primary.tags, ...legacy.tags])];
        merged.tagMatchMode = primary.tagMatchMode;
        merged.showCardTags = primary.showCardTags;
        merged.highContrast = primary.highContrast;
        merged.tagTextSize = primary.tagTextSize;
        merged.tagFont = primary.tagFont;
        return validateState(merged);
    }

    async function getSharedValue(key) {
        if (typeof GM_getValue === 'function') return GM_getValue(key, null);
        if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') return GM.getValue(key, null);
        return null;
    }

    async function setSharedValue(key, value) {
        if (typeof GM_setValue === 'function') return GM_setValue(key, value);
        if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') return GM.setValue(key, value);
        localStorage.setItem(key, JSON.stringify(value));
    }

    function supportsSharedStorage() {
        return typeof GM_getValue === 'function' && typeof GM_setValue === 'function' ||
            typeof GM !== 'undefined' && typeof GM.getValue === 'function' && typeof GM.setValue === 'function';
    }

    let storageMigrationFailed = false;
    async function loadState() {
        let loadedState = null;
        let sharedStateFound = false;
        let sharedWriteAttempted = false;
        try {
            const shared = await getSharedValue(STORAGE_KEY);
            if (shared) {
                loadedState = validateState(typeof shared === 'string' ? JSON.parse(shared) : shared);
                sharedStateFound = true;
            }
        } catch (error) {
            console.warn('Marte: shared settings unavailable; checking legacy site settings.');
        }
        if (!loadedState) {
            try {
                const local = localStorage.getItem(STORAGE_KEY);
                if (local) loadedState = validateState(JSON.parse(local));
            } catch (error) {
                console.warn('Marte: local settings could not be read.');
            }
        }
        if (!loadedState) loadedState = defaultState();

        let alreadyMigrated = false;
        try { alreadyMigrated = localStorage.getItem(LEGACY_MIGRATION_MARKER) === '1'; } catch (error) {}
        if (!alreadyMigrated) {
            let foundLegacy = false;
            for (const key of LEGACY_STORAGE_KEYS) {
                try {
                    const legacy = localStorage.getItem(key);
                    if (legacy) {
                        loadedState = mergeState(loadedState, validateState(JSON.parse(legacy)));
                        foundLegacy = true;
                    }
                } catch (error) {
                    console.warn('Marte: a legacy settings copy could not be read.');
                }
            }
            if (foundLegacy) {
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(loadedState)); } catch (error) {}
                if (supportsSharedStorage()) {
                    try { sharedWriteAttempted = true; await setSharedValue(STORAGE_KEY, loadedState); }
                    catch (error) {
                        storageMigrationFailed = true;
                        console.warn('Marte: shared settings unavailable; using this site storage.');
                    }
                }
            }
            try { localStorage.setItem(LEGACY_MIGRATION_MARKER, '1'); } catch (error) {}
        }
        if (loadedState && !sharedStateFound && !sharedWriteAttempted && supportsSharedStorage()) {
            try { await setSharedValue(STORAGE_KEY, loadedState); }
            catch (error) { storageMigrationFailed = true; }
        }
        return loadedState;
    }

    let state = await loadState();
    let blockedTagSet = new Set();
    let blockedTagRegex = null;
    function escapeRegex(value) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    function rebuildTagMatcher() {
        blockedTagSet = new Set(state.tags);
        if (!state.tags.length) {
            blockedTagRegex = null;
            return;
        }
        const sorted = [...state.tags].sort((a, b) => b.length - a.length).map(escapeRegex);
        blockedTagRegex = new RegExp(`(?:^| )(${sorted.join('|')})(?: |$)`);
    }
    function findBlockedTagMatch(values) {
        if (!blockedTagRegex) return undefined;
        for (const raw of values) {
            const normalized = normalizeTag(raw);
            if (!normalized) continue;
            if (blockedTagSet.has(normalized)) return normalized;
            const match = blockedTagRegex.exec(normalized);
            if (match) return match[1];
        }
        return undefined;
    }
    rebuildTagMatcher();

    async function loadGameTagCache() {
        try {
            let stored = await getSharedValue(GAME_TAG_CACHE_KEY);
            if (!stored) {
                const local = localStorage.getItem(GAME_TAG_CACHE_KEY);
                if (local) stored = JSON.parse(local);
            } else if (typeof stored === 'string') stored = JSON.parse(stored);
            if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return new Map();
            const now = Date.now();
            const entries = [];
            for (const [url, item] of Object.entries(stored)) {
                try {
                    const parsed = new URL(url);
                    if (parsed.hostname !== 'itch.io' && !parsed.hostname.endsWith('.itch.io')) continue;
                    const rawTags = Array.isArray(item) ? item[0] : item && item.tags;
                    const savedAt = Array.isArray(item) ? item[1] : item && item.savedAt;
                    if (!Array.isArray(rawTags) || !Number.isFinite(savedAt) || savedAt > now || now - savedAt >= GAME_TAG_CACHE_TTL) continue;
                    entries.push([url, {
                        tags: rawTags.slice(0, 80).map(normalizeTag).filter(Boolean),
                        status: 'checked',
                        expires: Infinity,
                        savedAt
                    }]);
                } catch (_error) {}
            }
            return new Map(entries.slice(-MAX_TAG_CACHE_ENTRIES));
        } catch (error) {
            console.warn('Marte: saved game tags could not be loaded.');
            return new Map();
        }
    }

    let gameTagResults = await loadGameTagCache();
    const gameMetaCache = new Map();
    let persistence = Promise.resolve();
    let gameTagCachePersistence = Promise.resolve();
    let tagCacheSaveTimer = null;
    let tagStatusUpdateTimer = null;
    let sharedStorageFailed = storageMigrationFailed;
    let lastBlockedTagUndo = null;
    let pageTagFilterQuery = '';

    let isLoading = false;
    let silentLoadPage = 2;
    let stopLoading = false;
    let isPanelOpen = false;

    const srAnnouncer = el('div', {
        id: 'marte-sr-announcer',
        className: 'marte-sr-only',
        role: 'status',
        'aria-live': 'polite',
        'aria-atomic': 'true'
    });
    document.body.appendChild(srAnnouncer);

    let announceTimer = null;
    function announce(message) {
        if (!message) return;
        if (announceTimer) clearTimeout(announceTimer);
        srAnnouncer.textContent = '';
        announceTimer = setTimeout(() => {
            srAnnouncer.textContent = String(message);
        }, 30);
    }

    function enhancePageLandmarks() {
        const sidebar = document.querySelector('.library_sidebar');
        if (sidebar && !sidebar.getAttribute('role')) {
            sidebar.setAttribute('role', 'navigation');
            sidebar.setAttribute('aria-label', 'Library navigation');
        }
        const primary = document.querySelector('.primary_column');
        if (primary && !primary.getAttribute('role') && !document.querySelector('main, [role="main"]')) {
            primary.setAttribute('role', 'main');
        }
        document.querySelectorAll('.game_collection').forEach((section, index) => {
            const heading = section.querySelector(':scope > .list_header h2');
            if (heading) {
                if (!heading.id) heading.id = `marte-collection-heading-${index + 1}`;
                section.setAttribute('aria-labelledby', heading.id);
            }
        });
    }

    function enhanceCardAccessibility(card, title) {
        const cleanTitle = (title || 'Untitled item').trim();
        card.querySelectorAll('.game_thumb img').forEach(img => {
            if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
        });
        const dlBtn = card.querySelector('.button_wrapper a.button, a.button[href*="/download/"]');
        if (dlBtn && dlBtn.textContent.trim().toLowerCase() === 'download' && !dlBtn.getAttribute('aria-label')) {
            dlBtn.setAttribute('aria-label', `Download ${cleanTitle}`);
        }
    }

    const isCollectionsPage = Boolean(document.querySelector('.my_collections_page, .game_collection'));
    const doneCardImages = new WeakSet();
    const sectionState = new WeakMap();
    const prioritySections = [];
    const MAX_COLLECTION_PAGES = 30;
    const IMAGE_LOAD_TIMEOUT_MS = 10000;
    const MAX_CONCURRENT_ROW_IMAGES = 4;
    let collectionRunnerActive = false;

    function ensureMartePageProgressBar() {
        let bar = document.getElementById('marte-page-progress');
        if (!bar) {
            bar = el('div', {
                id: 'marte-page-progress',
                role: 'progressbar',
                'aria-label': 'Page loading progress',
                'aria-valuemin': '0',
                'aria-valuemax': '100'
            }, el('i'));
            document.documentElement.appendChild(bar);
        }
        return bar;
    }

    function ensureMarteSectionProgressBar(section) {
        let bar = section.querySelector(':scope > .marte-section-progress');
        if (!bar) {
            bar = el('div', {
                className: 'marte-section-progress',
                role: 'progressbar',
                'aria-label': 'Section loading progress',
                'aria-valuemin': '0',
                'aria-valuemax': '100'
            }, el('i'));
            const header = section.querySelector(':scope > .list_header');
            if (header) header.insertAdjacentElement('afterend', bar);
            else section.prepend(bar);
        }
        return bar;
    }

    function getSectionTitle(section) {
        const heading = section.querySelector(':scope > .list_header h2 .collection_title_wrap, :scope > .list_header h2 a, :scope > .list_header h2');
        return heading ? heading.textContent.replace(/View all|Permalink/g, '').trim() : 'collection';
    }

    function ensureSectionForceButton(section) {
        let info = sectionState.get(section);
        if (!info) {
            info = {status: 'queued', button: null, promise: null};
            sectionState.set(section, info);
        }
        if (info.button && info.button.isConnected) return info;
        const header = section.querySelector(':scope > .list_header');
        if (!header) return info;
        const target = header.querySelector('.list_tools') || header;
        let btn = target.querySelector('.marte-force-load-btn');
        if (!btn) {
            const title = getSectionTitle(section);
            btn = el('button', {
                type: 'button',
                className: 'marte-force-load-btn',
                'aria-label': `Load ${title} now`,
                textContent: info.status === 'done' ? 'Loaded' : info.status === 'loading' ? 'Loading…' : 'Load now',
                disabled: info.status !== 'queued'
            });
            btn.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                forceLoadSection(section);
            });
            target.prepend(btn);
        }
        info.button = btn;
        return info;
    }

    function updateSectionButton(section, status) {
        const info = ensureSectionForceButton(section);
        info.status = status;
        if (!info.button) return;
        const title = getSectionTitle(section);
        info.button.textContent = status === 'done' ? 'Loaded' : status === 'loading' ? 'Loading…' : 'Load now';
        info.button.setAttribute('aria-label', status === 'done' ? `${title} loaded` : status === 'loading' ? `Loading ${title}` : `Load ${title} now`);
        info.button.disabled = status !== 'queued';
        info.button.classList.toggle('is-loading', status === 'loading');
        info.button.classList.toggle('is-done', status === 'done');
    }

    function updateMarteProgressBars() {
        const sections = [...document.querySelectorAll('.game_collection')];
        let totalUnits = 0;
        let doneUnits = 0;
        for (const section of sections) {
            ensureSectionForceButton(section);
            const imgs = [...section.querySelectorAll('.game_thumb img[data-lazy_src], .game_thumb img[src]')];
            const cards = [...section.querySelectorAll('.game_cell')];
            const urls = new Set(cards.map(getGamePageURL).filter(Boolean));
            const secTotal = imgs.length + urls.size;
            let secDone = 0;
            for (const img of imgs) {
                if (doneCardImages.has(img) || (img.getAttribute('src') && img.complete)) {
                    doneCardImages.add(img);
                    secDone++;
                }
            }
            for (const url of urls) {
                const res = gameTagResults.get(url);
                if (res && res.expires > Date.now() && (res.status === 'checked' || res.status === 'failed')) secDone++;
            }
            if (!secTotal) continue;
            totalUnits += secTotal;
            doneUnits += secDone;
            const ratio = Math.min(1, secDone / secTotal);
            const bar = ensureMarteSectionProgressBar(section);
            bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
            if (bar.firstElementChild) bar.firstElementChild.style.transform = `scaleX(${ratio.toFixed(4)})`;
            bar.classList.toggle('done', ratio >= 1 && sectionState.get(section)?.status === 'done');
        }
        if (totalUnits > 0) {
            const pageRatio = Math.min(1, doneUnits / totalUnits);
            const allDone = sections.length > 0 && sections.every(s => sectionState.get(s)?.status === 'done');
            const pageBar = ensureMartePageProgressBar();
            pageBar.setAttribute('aria-valuenow', String(Math.round(pageRatio * 100)));
            if (pageBar.firstElementChild) pageBar.firstElementChild.style.transform = `scaleX(${pageRatio.toFixed(4)})`;
            pageBar.classList.toggle('done', pageRatio >= 1 && allDone);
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
                updateMarteProgressBars();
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
        if (!listUrl || !listUrl.startsWith('/my-collections/more-games/')) return;
        const listEl = section.querySelector('.game_list');
        if (!listEl) return;
        const existingIds = new Set([...listEl.querySelectorAll('.game_cell')].map(c => c.getAttribute('data-game_id')).filter(Boolean));
        for (let page = 2; page <= MAX_COLLECTION_PAGES; page++) {
            try {
                const url = new URL(listUrl, location.origin);
                url.searchParams.set('page', String(page));
                const res = await fetch(url.toString(), {credentials: 'same-origin'});
                if (!res.ok) break;
                const contentType = (res.headers.get('content-type') || '').toLowerCase();
                let html = '';
                if (contentType.includes('application/json')) {
                    const data = await res.json();
                    html = typeof data.content === 'string' ? data.content : '';
                    if (data.num_items === 0 || !html.trim()) break;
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
                    else listEl.appendChild(imported);
                    added++;
                }
                if (!added) break;
                updateMarteProgressBars();
            } catch (_error) {
                break;
            }
        }
        const loadMoreCell = listEl.querySelector('.load_more_cell');
        if (loadMoreCell) loadMoreCell.remove();
        section.removeAttribute('data-list_url');
    }

    function waitForSectionTags(section) {
        const urls = [...new Set([...section.querySelectorAll('.game_cell')].map(getGamePageURL).filter(Boolean))];
        urls.forEach(url => scheduleGameTagLookup(url, true));
        return new Promise(resolve => {
            const deadline = Date.now() + Math.max(15000, urls.length * 1500);
            const check = () => {
                const allSettled = urls.every(url => {
                    const res = gameTagResults.get(url);
                    return res && res.expires > Date.now() && (res.status === 'checked' || res.status === 'failed');
                });
                if (allSettled || Date.now() >= deadline) {
                    resolve();
                    return;
                }
                setTimeout(check, 150);
            };
            check();
        });
    }

    async function loadCollectionSection(section, userForced = false) {
        const info = ensureSectionForceButton(section);
        if (info.status === 'done') return;
        if (info.promise) return info.promise;
        updateSectionButton(section, 'loading');
        if (userForced) announce(`Loading ${getSectionTitle(section)}`);
        info.promise = (async () => {
            await fetchCollectionMoreGames(section);
            section.querySelectorAll('.game_cell').forEach(processGame);
            updatePageTagUI();
            updateMarteProgressBars();
            await Promise.all([
                hydrateSectionImages(section),
                waitForSectionTags(section)
            ]);
            updateSectionButton(section, 'done');
            updatePageTagUI();
            updateMarteProgressBars();
            if (userForced) {
                const count = section.querySelectorAll('.game_cell').length;
                announce(`Loaded ${getSectionTitle(section)}, ${count} items`);
            }
        })();
        try {
            await info.promise;
        } finally {
            info.promise = null;
        }
    }

    function forceLoadSection(section) {
        const info = ensureSectionForceButton(section);
        if (info.status !== 'queued') return;
        if (!prioritySections.includes(section)) prioritySections.unshift(section);
        loadCollectionSection(section, true);
    }

    async function runCollectionsTopDown() {
        if (!isCollectionsPage || collectionRunnerActive) return;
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
                        section => ensureSectionForceButton(section).status === 'queued'
                    ) || null;
                }
                if (!next) break;
                await loadCollectionSection(next, false);
            }
        } finally {
            collectionRunnerActive = false;
            updateMarteProgressBars();
        }
    }

    function applyAccessibilityPrefs() {
        const root = document.documentElement;
        root.classList.toggle('marte-hide-card-tags', !state.showCardTags);
        root.classList.toggle('marte-high-contrast', Boolean(state.highContrast));
        const sizeMap = {sm: '11px', md: '13px', lg: '15px', xl: '17px'};
        const fontMap = {
            system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            serif: 'Georgia, "Times New Roman", serif',
            dyslexic: '"OpenDyslexic", "Atkinson Hyperlegible", "Lexend", Verdana, sans-serif'
        };
        root.style.setProperty('--marte-tag-size', sizeMap[state.tagTextSize] || '11px');
        root.style.setProperty('--marte-tag-font', fontMap[state.tagFont] || fontMap.system);
    }

    const style = document.createElement('style');
    style.textContent = `
        html.marte-modal-open { overflow: hidden !important; }
        html.marte-hide-card-tags .marte-result-tags { display: none !important; }
        .marte-hidden { display: none !important; }
        .marte-sr-only { position: absolute !important; width: 1px !important; height: 1px !important; padding: 0 !important; margin: -1px !important; overflow: hidden !important; clip: rect(0,0,0,0) !important; white-space: nowrap !important; border: 0 !important; }

        /* Minimal line-style progress bars (total page above header + per section) */
        #marte-page-progress { position: fixed; top: 0; left: 0; right: 0; height: 3px; z-index: 2147483647; background: rgba(255,255,255,0.08); pointer-events: none; opacity: 1; transition: opacity 0.25s ease; }
        #marte-page-progress.done { opacity: 0; }
        #marte-page-progress > i, .marte-section-progress > i { display: block; width: 100%; height: 100%; background: #fa5c5c; transform: scaleX(0); transform-origin: left center; transition: transform 0.14s ease; }
        .marte-section-progress { width: 100%; height: 2px; margin: 0 0 8px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden; pointer-events: none; opacity: 1; transition: opacity 0.25s ease; }
        .marte-section-progress.done { opacity: 0; }

        /* Force-load section button */
        .marte-force-load-btn { display: inline-flex; align-items: center; min-height: 24px; min-width: 24px; padding: 2px 9px; margin-right: 8px; border-radius: 999px; border: 1px solid #fa5c5c; background: rgba(250,92,92,0.14); color: #fff; cursor: pointer; font-family: var(--marte-tag-font, system-ui, sans-serif); font-size: var(--marte-tag-size, 11px); font-weight: 600; line-height: 1.25; -webkit-font-smoothing: auto; text-rendering: optimizeSpeed; }
        .marte-force-load-btn:hover:not(:disabled) { background: #fa5c5c; color: #fff; }
        .marte-force-load-btn:disabled { opacity: 0.65; cursor: default; border-color: #666; background: rgba(255,255,255,0.06); color: #ccc; }
        .marte-force-load-btn.is-done { border-color: #80c995; color: #80c995; }
        .marte-force-load-btn:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }

        /* Hardened carousel height repair: prevents vertical clipping without changing itch.io's native layout */
        .game_carousel_widget { height: auto !important; }
        .game_carousel_widget .scrolling_outer { height: auto !important; min-height: 0 !important; overflow-y: visible !important; padding-bottom: 16px; }
        .game_carousel_widget .paddle_next, .game_carousel_widget .paddle_prev { height: 100% !important; }
        .game_carousel_widget .game_cell { vertical-align: top; }

        /* Animated GIF thumbnail playback on /my-collections */
        .game_thumb .gif_overlay { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 0.12s ease; z-index: 2; }
        .game_thumb.marte-gif-active .gif_overlay { opacity: 1; }
        .game_thumb .gif_overlay img.marte-gif-preview { width: 100%; height: 100%; object-fit: cover; display: block; }
        .game_thumb.marte-gif-active .gif_label { opacity: 0; }

        /* Hover preview popover (matches itch.io browse/search preview) */
        #marte-hover-card {
            position: fixed; z-index: 2147483645; width: min(300px, calc(100vw - 24px));
            max-height: calc(100vh - 24px); overflow-y: auto;
            background: #16181d; color: #f2f3f7; border: 2px solid #8a8f9e; border-radius: 12px;
            padding: 12px; box-shadow: 0 12px 32px rgba(0,0,0,0.75);
            font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 13px; line-height: 1.4; box-sizing: border-box;
        }
        #marte-hover-card[hidden] { display: none !important; }
        #marte-hover-card h3 { margin: 0 0 6px; font-size: 15px; font-weight: 800; color: #fff; line-height: 1.25; }
        #marte-hover-card .marte-hover-desc { margin: 0 0 10px; color: #d0d4df; font-size: 12.5px; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
        #marte-hover-card .marte-hover-shots { display: grid; gap: 8px; margin-bottom: 10px; }
        #marte-hover-card .marte-hover-shots img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; background: #0e1014; display: block; }
        #marte-hover-card .marte-hover-more { display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: 100%; min-height: 32px; padding: 6px 10px; border-radius: 6px; border: 1px solid #8a8f9e; background: #222630; color: #fff; font-weight: 700; font-size: 12.5px; text-decoration: none; box-sizing: border-box; }
        #marte-hover-card .marte-hover-more:hover { background: #fa5c5c; border-color: #fa5c5c; color: #fff; }
        #marte-hover-card .marte-hover-more:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }

        #marte-heart {
            position: fixed; bottom: calc(max(20px, env(safe-area-inset-bottom)) + var(--phobos-feed-ticker-reserve, 0px)); right: max(20px, env(safe-area-inset-right));
            width: 40px; height: 40px;
            background: #fa5c5c; color: white;
            border-radius: 50%; text-align: center; line-height: 42px;
            font-size: 20px; cursor: pointer; z-index: 2147483647;
            box-shadow: 0 4px 10px rgba(0,0,0,0.4);
            transition: transform 0.2s, background 0.2s;
            user-select: none; font-family: sans-serif; border: 0; padding: 0;
        }
        #marte-heart:hover { transform: scale(1.1); background: #ff7070; }
        #marte-heart.active { transform: rotate(45deg); background: #333; }

        #marte-panel {
            position: fixed; bottom: calc(max(70px, env(safe-area-inset-bottom) + 58px) + var(--phobos-feed-ticker-reserve, 0px)); right: max(20px, env(safe-area-inset-right)); width: min(280px, calc(100vw - 24px));
            max-height: calc(100vh - 100px); max-height: max(0px, calc(100dvh - 100px));
            background: #1a1a1a; border: 1px solid #333; color: #ccc;
            border-radius: 8px; font-family: system-ui, sans-serif;
            font-size: 13px; z-index: 2147483646;
            box-shadow: 0 8px 20px rgba(0,0,0,0.6);
            display: none; flex-direction: column; overflow: hidden;
        }
        #marte-panel.open { display: flex; }

        .marte-header {
            background: #222; padding: 10px 15px; border-bottom: 1px solid #333;
            font-weight: 900; color: #fa5c5c; text-transform: uppercase; letter-spacing: 1px;
            display: flex; justify-content: space-between; align-items: center; margin: 0; font-size: 13px;
        }
        .marte-body { padding: 14px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
        .marte-row { display: flex; justify-content: space-between; margin-bottom: 6px; color: #aaa; font-size: 12px; }
        .marte-val { color: #fff; font-family: monospace; font-weight: bold; }

        .marte-fieldset { border: 1px solid #333; border-radius: 6px; padding: 8px 10px; margin: 10px 0; }
        .marte-fieldset legend { font-size: 11px; font-weight: 700; color: #ddd; padding: 0 4px; text-transform: uppercase; letter-spacing: 0.04em; }
        .marte-input-group { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px; margin-bottom: 8px; }
        #marte-tag-input, #marte-page-tag-filter {
            flex: 1; background: #333; border: 1px solid #555; color: #fff;
            padding: 5px 8px; border-radius: 4px; font-size: 12px; width: 100%; box-sizing: border-box;
        }
        #marte-add-tag-btn {
            background: #fa5c5c; color: white; border: none; padding: 6px 10px;
            border-radius: 4px; cursor: pointer; font-weight: bold;
        }
        .marte-control-label { display: block; font-weight: bold; color: #ddd; font-size: 12px; }
        .marte-input-group .marte-control-label, .marte-input-group #marte-tag-input-help, .marte-input-group #marte-tag-input-error { grid-column: 1 / -1; }
        #marte-tag-input-error:empty { display: none; }
        #marte-tag-input-error:not(:empty) { color: #ffb3b3; font-weight: 600; }
        .marte-mode-group { display: grid; gap: 6px; margin: 6px 0; }
        .marte-mode-group select { width: 100%; padding: 6px; color: #fff; background: #333; border: 1px solid #666; border-radius: 4px; font: inherit; }
        .marte-checkbox-row { display: flex; align-items: center; gap: 8px; margin: 6px 0; font-size: 12px; color: #eee; cursor: pointer; }
        #marte-tag-status, #marte-storage-status { margin: 6px 0; font-size: 11px; line-height: 1.4; color: #ddd; }
        #marte-storage-status { color: #aaa; }
        #marte-heart:focus-visible, #marte-panel button:focus-visible, #marte-panel select:focus-visible, #marte-panel input:focus-visible, #marte-modal-overlay button:focus-visible, #marte-modal-overlay input:focus-visible, .marte-inject-btn:focus-visible, .marte-comment-action:focus-visible, .marte-tag-toggle:focus-visible, .marte-card-tags-switch:focus-visible, .marte-undo-btn:focus-visible {
            outline: 3px solid #fff; outline-offset: 3px;
        }

        .marte-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
        .marte-btn {
            background: #333; color: #ddd; border: none; padding: 8px;
            border-radius: 4px; cursor: pointer; font-size: 11px; font-weight: bold;
            transition: background 0.2s; text-align: center;
        }
        .marte-btn:hover { background: #444; color: #fff; }
        .marte-btn.primary { background: #fa5c5c; color: white; grid-column: span 2; }
        .marte-btn.primary:hover { background: #ff7070; }
        .marte-btn.loading { animation: marte-pulse 1.5s infinite; }
        #marte-page-tags-btn { grid-column: 1 / -1; }

        .marte-result-tags, .marte-current-tags, .marte-active-tags, .marte-page-tags-list { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
        .marte-result-tags { margin-top: 6px; }
        .marte-current-tags { margin-top: 10px; padding-top: 8px; border-top: 1px solid #444; }
        .marte-active-tags { margin: 0 0 12px; padding: 8px 10px; background: #1a1a1a; color: #eee; border: 1px solid #444; border-radius: 8px; gap: 8px; }
        .marte-active-tags[hidden] { display: none; }

        /* Crisp font hinting + WCAG 2.2 24px target size + dynamic size & font family for tags */
        .marte-tag-toggle, .marte-tag-more, .marte-tag-retry, .marte-card-tags-switch, .marte-undo-btn, .marte-tags-status {
            font-family: var(--marte-tag-font, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
            -webkit-font-smoothing: auto;
            text-rendering: optimizeSpeed;
            font-synthesis: none;
            font-kerning: normal;
            letter-spacing: 0.01em;
        }
        .marte-card-tags-switch { display: inline-flex; align-items: center; gap: 6px; min-height: 24px; min-width: 24px; padding: 2px 10px; border-radius: 999px; border: 1px solid #666; background: #262626; color: #eee; cursor: pointer; font-size: max(12px, var(--marte-tag-size, 11px)); font-weight: 600; line-height: 1.25; transition: background 0.14s ease, border-color 0.14s ease; }
        .marte-card-tags-switch:hover { background: #333; border-color: #999; }
        .marte-card-tags-switch[aria-checked="true"] { border-color: #80c995; background: #1b3123; color: #e8fff0; }
        .marte-undo-btn { display: inline-flex; align-items: center; min-height: 24px; min-width: 24px; padding: 2px 10px; border-radius: 999px; border: 1px solid #f1c56c; background: rgba(241,197,108,0.16); color: #ffe7b3; cursor: pointer; font-size: max(11px, var(--marte-tag-size, 11px)); font-weight: 600; line-height: 1.25; }
        .marte-undo-btn:hover { background: #f1c56c; color: #111; }
        .marte-bar-divider { width: 1px; height: 18px; background: #444; flex: 0 0 auto; }
        .marte-tag-toggle { display: inline-flex; align-items: center; justify-content: center; min-height: 24px; min-width: 24px; padding: 2px 9px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.07); color: #e2e5ee; cursor: pointer; font-size: var(--marte-tag-size, 11px); font-weight: 500; line-height: 1.25; transition: background 0.14s ease, border-color 0.14s ease; }
        .marte-tag-toggle:hover { background: rgba(255,255,255,0.16); border-color: rgba(255,255,255,0.38); color: #fff; }
        .marte-tag-toggle[aria-pressed="true"] { border-color: #ff8a9b; background: #4d212b; color: #fff; }
        .marte-tag-more { display: inline-flex; align-items: center; justify-content: center; min-height: 24px; min-width: 24px; padding: 2px 8px; border-radius: 999px; border: 1px dashed rgba(255,255,255,0.3); background: transparent; color: #b8becd; cursor: pointer; font-size: var(--marte-tag-size, 11px); font-weight: 500; line-height: 1.25; }
        .marte-tag-more:hover { color: #fff; border-color: rgba(255,255,255,0.55); }
        .marte-tag-more:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
        .marte-tags-status { color: #a4aab8; font-size: var(--marte-tag-size, 11px); font-weight: 400; line-height: 1.25; }
        .marte-tag-retry { min-height: 24px; min-width: 24px; padding: 2px 9px; border: 1px solid #777; border-radius: 999px; background: #2b2b2b; color: #fff; cursor: pointer; font-size: var(--marte-tag-size, 11px); font-weight: 500; line-height: 1.25; }
        .marte-tag-retry:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
        .marte-page-tag-summary { margin: 10px 15px 6px; color: #ddd; font-size: 13px; line-height: 1.4; }
        .marte-page-tag-filter-wrap { padding: 0 15px 10px; display: grid; gap: 4px; }
        .marte-page-tag-filter-wrap[hidden] { display: none; }
        .marte-page-tag-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; width: 100%; }
        .marte-page-tag-row .marte-tag-toggle { flex: 0 0 auto; }

        /* High Contrast Theme (WCAG AAA) for Marte UI, Hover Preview & Tags */
        html.marte-high-contrast #marte-panel,
        html.marte-high-contrast #marte-modal,
        html.marte-high-contrast #marte-hover-card,
        html.marte-high-contrast .marte-active-tags { background: #000 !important; color: #fff !important; border: 2px solid #fff !important; }
        html.marte-high-contrast #marte-hover-card .marte-hover-desc { color: #fff !important; }
        html.marte-high-contrast #marte-hover-card .marte-hover-more { background: #000 !important; color: #ffea00 !important; border: 2px solid #ffea00 !important; }
        html.marte-high-contrast .marte-header,
        html.marte-high-contrast .marte-modal-header,
        html.marte-high-contrast .marte-modal-tabs { background: #000 !important; color: #ffea00 !important; border-color: #fff !important; }
        html.marte-high-contrast .marte-fieldset { border: 2px solid #fff !important; }
        html.marte-high-contrast .marte-fieldset legend,
        html.marte-high-contrast .marte-row,
        html.marte-high-contrast .marte-tags-status { color: #fff !important; }
        html.marte-high-contrast .marte-tag-toggle,
        html.marte-high-contrast .marte-tag-more,
        html.marte-high-contrast .marte-tag-retry,
        html.marte-high-contrast .marte-card-tags-switch,
        html.marte-high-contrast .marte-undo-btn,
        html.marte-high-contrast .marte-force-load-btn,
        html.marte-high-contrast .marte-btn,
        html.marte-high-contrast #marte-tag-input,
        html.marte-high-contrast #marte-page-tag-filter,
        html.marte-high-contrast .marte-mode-group select { background: #000 !important; color: #fff !important; border: 2px solid #fff !important; }
        html.marte-high-contrast .marte-tag-toggle[aria-pressed="true"],
        html.marte-high-contrast .marte-card-tags-switch[aria-checked="true"],
        html.marte-high-contrast .marte-tab.active,
        html.marte-high-contrast .marte-btn.primary { background: #ffea00 !important; color: #000 !important; border-color: #ffea00 !important; font-weight: 800 !important; }
        html.marte-high-contrast #marte-page-progress > i,
        html.marte-high-contrast .marte-section-progress > i { background: #ffea00 !important; }
        html.marte-high-contrast :focus-visible { outline: 3px solid #ffea00 !important; outline-offset: 3px !important; }

        #marte-modal-overlay {
            position: fixed; inset: 0; width: auto; height: auto;
            background: rgba(0,0,0,0.8); z-index: 2147483647;
            display: none; align-items: stretch; justify-content: flex-end;
            backdrop-filter: blur(2px); overflow: hidden; box-sizing: border-box;
            padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
        }
        #marte-modal {
            background: #1a1a1a; width: min(520px, 100%); max-width: 100%; height: 100%; max-height: 100%; min-height: 0; box-sizing: border-box; overflow: hidden;
            border-left: 1px solid #666; border-radius: 12px 0 0 12px;
            display: flex; flex-direction: column;
            box-shadow: 0 10px 30px rgba(0,0,0,0.8); color: #ccc; font-family: system-ui, sans-serif;
            transform: translateX(102%); transition: transform 180ms ease-out;
        }
        #marte-modal-overlay.open #marte-modal { transform: translateX(0); }
        .marte-modal-header {
            padding: 15px; border-bottom: 1px solid #333;
            font-weight: bold; font-size: 16px; color: #fa5c5c;
            display: flex; justify-content: space-between; align-items: center; flex: 0 0 auto;
        }
        .marte-modal-header h2 { margin: 0; font-size: inherit; }
        .marte-modal-header button, .marte-tab, .marte-unhide, .marte-inject-btn, .marte-comment-action { font-family: inherit; }
        .marte-close { cursor: pointer; font-size: 20px; line-height: 1; color: #fff; border: 0; background: transparent; padding: 6px; }
        .marte-modal-tabs { display: flex; flex-wrap: wrap; background: #222; flex: 0 0 auto; max-height: min(32vh, 220px); max-height: min(32dvh, 220px); overflow-y: auto; }
        .marte-tab {
            flex: 1; min-width: 0; padding: 10px; text-align: center; cursor: pointer;
            border: 0; border-bottom: 2px solid transparent; color: #bbb; background: transparent; font-weight: bold;
            overflow-wrap: anywhere;
        }
        .marte-tab.active { border-bottom-color: #fa5c5c; color: #fff; background: #2a2a2a; }
        .marte-page-tag-summary { flex: 0 1 auto; max-height: 18vh; max-height: 18dvh; overflow-y: auto; overscroll-behavior: contain; }
        .marte-list { padding: 0; margin: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; list-style: none; flex: 1 1 auto; }
        .marte-item {
            padding: 10px 15px; border-bottom: 1px solid #333; display: flex;
            justify-content: space-between; align-items: center; font-size: 13px;
        }
        .marte-item:hover { background: #222; }
        .marte-item-name { color: #ddd; font-weight: bold; }
        .marte-item-meta { color: #aaa; font-size: 11px; margin-left: 10px; }
        .marte-unhide { color: #fa5c5c; cursor: pointer; font-weight: bold; font-size: 18px; background: transparent; border: 0; padding: 4px 8px; }
        .marte-unhide:hover { color: #fff; }

        .marte-tools { display: flex; gap: 4px; margin-bottom: 4px; }
        .marte-inject-btn {
            display: inline-block; font-size: 10px; font-weight: bold; border-radius: 3px;
            cursor: pointer; padding: 2px 5px; text-transform: uppercase;
            pointer-events: auto; border: 1px solid; background: rgba(0,0,0,0.8);
        }
        .marte-hide-game { background: rgba(0,0,0,0.8); color: #ff9999; border-color: #ff9999; }
        .marte-hide-game:hover { background: #ff4d4d; color: white; }
        .marte-block-user { background: rgba(0,0,0,0.8); color: #ffcc00; border-color: #ffcc00; }
        .marte-block-user:hover { background: #e6b800; color: black; }

        .marte-comment-action { cursor: pointer; margin-left: 12px; font-size: 12px; font-weight: bold; border: 0; background: transparent; padding: 4px; }
        .marte-text-red { color: #ff9999 !important; }
        .marte-text-yellow { color: #ffcc00 !important; }

        @keyframes marte-pulse { 0% { opacity: 1; } 50% { opacity: 0.7; } 100% { opacity: 1; } }
        @media (max-width: 480px) {
            #marte-panel { left: max(12px, env(safe-area-inset-left)); right: max(12px, env(safe-area-inset-right)); width: auto; max-width: 340px; bottom: max(64px, calc(env(safe-area-inset-bottom) + 52px)); max-height: calc(100vh - 88px); max-height: max(0px, calc(100dvh - 88px)); }
            #marte-modal { width: 100%; border-radius: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
            #marte-heart, .marte-btn, #marte-modal, .marte-tag-toggle, .marte-card-tags-switch, #marte-page-progress > i, .marte-section-progress > i, .game_thumb .gif_overlay { transition: none; }
            .marte-btn.loading { animation: none; }
        }
        @media (forced-colors: active) {
            #marte-heart, .marte-btn, .marte-inject-btn, .marte-unhide, .marte-close, .marte-tab, .marte-tag-toggle, .marte-tag-more, .marte-card-tags-switch, .marte-undo-btn, .marte-force-load-btn, #marte-hover-card { border: 1px solid ButtonText; }
            #marte-heart:focus, #marte-panel button:focus, #marte-modal-overlay button:focus, .marte-inject-btn:focus, .marte-comment-action:focus { outline: 2px solid Highlight; }
        }
    `;
    document.head.appendChild(style);
    applyAccessibilityPrefs();

    function saveState() {
        rebuildTagMatcher();
        applyAccessibilityPrefs();
        const snapshot = JSON.parse(JSON.stringify(state));
        persistence = persistence.then(() => setSharedValue(STORAGE_KEY, snapshot)).catch(() => {
            sharedStorageFailed = true;
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)); }
            catch (error) { console.warn('Marte: settings could not be saved.'); }
            updateStorageStatus();
        });
        updateStats();
        scanPage();
        updateTagStatus();
    }

    function updateStorageStatus() {
        const status = document.getElementById('marte-storage-status');
        if (status) status.textContent = sharedStorageFailed
            ? 'Settings are saved only on this itch.io address; userscript storage failed.'
            : supportsSharedStorage()
                ? 'Settings sync across itch.io pages through userscript storage.'
                : 'Settings are stored separately on each itch.io address in this browser.';
    }

    function updateStats() {
        const elGames = document.getElementById('marte-stat-games');
        if(elGames) elGames.textContent = String(state.games.length);

        const elUsers = document.getElementById('marte-stat-users');
        if(elUsers) elUsers.textContent = String(state.users.length);

        const elComments = document.getElementById('marte-stat-comments');
        if(elComments) elComments.textContent = String(state.comments.length);

        const elTags = document.getElementById('marte-stat-tags');
        if(elTags) elTags.textContent = String(state.tags.length);
    }

    let activeManagerTab = 'games';
    const refreshManagerList = (tab) => {
        const listEl = document.getElementById('marte-manager-list');
        if (!listEl) return;
        activeManagerTab = tab;
        const filterWrap = document.getElementById('marte-page-tag-filter-wrap');
        if (filterWrap) filterWrap.hidden = tab !== 'page-tags';

        if (tab === 'page-tags') {
            renderPageTagSummary();
            const q = normalizeTag(pageTagFilterQuery);
            const allPageTags = [...collectKnownPageTags()].sort(([a], [b]) => a.localeCompare(b));
            const pageTags = q ? allPageTags.filter(([tag]) => tag.includes(q)) : allPageTags;
            const signature = JSON.stringify([pageTags, state.tags, q]);
            if (listEl.dataset.pageTagsSignature === signature) return;
            listEl.dataset.pageTagsSignature = signature;
            listEl.replaceChildren();
            if (!pageTags.length) {
                listEl.append(el('li', {
                    className: 'marte-item',
                    textContent: q
                        ? `No page tags match "${pageTagFilterQuery.trim()}".`
                        : extractGamePageTags(document) !== null
                            ? 'No project tags found on this page.'
                            : 'No tags found yet. Results will appear as Marte checks them.'
                }));
                return;
            }
            pageTags.forEach(([tag, details]) => {
                const description = el('span', {
                    className: 'marte-item-name',
                    textContent: details.source === 'project'
                        ? tag
                        : `${tag} · ${details.count} ${details.count === 1 ? 'result' : 'results'}`
                });
                const row = el('div', {className: 'marte-page-tag-row'}, description, createTagToggle(tag, 'page-tags', 0));
                listEl.append(el('li', {className: 'marte-item'}, row));
            });
            return;
        }
        delete listEl.dataset.pageTagsSignature;
        listEl.replaceChildren();
        let data = [];

        if (tab === 'games') data = state.games;
        else if (tab === 'users') data = state.users;
        else if (tab === 'comments') data = state.comments;
        else if (tab === 'tags') data = state.tags;
        else if (tab === 'filtered') data = [...document.querySelectorAll('.game_cell.marte-hidden[data-marte-hidden-by^="tag|"]:not([data-marte-hidden-by="tag|checking|"])')].map(card => {
            const parts = card.getAttribute('data-marte-hidden-by').split('|');
            const title = card.querySelector('.title');
            return {title: title ? title.textContent.trim() : 'Unknown Game', rule: parts.slice(2).join('|'), source: parts[1]};
        });

        if (data.length === 0) {
            listEl.append(el('li', {className: 'marte-item', style: {justifyContent: 'center'}, textContent: 'List is empty'}));
            return;
        }

        data.forEach(item => {
            let label = '';
            let meta = '';
            let idToRemove = '';

            if (tab === 'games') {
                label = item.title || 'Unknown Game';
                meta = `ID: ${item.id}`;
                idToRemove = item.id;
            } else if (tab === 'users') {
                label = item.slug;
                idToRemove = item.slug;
            } else if (tab === 'tags') {
                label = item;
                meta = 'Filtered Tag';
                idToRemove = item;
            } else if (tab === 'filtered') {
                label = item.title;
                meta = `Matched "${item.rule}" in ${item.source}`;
                idToRemove = item.rule;
            } else {
                label = `Comment #${item}`;
                idToRemove = item;
            }

            const content = el('div', null,
                el('span', {className: 'marte-item-name', textContent: label}),
                document.createTextNode(' '),
                el('span', {className: 'marte-item-meta', textContent: meta})
            );
            const remove = el('button', {
                className: 'marte-unhide',
                type: 'button',
                title: tab === 'filtered' ? 'Remove this blocked tag rule' : 'Unblock or unhide',
                'aria-label': tab === 'filtered' ? `Remove tag rule ${idToRemove}` : `Remove ${label}`,
                textContent: '✕'
            });
            remove.addEventListener('click', () => {
                if (tab === 'games') unhideGame(idToRemove);
                else if (tab === 'users') unblockUser(idToRemove);
                else if (tab === 'tags') unblockTag(idToRemove);
                else if (tab === 'filtered') {
                    if (confirm(`Unblock the tag "${idToRemove}" for all games?`)) unblockTag(idToRemove);
                }
                else unhideComment(idToRemove);
            });
            listEl.append(el('li', {className: 'marte-item'}, content, remove));
        });
    };

    function hideGame(id, title) {
        if (!state.games.some(g => g.id === id)) {
            state.games.push({ id, title: title || 'Unknown Game', date: Date.now() });
            saveState();
            announce(`Hid game ${title || id}`);
        }
    }
    function unhideGame(id) {
        state.games = state.games.filter(g => g.id !== id);
        saveState();
        refreshManagerList('games');
        announce('Unhid game');
    }

    function blockUser(slug) {
        if (!state.users.some(u => u.slug === slug)) {
            state.users.push({ slug, date: Date.now() });
            saveState();
            announce(`Blocked creator ${slug}`);
        }
    }
    function unblockUser(slug) {
        state.users = state.users.filter(u => u.slug !== slug);
        saveState();
        refreshManagerList('users');
        announce(`Unblocked creator ${slug}`);
    }

    function hideComment(id) {
        if (!state.comments.includes(id)) {
            state.comments.push(id);
            saveState();
            announce('Hid comment');
        }
    }
    function unhideComment(id) {
        state.comments = state.comments.filter(c => c !== id);
        saveState();
        refreshManagerList('comments');
        announce('Unhid comment');
    }

    function blockTag(tag, recordUndo = false) {
        const entries = String(tag || '').split(/[\n,]+/).map(normalizeTag).filter(Boolean);
        const inputEl = document.getElementById('marte-tag-input');
        const error = document.getElementById('marte-tag-input-error');
        if (entries.some(entry => entry.length > MAX_BLOCKED_TAG_LENGTH)) {
            if (error) error.textContent = `Each blocked tag must be ${MAX_BLOCKED_TAG_LENGTH} characters or fewer.`;
            if (inputEl) inputEl.setAttribute('aria-invalid', 'true');
            return false;
        }
        const tags = entries.slice(0, 2000);
        if (error) error.textContent = '';
        if (inputEl) inputEl.removeAttribute('aria-invalid');
        let changed = false;
        for (const t of tags) {
            if (!state.tags.includes(t)) { state.tags.push(t); changed = true; }
        }
        if (changed) {
            if (recordUndo && tags.length === 1) lastBlockedTagUndo = tags[0];
            saveState();
            announce(`Blocked tag ${tags.join(', ')}. Undo available in the top filter bar.`);
        }
        return true;
    }
    function unblockTag(tag) {
        if (lastBlockedTagUndo === tag) lastBlockedTagUndo = null;
        state.tags = state.tags.filter(t => t !== tag);
        saveState();
        if (activeManagerTab === 'tags') refreshManagerList('tags');
        announce(`Unblocked tag ${tag}`);
    }

    function toggleTagRule(tag, context) {
        const shouldBlock = !state.tags.includes(tag);
        if (shouldBlock) blockTag(tag, context === 'result');
        else unblockTag(tag);
        setTimeout(() => {
            const candidates = context === 'page-tags'
                ? [...document.querySelectorAll('#marte-manager-list [data-marte-tag]')]
                : context === 'project'
                    ? [...document.querySelectorAll('.marte-current-tags [data-marte-tag]')]
                    : shouldBlock
                    ? [...document.querySelectorAll('#marte-active-tag-filters [data-marte-tag]')]
                    : [...document.querySelectorAll('.marte-result-tags [data-marte-tag], .marte-current-tags [data-marte-tag]')]
                        .filter(button => !button.closest('.game_cell')?.classList.contains('marte-hidden'));
            const replacement = candidates.find(button => button.dataset.marteTag === tag);
            if (replacement) replacement.focus();
            else (context === 'page-tags' ? document.getElementById('marte-modal-close') : document.getElementById('marte-heart'))?.focus();
        }, 0);
    }

    function exportSettings() {
        const dateStr = new Date().toISOString().split('T')[0];
        const header = `# Marte Blocklist Export (${dateStr})\n\n`;
        const humanReadable =
            `### Users Blocked (${state.users.length})\n` + state.users.map(u => `- ${u.slug}`).join('\n') +
            `\n\n### Tags Blocked (${state.tags.length})\n` + state.tags.map(t => `- ${t}`).join('\n') +
            `\n\n### Games Hidden (${state.games.length})\n` + state.games.map(g => `- ${g.title} (ID: ${g.id})`).join('\n');

        const rawData = `\n\n---\n\n${JSON.stringify(state)}\n`;

        const blob = new Blob([header + humanReadable + rawData], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = el('a', {href: url, download: `marte_backup_${dateStr}.md`});
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        announce('Exported Marte settings backup');
    }

    function importSettings(file) {
        if (!file || file.size > 2 * 1024 * 1024) {
            alert('Marte: Choose a backup smaller than 2 MB.');
            return;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const text = String(e.target.result || '');
                const marker = text.indexOf('\n---\n');
                if (marker < 0) throw new Error('Missing Marte backup data');
                const imported = validateImport(JSON.parse(text.slice(marker + 5).trim()));
                state.games = [...new Map([...state.games, ...imported.games].map(game => [game.id, game])).values()];
                state.users = [...new Map([...state.users, ...imported.users].map(user => [user.slug, user])).values()];
                state.comments = [...new Set([...state.comments, ...imported.comments])];
                state.tags = [...new Set([...state.tags, ...imported.tags])];
                state.tagMatchMode = imported.tagMatchMode;
                state.showCardTags = imported.showCardTags;
                state.highContrast = imported.highContrast;
                state.tagTextSize = imported.tagTextSize;
                state.tagFont = imported.tagFont;
                syncDisplayControls();
                saveState();
                const activeTab = document.querySelector('.marte-tab.active');
                refreshManagerList(activeTab ? activeTab.getAttribute('data-tab') : 'games');
                alert('Marte: Import Successful!');
            } catch (err) {
                alert('Marte: Invalid or unsupported backup file.');
            }
        };
        reader.onerror = () => alert('Marte: Could not read the backup file.');
        reader.readAsText(file);
    }

    function getAuthor(node, type) {
        if (type === 'game') {
            const link = node.querySelector('.user_link') || node.querySelector('a.game_thumb') || node.querySelector('.game_author a');
            if (link) {
                try {
                    const url = new URL(link.href);
                    if (url.hostname.endsWith('.itch.io')) {
                        const parts = url.hostname.split('.');
                        if (parts.length >= 3) return parts[0];
                    }
                } catch(e) {}
            }
        } else if (type === 'comment') {
            const link = node.querySelector('.avatar_container');
            if(link && link.href.includes('/profile/')) return link.href.split('/profile/')[1].split('/')[0];
        }
        return null;
    }

    function getGameTags(node) {
        const values = [];
        node.querySelectorAll('.cell_tags a, .game_tags a, [data-tags], [data-tag]').forEach(elNode => {
            values.push(elNode.getAttribute('data-tags'), elNode.getAttribute('data-tag'), elNode.textContent);
        });
        return normalizeTagList(values);
    }

    function getGameKeywords(node) {
        return [...node.querySelectorAll('.game_text, .game_title, .game_genre')].map(elNode => normalizeTag(elNode.textContent)).filter(Boolean);
    }

    const gameTagQueue = [];
    const queuedGameTags = new Set();
    const prioritizedGameTagURLs = new Set();
    const activeGameTagURLs = new Set();
    let activeGameTagRequests = 0;
    let lastGameTagRequestAt = 0;
    const MAX_GAME_TAG_REQUESTS = 3;
    const MAX_QUEUED_GAME_TAGS = 500;
    const GAME_TAG_REQUEST_GAP_MS = 180;
    let warnedGameTagRequestError = false;

    function enqueueGameTagURL(queue, prioritizedURLs, url, prioritize) {
        if (!prioritize) {
            queue.push(url);
            return;
        }
        let index = 0;
        while (index < queue.length && prioritizedURLs.has(queue[index])) index++;
        queue.splice(index, 0, url);
        prioritizedURLs.add(url);
    }

    function persistGameTagCache() {
        if (tagCacheSaveTimer) clearTimeout(tagCacheSaveTimer);
        tagCacheSaveTimer = setTimeout(() => {
            const stored = {};
            [...gameTagResults.entries()].filter(([, item]) => item.status === 'checked')
                .slice(-MAX_TAG_CACHE_ENTRIES)
                .forEach(([url, item]) => { stored[url] = [item.tags.slice(0, 80), item.savedAt || Date.now()]; });
            gameTagCachePersistence = gameTagCachePersistence.then(() => setSharedValue(GAME_TAG_CACHE_KEY, stored)).catch(() => {
                try { localStorage.setItem(GAME_TAG_CACHE_KEY, JSON.stringify(stored)); }
                catch (error) { console.warn('Marte: game-tag cache could not be saved.'); }
            });
        }, 500);
    }
    let tagVisibilityObserver = null;
    if (!isCollectionsPage && typeof IntersectionObserver === 'function') {
        tagVisibilityObserver = new IntersectionObserver(entries => {
            entries.filter(entry => entry.isIntersecting).sort((a, b) => {
                const position = a.target.compareDocumentPosition(b.target);
                if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
                if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
                return 0;
            }).forEach(entry => {
                tagVisibilityObserver.unobserve(entry.target);
                scheduleGameTagLookup(getGamePageURL(entry.target), true);
            });
        }, {rootMargin: '500px'});
    }

    function getGamePageURL(node) {
        const link = node.querySelector('.game_title a.title, a.title.game_link, a.thumb_link.game_link, a.game_link');
        if (!link) return null;
        try {
            const url = new URL(link.href, location.href);
            url.protocol = 'https:';
            url.search = '';
            url.hash = '';
            if (!isAllowedGamePageURL(url.href)) return null;
            return url.href;
        } catch (e) {
            return null;
        }
    }

    function isAllowedGamePageURL(value) {
        try {
            const url = new URL(value, location.href);
            return url.protocol === 'https:' && (url.hostname === 'itch.io' || url.hostname.endsWith('.itch.io')) &&
                !url.username && !url.password && !url.port;
        } catch (error) { return false; }
    }

    function isHtmlMimeType(headersOrType) {
        if (!headersOrType) return true;
        const text = String(headersOrType);
        const match = /^content-type\s*:\s*([^\r\n;]+)/im.exec(text);
        const mime = (match ? match[1] : text.split(';')[0]).trim().toLowerCase();
        return !mime || mime === 'text/html' || mime === 'application/xhtml+xml';
    }

    function extractGamePageTags(page) {
        const rows = page.querySelectorAll('.game_info_panel_table tr, .game_info_panel_widget tr');
        for (const row of rows) {
            const label = row.querySelector('.game_info_panel_label, th, td:first-child');
            if (normalizeTag(label ? label.textContent : '') !== 'tags') continue;
            const value = row.querySelector('.game_info_panel_value, td:last-child') || row;
            return [...new Set([...value.querySelectorAll('a')].map(a => normalizeTag(a.textContent)).filter(Boolean))];
        }
        const panel = page.querySelector('.game_info_panel_widget, .game_info_panel_table');
        if (!panel) return null;
        const fallbackTags = [...new Set([...panel.querySelectorAll('a[href*="/games/tag-"]')]
            .map(a => normalizeTag(a.textContent)).filter(Boolean))];
        return fallbackTags;
    }

    function extractGamePageMeta(page) {
        const descEl = page.querySelector('meta[property="og:description"], meta[name="description"]');
        const description = descEl ? String(descEl.getAttribute('content') || '').trim().slice(0, 260) : '';
        const shots = [];
        const seen = new Set();
        page.querySelectorAll('.screenshot_list a[href], .screenshot_list img').forEach(node => {
            const raw = node.getAttribute('data-lazy_src') || node.getAttribute('src') || node.getAttribute('href') || '';
            if (/^https:\/\/img\.itch\.zone\//.test(raw) && !seen.has(raw) && shots.length < 2) {
                seen.add(raw);
                shots.push(raw);
            }
        });
        return {description, screenshots: shots};
    }

    function scrapeGamePageTags(html, url) {
        const page = new DOMParser().parseFromString(html, 'text/html');
        if (url) {
            gameMetaCache.set(url, extractGamePageMeta(page));
            while (gameMetaCache.size > MAX_TAG_CACHE_ENTRIES) gameMetaCache.delete(gameMetaCache.keys().next().value);
        }
        return extractGamePageTags(page);
    }

    function requestGamePage(url) {
        return new Promise((resolve, reject) => {
            if (!isAllowedGamePageURL(url)) {
                reject(new Error('Game page URL is outside the allowed itch.io HTTPS hosts'));
                return;
            }
            const target = new URL(url);
            const makeHttpError = status => {
                const err = new Error(`Game page request returned ${status}`);
                err.status = status;
                return err;
            };
            const onLoad = response => {
                const finalURL = response && (response.finalUrl || response.responseURL);
                if (finalURL) {
                    try {
                        if (!isAllowedGamePageURL(finalURL)) {
                            reject(new Error('Game page request redirected outside itch.io'));
                            return;
                        }
                    } catch (error) {
                        reject(new Error('Game page request returned an invalid final URL'));
                        return;
                    }
                }
                if (response && response.responseHeaders && !isHtmlMimeType(response.responseHeaders)) {
                    reject(new Error('Game page response was not HTML'));
                    return;
                }
                const body = response && (typeof response.responseText === 'string' ? response.responseText : response.text);
                if (typeof body === 'string' && body.length <= 5 * 1024 * 1024) resolve(body);
                else if (typeof body === 'string') reject(new Error('Game page response exceeded the size limit'));
                else reject(new Error('Game page response did not contain HTML'));
            };
            const options = {
                method: 'GET', url, anonymous: true, timeout: 15000,
                onload: response => response.status >= 200 && response.status < 300
                    ? onLoad(response)
                    : reject(makeHttpError(response.status)),
                onerror: () => reject(new Error('Game page request failed')),
                ontimeout: () => reject(new Error('Game page request timed out'))
            };
            try {
                if (typeof GM_xmlhttpRequest === 'function') GM_xmlhttpRequest(options);
                else if (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function') GM.xmlHttpRequest(options).then(onLoad, reject);
                else if (target.origin === location.origin) fetch(target.href, { credentials: 'omit', redirect: 'error' }).then(response => {
                    if (!response.ok) throw makeHttpError(response.status);
                    if (!isHtmlMimeType(response.headers.get('content-type'))) throw new Error('Game page response was not HTML');
                    return response.text();
                }).then(body => body.length <= 5 * 1024 * 1024 ? resolve(body) : reject(new Error('Game page response exceeded the size limit')), reject);
                else reject(new Error('Userscript cross-origin request permission unavailable'));
            } catch (error) {
                reject(error);
            }
        });
    }

    function pumpGameTagQueue() {
        while (activeGameTagRequests < MAX_GAME_TAG_REQUESTS && gameTagQueue.length) {
            const wait = Math.max(0, GAME_TAG_REQUEST_GAP_MS - (Date.now() - lastGameTagRequestAt));
            if (wait) {
                setTimeout(pumpGameTagQueue, wait);
                return;
            }
            const url = gameTagQueue.shift();
            queuedGameTags.delete(url);
            prioritizedGameTagURLs.delete(url);
            activeGameTagURLs.add(url);
            activeGameTagRequests++;
            lastGameTagRequestAt = Date.now();
            gameTagResults.set(url, {tags: [], status: 'checking', expires: Infinity});
            updatePageTagUI();
            updateTagStatus();
            const finishRequest = () => {
                activeGameTagRequests--;
                activeGameTagURLs.delete(url);
                document.querySelectorAll('.game_cell').forEach(card => {
                    if (getGamePageURL(card) === url) processGame(card);
                });
                updatePageTagUI();
                if (activeManagerTab === 'filtered') refreshManagerList('filtered');
                pumpGameTagQueue();
                updateTagStatus();
            };
            requestGamePage(url).then(html => {
                const tags = scrapeGamePageTags(html, url);
                if (!tags) throw new Error('Game page tag row was not found');
                gameTagResults.delete(url);
                gameTagResults.set(url, {tags, status: 'checked', expires: Infinity, savedAt: Date.now()});
                while (gameTagResults.size > MAX_TAG_CACHE_ENTRIES) gameTagResults.delete(gameTagResults.keys().next().value);
                persistGameTagCache();
            }).catch(error => {
                if (error && error.status !== 404 && error.status !== 410 && !warnedGameTagRequestError) {
                    warnedGameTagRequestError = true;
                    console.warn('Marte: Could not read public game tags. Check userscript cross-site permissions.', error.message);
                }
                gameTagResults.set(url, {tags: [], status: 'failed', expires: Date.now() + 60000});
            }).then(finishRequest, finishRequest);
        }
    }

    function scheduleGameTagLookup(url, prioritize = false) {
        if (!url) return;
        const cached = gameTagResults.get(url);
        if ((cached && cached.expires > Date.now()) || queuedGameTags.has(url) || activeGameTagURLs.has(url)) return;
        if (gameTagQueue.length >= MAX_QUEUED_GAME_TAGS) {
            const overflow = gameTagQueue.pop();
            if (overflow) {
                queuedGameTags.delete(overflow);
                prioritizedGameTagURLs.delete(overflow);
            }
        }
        queuedGameTags.add(url);
        enqueueGameTagURL(gameTagQueue, prioritizedGameTagURLs, url, prioritize);
        pumpGameTagQueue();
        updateTagStatus();
    }

    function gameTagURLTags(url) {
        if (!url) return [];
        const result = gameTagResults.get(url);
        return result && result.expires > Date.now() ? result.tags : [];
    }

    function collectKnownPageTags() {
        const projectTags = extractGamePageTags(document);
        if (projectTags !== null) return new Map([...new Set(projectTags)].map(tag => [tag, {count: 1, source: 'project'}]));

        const counts = new Map();
        document.querySelectorAll('.game_cell').forEach(card => {
            const tags = new Set([...getGameTags(card), ...gameTagURLTags(getGamePageURL(card))]);
            tags.forEach(tag => {
                const existing = counts.get(tag) || {count: 0, source: 'results'};
                existing.count++;
                counts.set(tag, existing);
            });
        });
        return counts;
    }

    function createTagToggle(tag, context, tabIndex = 0) {
        const blocked = blockedTagSet.has(tag);
        return el('button', {
            type: 'button',
            className: 'marte-tag-toggle',
            tabindex: String(tabIndex),
            dataset: {marteTag: tag, marteContext: context},
            'aria-pressed': blocked ? 'true' : 'false',
            'aria-label': `${blocked ? 'Unblock' : 'Block'} tag ${tag}`,
            title: `${blocked ? 'Unblock' : 'Block'} ${tag}`,
            textContent: tag
        });
    }

    function renderResultTagControls(card, tags, status) {
        const host = card.querySelector('.game_cell_data') || card;
        let row = card.querySelector('.marte-result-tags');
        if (!row) {
            const title = card.querySelector('.title');
            row = el('div', {
                className: 'marte-result-tags',
                role: 'group',
                'aria-label': `Tags for ${title ? title.textContent.trim() : 'this result'}`
            });
            host.appendChild(row);
        }
        const uniqueTags = [...new Set(tags)];
        const expanded = row.dataset.expanded === '1';
        const signature = JSON.stringify([uniqueTags, state.tags, status, expanded]);
        if (row.dataset.signature === signature) return;
        row.dataset.signature = signature;
        row.replaceChildren();

        const MAX_VISIBLE_TAGS = 4;
        const visibleTags = expanded ? uniqueTags : uniqueTags.slice(0, MAX_VISIBLE_TAGS);
        visibleTags.forEach((tag, idx) => row.appendChild(createTagToggle(tag, 'result', idx === 0 ? 0 : -1)));

        if (uniqueTags.length > MAX_VISIBLE_TAGS) {
            row.appendChild(el('button', {
                type: 'button',
                className: 'marte-tag-more',
                tabindex: visibleTags.length === 0 ? '0' : '-1',
                'aria-expanded': expanded ? 'true' : 'false',
                'aria-label': expanded ? 'Show fewer tags' : `Show ${uniqueTags.length - MAX_VISIBLE_TAGS} more tags`,
                textContent: expanded ? 'Less' : `+${uniqueTags.length - MAX_VISIBLE_TAGS}`
            }));
        }

        if (!uniqueTags.length || status === 'checking' || status === 'queued' || status === 'waiting' || status === 'failed') {
            row.appendChild(el('span', {
                className: 'marte-tags-status',
                textContent: status === 'checking'
                    ? 'Loading tags…'
                    : status === 'queued'
                        ? 'Queued…'
                        : status === 'waiting'
                            ? (isCollectionsPage ? 'Queued in row…' : 'Tags load near view')
                    : status === 'failed'
                        ? (uniqueTags.length ? 'More tags unavailable' : 'Tags unavailable')
                        : 'No tags'
            }));
            if (status === 'failed') {
                row.appendChild(el('button', {
                    type: 'button',
                    className: 'marte-tag-retry',
                    tabindex: visibleTags.length === 0 ? '0' : '-1',
                    'aria-label': `Retry loading tags for ${card.querySelector('.title')?.textContent.trim() || 'this result'}`,
                    textContent: 'Retry'
                }));
            }
        }
    }

    function renderCurrentProjectTagControls() {
        const tags = extractGamePageTags(document);
        let row = document.querySelector('.marte-current-tags');
        if (tags === null) {
            if (row) row.remove();
            return;
        }
        const panelNode = document.querySelector('.game_info_panel_widget, .game_info_panel_table');
        if (!panelNode) return;
        if (!row) {
            row = el('div', {className: 'marte-current-tags', role: 'group', 'aria-label': 'Tags on this project'});
            panelNode.insertAdjacentElement('afterend', row);
        }
        const uniqueTags = [...new Set(tags)];
        const signature = JSON.stringify([uniqueTags, state.tags]);
        if (row.dataset.signature === signature) return;
        row.dataset.signature = signature;
        row.replaceChildren(el('strong', {textContent: 'Project tags:'}));
        if (uniqueTags.length) uniqueTags.forEach(tag => row.appendChild(createTagToggle(tag, 'project', 0)));
        else row.appendChild(el('span', {className: 'marte-tags-status', textContent: 'No tags found'}));
    }

    function renderActiveTagBar() {
        const header = document.querySelector('.browse_header, .library_header');
        const grid = header ? null : findMainGrid();
        const hasCards = Boolean(document.querySelector('.game_cell'));
        if (!header && !grid) return;

        let bar = document.getElementById('marte-active-tag-filters');
        if (!bar) {
            bar = el('div', {
                id: 'marte-active-tag-filters',
                className: 'marte-active-tags',
                role: 'region',
                'aria-label': 'Tag display and active tag filters'
            });
            if (header) {
                header.insertAdjacentElement('afterend', bar);
            } else {
                const carousel = grid.closest('.game_carousel_widget');
                const anchor = carousel ? (carousel.closest('.game_collection') || carousel) : grid;
                if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(bar, anchor);
            }
        }
        const known = collectKnownPageTags();
        const active = state.tags.filter(tag => known.has(tag));
        const undoTag = lastBlockedTagUndo && blockedTagSet.has(lastBlockedTagUndo) ? lastBlockedTagUndo : null;
        const signature = JSON.stringify([state.showCardTags, active, undoTag]);
        if (bar.dataset.signature !== signature) {
            bar.dataset.signature = signature;
            bar.replaceChildren();

            const toggleSwitch = el('button', {
                type: 'button',
                id: 'marte-toggle-card-tags',
                className: 'marte-card-tags-switch',
                role: 'switch',
                'aria-checked': state.showCardTags ? 'true' : 'false',
                textContent: state.showCardTags ? 'Card tags: On' : 'Card tags: Off'
            });
            toggleSwitch.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                state.showCardTags = !state.showCardTags;
                saveState();
                announce(state.showCardTags ? 'Card tags shown' : 'Card tags hidden');
                document.getElementById('marte-toggle-card-tags')?.focus();
            });
            bar.appendChild(toggleSwitch);

            if (undoTag) {
                const undoBtn = el('button', {
                    type: 'button',
                    id: 'marte-undo-btn',
                    className: 'marte-undo-btn',
                    textContent: `Undo block "${undoTag}"`
                });
                undoBtn.addEventListener('click', event => {
                    event.preventDefault();
                    event.stopPropagation();
                    unblockTag(undoTag);
                    document.getElementById('marte-toggle-card-tags')?.focus();
                });
                bar.appendChild(undoBtn);
            }

            if (active.length) {
                bar.append(
                    el('span', {className: 'marte-bar-divider', 'aria-hidden': 'true'}),
                    el('strong', {textContent: 'Blocked tags on this page:'})
                );
                active.forEach(tag => bar.appendChild(createTagToggle(tag, 'active-filter', 0)));
            }
        }
        bar.hidden = !hasCards && active.length === 0;
    }

    function renderPageTagSummary() {
        const summary = document.getElementById('marte-page-tag-summary');
        if (!summary) return;
        const setSummary = text => { if (summary.textContent !== text) summary.textContent = text; };
        const tags = collectKnownPageTags();
        const projectTags = extractGamePageTags(document);
        if (projectTags !== null) {
            setSummary(`${tags.size} tags found on this project.`);
            return;
        }
        const urls = new Set([...document.querySelectorAll('.game_cell')].map(getGamePageURL).filter(Boolean));
        let checked = 0;
        let failed = 0;
        for (const url of urls) {
            const result = gameTagResults.get(url);
            if (result && result.status === 'checked' && result.expires > Date.now()) checked++;
            else if (result && result.status === 'failed' && result.expires > Date.now()) failed++;
        }
        const pending = [...urls].filter(url => queuedGameTags.has(url) || activeGameTagURLs.has(url)).length;
        const waiting = Math.max(0, urls.size - checked - failed - pending);
        setSummary(`${tags.size} unique tags found across loaded results. ${checked} checked; ${pending} checking; ${waiting} waiting${failed ? `; ${failed} unavailable` : ''}.`);
    }

    function updatePageTagUI() {
        renderCurrentProjectTagControls();
        document.querySelectorAll('.game_cell').forEach(card => {
            const url = getGamePageURL(card);
            const result = gameTagResults.get(url);
            const status = !url ? 'failed' : result && result.expires > Date.now() ? result.status :
                activeGameTagURLs.has(url) ? 'checking' : queuedGameTags.has(url) ? 'queued' : 'waiting';
            renderResultTagControls(card, [...getGameTags(card), ...gameTagURLTags(url)], status);
        });
        renderActiveTagBar();
        renderPageTagSummary();
        if (activeManagerTab === 'page-tags') refreshManagerList('page-tags');
    }

    function updateTagStatus() {
        if (tagStatusUpdateTimer) return;
        tagStatusUpdateTimer = setTimeout(() => {
            tagStatusUpdateTimer = null;
            renderTagStatus();
            updateMarteProgressBars();
        }, 150);
    }

    function renderTagStatus() {
        const status = document.getElementById('marte-tag-status');
        if (!status) return;
        const urls = new Set([...document.querySelectorAll('.game_cell')].map(getGamePageURL).filter(Boolean));
        let checked = 0;
        let failed = 0;
        for (const url of urls) {
            const result = gameTagResults.get(url);
            if (result && result.expires > Date.now() && result.status === 'failed') failed++;
            else if (result && result.expires > Date.now() && result.status === 'checked') checked++;
        }
        const pending = queuedGameTags.size + activeGameTagURLs.size;
        const waiting = Math.max(0, urls.size - checked - failed - pending);
        status.textContent = `Game tags: ${checked} checked, ${pending} checking, ${waiting} waiting${failed ? `, ${failed} unavailable` : ''}.`;
    }

    function processGame(node) {
        const id = node.getAttribute('data-game_id');
        const author = getAuthor(node, 'game');
        const titleEl = node.querySelector('.title');
        const title = titleEl ? titleEl.textContent : 'Unknown';
        enhanceCardAccessibility(node, title);

        const gameURL = getGamePageURL(node);
        const cachedTags = gameTagURLTags(gameURL);
        const gameTags = [...getGameTags(node), ...cachedTags];
        const tagCache = gameTagResults.get(gameURL);
        if (!isCollectionsPage && gameURL && (!tagCache || tagCache.expires <= Date.now())) {
            if (state.tags.length > 0 || !tagVisibilityObserver) scheduleGameTagLookup(gameURL, state.tags.length > 0);
            else tagVisibilityObserver.observe(node);
        }

        const isGameBlocked = state.games.some(g => g.id === id);
        const isUserBlocked = author && state.users.some(u => u.slug === author);
        const matchedGameTag = findBlockedTagMatch(gameTags);
        const matchedKeyword = state.tagMatchMode === 'tags-and-text'
            ? findBlockedTagMatch(getGameKeywords(node)) : undefined;
        const isTagBlocked = Boolean(matchedGameTag || matchedKeyword);
        const tagCheckStatus = !gameURL ? 'unavailable' : tagCache && tagCache.expires > Date.now()
            ? tagCache.status
            : activeGameTagURLs.has(gameURL) ? 'checking' : 'waiting';
        node.setAttribute('data-marte-tag-check', tagCheckStatus);

        const hasPendingPageTags = state.tags.length > 0 && gameURL && tagCheckStatus !== 'checked' && tagCheckStatus !== 'failed';
        node.classList.toggle('marte-tag-pending', Boolean(hasPendingPageTags));

        if (isGameBlocked || isUserBlocked || isTagBlocked || hasPendingPageTags) node.classList.add('marte-hidden');
        else node.classList.remove('marte-hidden');

        if (isGameBlocked) node.setAttribute('data-marte-hidden-by', 'game');
        else if (isUserBlocked) node.setAttribute('data-marte-hidden-by', 'creator');
        else if (matchedGameTag) node.setAttribute('data-marte-hidden-by', `tag|game tag|${matchedGameTag}`);
        else if (matchedKeyword) node.setAttribute('data-marte-hidden-by', `tag|card text|${matchedKeyword}`);
        else if (hasPendingPageTags) node.setAttribute('data-marte-hidden-by', 'tag|checking|');
        else node.removeAttribute('data-marte-hidden-by');

        const tools = node.querySelector('.cell_tools, .game_cell_tools');
        if (tools && !node.querySelector('.marte-tools')) {
            const div = el('div', {className: 'marte-tools'});
            if (id) {
                const btn = el('button', {
                    type: 'button',
                    className: 'marte-inject-btn marte-hide-game',
                    'aria-label': `Hide ${title}`,
                    textContent: 'Hide game'
                });
                btn.addEventListener('click', e => {
                    e.preventDefault(); e.stopPropagation();
                    if (confirm('Hide this game?')) hideGame(id, title);
                });
                div.appendChild(btn);
            }
            if (author) {
                const btn = el('button', {
                    type: 'button',
                    className: 'marte-inject-btn marte-block-user',
                    'aria-label': `Block creator ${author}`,
                    textContent: 'Block creator'
                });
                btn.addEventListener('click', e => {
                    e.preventDefault(); e.stopPropagation();
                    if (confirm(`Block user ${author}?`)) blockUser(author);
                });
                div.appendChild(btn);
            }
            tools.insertBefore(div, tools.firstChild);
        }
    }

    function processComment(node) {
        const fullId = node.id;
        if (!fullId || !fullId.startsWith('post-')) return;
        const id = fullId.replace('post-', '');
        const author = getAuthor(node, 'comment');
        const isHidden = state.comments.includes(id) || (author && state.users.some(u => u.slug === author));

        const elementsToToggle = [node];
        if (node.nextElementSibling && node.nextElementSibling.classList.contains('community_post_replies')) {
            elementsToToggle.push(node.nextElementSibling);
        }
        elementsToToggle.forEach(item => item.classList.toggle('marte-hidden', Boolean(isHidden)));

        const footer = node.querySelector('.post_footer');
        if (footer && !node.querySelector('.marte-hide-comment')) {
            const btnHide = el('button', {
                type: 'button',
                className: 'marte-comment-action marte-text-red marte-hide-comment',
                textContent: 'Hide comment'
            });
            btnHide.addEventListener('click', () => { if (confirm('Hide this comment?')) hideComment(id); });
            footer.appendChild(btnHide);

            if (author) {
                const btnBlock = el('button', {
                    type: 'button',
                    className: 'marte-comment-action marte-text-yellow',
                    textContent: 'Block creator'
                });
                btnBlock.addEventListener('click', () => { if (confirm(`Block ${author}?`)) blockUser(author); });
                footer.appendChild(btnBlock);
            }
        }
    }

    function scanPage() {
        enhancePageLandmarks();
        document.querySelectorAll('.game_cell').forEach(processGame);
        document.querySelectorAll('.community_post').forEach(processComment);
        if (activeManagerTab === 'filtered') refreshManagerList('filtered');
        updatePageTagUI();
        updateMarteProgressBars();
        if (isCollectionsPage) runCollectionsTopDown();
    }

    function findMainGrid() {
        const allCells = document.querySelectorAll('.game_cell');
        if (allCells.length === 0) return null;
        const parentCounts = new Map();
        allCells.forEach(cell => {
            const p = cell.parentElement;
            parentCounts.set(p, (parentCounts.get(p) || 0) + 1);
        });
        let best = null; let max = 0;
        for (let [p, c] of parentCounts.entries()) { if (c > max) { max = c; best = p; } }
        return best;
    }

    async function fetchNext() {
        if (stopLoading) return;
        const btn = document.getElementById('marte-load-btn');
        btn.textContent = `Fetching Page ${silentLoadPage}...`;

        try {
            const url = new URL(window.location.href);
            url.searchParams.set('page', silentLoadPage);
            const res = await fetch(url.toString());
            const text = await res.text();
            const doc = new DOMParser().parseFromString(text, 'text/html');
            const newGames = doc.querySelectorAll('.game_cell');

            if (newGames.length === 0) {
                stopLoading = true;
                isLoading = false;
                btn.textContent = 'End of Results';
                btn.classList.remove('loading');
                announce('Reached end of results');
                return;
            }

            const grid = findMainGrid();
            if (grid) {
                newGames.forEach(g => {
                    const nid = g.getAttribute('data-game_id');
                    if (nid && document.querySelector(`.game_cell[data-game_id="${nid}"]`)) return;
                    g.querySelectorAll('img[data-lazy_src]').forEach(img => {
                        img.referrerPolicy = 'no-referrer';
                        img.decoding = 'async';
                        img.loading = 'eager';
                        img.src = img.getAttribute('data-lazy_src');
                        img.classList.add('lazy_loaded');
                    });
                    grid.appendChild(document.importNode(g, true));
                });
                scanPage();
                announce(`Loaded page ${silentLoadPage}`);
                silentLoadPage++;
                setTimeout(fetchNext, 1000);
            }
        } catch (e) {
            stopLoading = true;
            btn.textContent = 'Error (Retry)';
            isLoading = false;
            btn.classList.remove('loading');
            announce('Error loading next page');
        }
    }

    function toggleLoader() {
        const btn = document.getElementById('marte-load-btn');
        if (isLoading) {
            stopLoading = true; isLoading = false;
            btn.textContent = 'Start Silent Load';
            btn.classList.remove('loading');
            announce('Stopped silent loading');
        } else {
            stopLoading = false; isLoading = true;
            btn.textContent = 'Stop Loading';
            btn.classList.add('loading');
            announce('Started silent loading');
            fetchNext();
        }
    }

    // Build Marte UI with zero innerHTML (Trusted Types CSP safe)
    const heart = el('button', {
        id: 'marte-heart',
        type: 'button',
        'aria-label': 'Open Marte controls',
        'aria-expanded': 'false',
        'aria-controls': 'marte-panel',
        title: 'Marte Controls',
        textContent: '❤'
    });
    document.body.appendChild(heart);

    const makeStatRow = (label, id) => el('div', {className: 'marte-row'},
        el('span', {textContent: label}),
        el('span', {id, className: 'marte-val', textContent: '0'})
    );

    const makeSelect = (id, options, describedBy) => el('select', {id, 'aria-describedby': describedBy},
        ...options.map(([value, text]) => el('option', {value, textContent: text}))
    );

    const tagInput = el('input', {
        type: 'text',
        id: 'marte-tag-input',
        maxlength: '4096',
        placeholder: 'horror, creepy, dark',
        'aria-describedby': 'marte-tag-input-help',
        'aria-errormessage': 'marte-tag-input-error'
    });
    const tagBtn = el('button', {id: 'marte-add-tag-btn', type: 'button', textContent: 'Add'});
    const tagMatchMode = makeSelect('marte-tag-match-mode', [
        ['tags-and-text', 'Game tags and card text'],
        ['tags-only', 'Game tags only']
    ], 'marte-tag-mode-help');
    const highContrastToggle = el('input', {type: 'checkbox', id: 'marte-high-contrast-toggle'});
    const tagSizeSelect = makeSelect('marte-tag-size', [
        ['sm', 'Small (11px)'],
        ['md', 'Medium (13px)'],
        ['lg', 'Large (15px)'],
        ['xl', 'Extra Large (17px)']
    ]);
    const tagFontSelect = makeSelect('marte-tag-font', [
        ['system', 'System UI (crisp)'],
        ['mono', 'Monospace'],
        ['serif', 'Serif'],
        ['dyslexic', 'Dyslexia-friendly']
    ]);
    const fileInput = el('input', {type: 'file', id: 'marte-file-input', hidden: true, accept: '.md,.txt'});

    const panel = el('div', {
        id: 'marte-panel',
        role: 'region',
        'aria-labelledby': 'marte-panel-heading',
        'aria-hidden': 'true'
    },
        el('h2', {id: 'marte-panel-heading', className: 'marte-header'},
            document.createTextNode('Marte '),
            el('span', {style: {fontSize: '10px', color: '#888'}, textContent: 'v4.18'})
        ),
        el('div', {className: 'marte-body'},
            makeStatRow('Hidden Games', 'marte-stat-games'),
            makeStatRow('Blocked Users', 'marte-stat-users'),
            makeStatRow('Hidden Comments', 'marte-stat-comments'),
            makeStatRow('Filtered Tags', 'marte-stat-tags'),
            el('p', {id: 'marte-tag-status', role: 'status', 'aria-live': 'polite', textContent: 'Game tags: waiting.'}),
            el('p', {id: 'marte-storage-status'}),
            el('fieldset', {className: 'marte-fieldset'},
                el('legend', {textContent: 'Tag Filtering'}),
                el('div', {className: 'marte-input-group'},
                    el('label', {className: 'marte-control-label', for: 'marte-tag-input', textContent: 'Block tags'}),
                    tagInput,
                    tagBtn,
                    el('small', {id: 'marte-tag-input-help', textContent: 'Separate tags with commas (max 200 chars each).'}),
                    el('small', {id: 'marte-tag-input-error', role: 'alert'})
                ),
                el('div', {className: 'marte-mode-group'},
                    el('label', {className: 'marte-control-label', for: 'marte-tag-match-mode', textContent: 'Match tags against'}),
                    tagMatchMode,
                    el('small', {id: 'marte-tag-mode-help', textContent: 'Tag-only avoids hiding games based on descriptions.'})
                )
            ),
            el('fieldset', {className: 'marte-fieldset'},
                el('legend', {textContent: 'Accessibility & Display'}),
                el('label', {className: 'marte-checkbox-row', for: 'marte-high-contrast-toggle'},
                    highContrastToggle,
                    el('span', {textContent: 'High contrast theme (Marte & tags)'})
                ),
                el('div', {className: 'marte-mode-group'},
                    el('label', {className: 'marte-control-label', for: 'marte-tag-size', textContent: 'Tag text size'}),
                    tagSizeSelect
                ),
                el('div', {className: 'marte-mode-group'},
                    el('label', {className: 'marte-control-label', for: 'marte-tag-font', textContent: 'Tag font'}),
                    tagFontSelect
                )
            ),
            el('div', {className: 'marte-actions'},
                el('button', {id: 'marte-page-tags-btn', className: 'marte-btn', type: 'button', textContent: 'Tags found on this page'}),
                el('button', {id: 'marte-load-btn', className: 'marte-btn primary', type: 'button', textContent: 'Start Silent Load'}),
                el('button', {id: 'marte-manage-btn', className: 'marte-btn', type: 'button', textContent: 'Manage Hidden'}),
                el('button', {id: 'marte-export-btn', className: 'marte-btn', type: 'button', textContent: 'Export .md'}),
                el('button', {id: 'marte-import-btn', className: 'marte-btn', type: 'button', textContent: 'Import .md'})
            ),
            fileInput
        )
    );
    document.body.appendChild(panel);

    const tabSpecs = [
        ['games', 'Games'],
        ['users', 'Creators'],
        ['tags', 'Tags'],
        ['page-tags', 'Page tags'],
        ['filtered', 'Tag-filtered games'],
        ['comments', 'Comments']
    ];
    const pageTagFilterInput = el('input', {
        type: 'search',
        id: 'marte-page-tag-filter',
        placeholder: 'Filter page tags…'
    });
    const modalOverlay = el('div', {id: 'marte-modal-overlay', 'aria-hidden': 'true'},
        el('section', {id: 'marte-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'marte-modal-title', tabindex: '-1'},
            el('div', {className: 'marte-modal-header'},
                el('h2', {id: 'marte-modal-title', textContent: 'Manage Hidden Content'}),
                el('button', {className: 'marte-close', id: 'marte-modal-close', type: 'button', 'aria-label': 'Close manager', textContent: '✕'})
            ),
            el('div', {className: 'marte-modal-tabs', role: 'tablist', 'aria-label': 'Blocked content types'},
                ...tabSpecs.map(([id, label], idx) => el('button', {
                    className: idx === 0 ? 'marte-tab active' : 'marte-tab',
                    id: `marte-tab-${id}`,
                    role: 'tab',
                    'aria-selected': idx === 0 ? 'true' : 'false',
                    'aria-controls': 'marte-manager-list',
                    tabindex: idx === 0 ? '0' : '-1',
                    dataset: {tab: id},
                    type: 'button',
                    textContent: label
                }))
            ),
            el('p', {id: 'marte-page-tag-summary', className: 'marte-page-tag-summary', role: 'status', 'aria-live': 'polite'}),
            el('div', {id: 'marte-page-tag-filter-wrap', className: 'marte-page-tag-filter-wrap', hidden: true},
                el('label', {className: 'marte-control-label', for: 'marte-page-tag-filter', textContent: 'Filter page tags'}),
                pageTagFilterInput
            ),
            el('ul', {className: 'marte-list', id: 'marte-manager-list', role: 'tabpanel', 'aria-labelledby': 'marte-tab-games', tabindex: '0'})
        )
    );
    document.body.appendChild(modalOverlay);

    pageTagFilterInput.addEventListener('input', () => {
        pageTagFilterQuery = pageTagFilterInput.value;
        if (activeManagerTab === 'page-tags') refreshManagerList('page-tags');
    });

    // Delegated click handler for all tag chips, +N expanders, and Retry buttons
    document.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        const tagBtnEl = target.closest('.marte-tag-toggle');
        if (tagBtnEl && tagBtnEl.dataset.marteTag) {
            event.preventDefault();
            event.stopPropagation();
            toggleTagRule(tagBtnEl.dataset.marteTag, tagBtnEl.dataset.marteContext || 'result');
            return;
        }
        const moreBtn = target.closest('.marte-tag-more');
        if (moreBtn) {
            event.preventDefault();
            event.stopPropagation();
            const row = moreBtn.closest('.marte-result-tags');
            const card = moreBtn.closest('.game_cell');
            if (row && card) {
                row.dataset.expanded = row.dataset.expanded === '1' ? '0' : '1';
                const url = getGamePageURL(card);
                const result = gameTagResults.get(url);
                const status = !url ? 'failed' : result && result.expires > Date.now() ? result.status :
                    activeGameTagURLs.has(url) ? 'checking' : queuedGameTags.has(url) ? 'queued' : 'waiting';
                renderResultTagControls(card, [...getGameTags(card), ...gameTagURLTags(url)], status);
            }
            return;
        }
        const retryBtn = target.closest('.marte-tag-retry');
        if (retryBtn) {
            event.preventDefault();
            event.stopPropagation();
            const card = retryBtn.closest('.game_cell');
            const url = card ? getGamePageURL(card) : null;
            if (!url) return;
            gameTagResults.delete(url);
            scheduleGameTagLookup(url, true);
            processGame(card);
            updatePageTagUI();
        }
    });

    heart.addEventListener('click', () => {
        isPanelOpen = !isPanelOpen;
        if (isPanelOpen) {
            panel.classList.add('open');
            panel.setAttribute('aria-hidden', 'false');
            heart.classList.add('active');
            heart.setAttribute('aria-label', 'Close Marte controls');
            heart.setAttribute('aria-expanded', 'true');
            heart.textContent = '✕';
            tagInput.focus();
        } else {
            panel.classList.remove('open');
            panel.setAttribute('aria-hidden', 'true');
            heart.classList.remove('active');
            heart.setAttribute('aria-label', 'Open Marte controls');
            heart.setAttribute('aria-expanded', 'false');
            heart.textContent = '❤';
        }
    });
    document.addEventListener('marte:suite-open-settings', () => {
        if (!isPanelOpen) heart.click();
    });

    function dispatchSuiteEvent(name) {
        document.dispatchEvent(new CustomEvent(name, {detail: {interfaceVersion: 1}}));
    }

    function installSuiteMenu() {
        if (document.getElementById('marte-suite-menu')) return true;
        const accountMenu = document.querySelector('.header_dropdown');
        if (!accountMenu) return false;
        const menu = el('section', {
            id: 'marte-suite-menu',
            'aria-label': 'Marte suite quick settings',
            style: {margin: '8px', padding: '8px', border: '1px solid #777', borderRadius: '4px', background: '#20232b', color: '#f5f5f5', font: '13px/1.4 system-ui,sans-serif', boxShadow: 'inset 0 1px #ffffff22, 0 3px 10px #0008'}
        });
        const status = el('p', {role: 'status', 'aria-live': 'polite', style: {margin: '4px 0', minHeight: '1.4em'}});
        const action = (label, id, eventName, installed, labelKey) => {
            const button = el('button', {type: 'button', 'data-deimos-label': labelKey, textContent: label, style: {display: 'block', width: '100%', textAlign: 'left', minHeight: '32px', margin: '3px 0', padding: '5px 8px', border: '1px solid #626775', borderRadius: '3px', color: '#f5f5f5', background: '#303541', cursor: 'pointer'}});
            button.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                if (!installed()) {
                    status.textContent = id === 'Deimos'
                        ? 'Deimos translation settings are unavailable because Deimos is not installed on this page.'
                        : id + ' is not installed on this page.';
                    return;
                }
                dispatchSuiteEvent(eventName);
                status.textContent = 'Opening ' + id + ' settings.';
            });
            return button;
        };
        const themeButton = el('button', {type: 'button', 'data-deimos-label': 'toggleTheme', textContent: 'Toggle Phobos light / dark', style: {display: 'block', width: '100%', textAlign: 'left', minHeight: '32px', margin: '3px 0', padding: '5px 8px', border: '1px solid #626775', borderRadius: '3px', color: '#f5f5f5', background: '#303541', cursor: 'pointer'}});
        themeButton.addEventListener('click', event => {
            event.preventDefault(); event.stopPropagation();
            if (!document.getElementById('phobos-launcher-host')) { status.textContent = 'Phobos is not installed on this page.'; return; }
            dispatchSuiteEvent('phobos:suite-toggle-theme');
        });
        menu.append(
            el('strong', {'data-deimos-label': 'suiteTitle', textContent: 'Marte Suite'}),
            action('Marte settings', 'Marte', 'marte:suite-open-settings', () => Boolean(document.getElementById('marte-heart')), 'marteSettings'),
            action('Deimos translation settings', 'Deimos', 'deimos:suite-open-settings', () => Boolean(document.querySelector('[data-deimos-ready]')), 'deimosSettings'),
            action('Phobos settings', 'Phobos', 'phobos:suite-open-settings', () => Boolean(document.getElementById('phobos-launcher-host')), 'phobosSettings'),
            themeButton,
            status
        );
        accountMenu.append(menu);
        return true;
    }
    installSuiteMenu();
    if (typeof MutationObserver === 'function' && document.documentElement) {
        const suiteMenuObserver = new MutationObserver(() => installSuiteMenu());
        suiteMenuObserver.observe(document.documentElement, {childList: true, subtree: true});
    }

    document.getElementById('marte-load-btn').addEventListener('click', toggleLoader);
    document.getElementById('marte-page-tags-btn').addEventListener('click', () => openManager('page-tags'));
    document.getElementById('marte-export-btn').addEventListener('click', exportSettings);
    document.getElementById('marte-import-btn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', e => importSettings(e.target.files[0]));

    function syncDisplayControls() {
        tagMatchMode.value = state.tagMatchMode;
        highContrastToggle.checked = Boolean(state.highContrast);
        tagSizeSelect.value = state.tagTextSize;
        tagFontSelect.value = state.tagFont;
    }
    syncDisplayControls();

    tagMatchMode.addEventListener('change', () => {
        state.tagMatchMode = tagMatchMode.value === 'tags-only' ? 'tags-only' : 'tags-and-text';
        saveState();
        announce(`Tag matching set to ${tagMatchMode.options[tagMatchMode.selectedIndex].text}`);
    });
    highContrastToggle.addEventListener('change', () => {
        state.highContrast = highContrastToggle.checked;
        saveState();
        announce(state.highContrast ? 'High contrast theme enabled' : 'High contrast theme disabled');
    });
    tagSizeSelect.addEventListener('change', () => {
        state.tagTextSize = VALID_TAG_SIZES.has(tagSizeSelect.value) ? tagSizeSelect.value : 'sm';
        saveState();
        announce(`Tag text size set to ${tagSizeSelect.options[tagSizeSelect.selectedIndex].text}`);
    });
    tagFontSelect.addEventListener('change', () => {
        state.tagFont = VALID_TAG_FONTS.has(tagFontSelect.value) ? tagFontSelect.value : 'system';
        saveState();
        announce(`Tag font set to ${tagFontSelect.options[tagFontSelect.selectedIndex].text}`);
    });
    updateStorageStatus();
    tagBtn.addEventListener('click', () => {
        const val = tagInput.value;
        if (val && blockTag(val, false)) tagInput.value = '';
    });
    tagInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (blockTag(tagInput.value, false)) tagInput.value = '';
        }
    });

    let managerReturnFocus = null;
    let managerCloseTimer = null;
    function closeManager() {
        if (modalOverlay.getAttribute('aria-hidden') === 'true') return;
        modalOverlay.setAttribute('aria-hidden', 'true');
        modalOverlay.classList.remove('open');
        document.documentElement.classList.remove('marte-modal-open');
        panel.setAttribute('aria-hidden', isPanelOpen ? 'false' : 'true');
        heart.removeAttribute('aria-hidden');
        const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        managerCloseTimer = setTimeout(() => {
            modalOverlay.style.display = 'none';
            if (managerReturnFocus && typeof managerReturnFocus.focus === 'function') managerReturnFocus.focus();
            managerCloseTimer = null;
        }, reducedMotion ? 0 : 180);
    }
    function openManager(tab = 'games') {
        if (managerCloseTimer) clearTimeout(managerCloseTimer);
        managerCloseTimer = null;
        managerReturnFocus = document.activeElement;
        panel.setAttribute('aria-hidden', 'true');
        heart.setAttribute('aria-hidden', 'true');
        modalOverlay.style.display = 'flex';
        modalOverlay.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('marte-modal-open');
        const tabs = [...document.querySelectorAll('.marte-tab')];
        const activeTab = tabs.find(item => item.getAttribute('data-tab') === tab) || tabs[0];
        tabs.forEach(item => {
            const selected = item === activeTab;
            item.classList.toggle('active', selected);
            item.setAttribute('aria-selected', selected ? 'true' : 'false');
            item.tabIndex = selected ? 0 : -1;
        });
        document.getElementById('marte-modal-title').textContent = activeTab.dataset.tab === 'page-tags'
            ? 'Tags found on this page' : 'Manage Hidden Content';
        document.getElementById('marte-manager-list').setAttribute('aria-labelledby', activeTab.id);
        refreshManagerList(activeTab.getAttribute('data-tab'));
        const animateOpen = window.requestAnimationFrame || (callback => setTimeout(callback, 16));
        animateOpen(() => modalOverlay.classList.add('open'));
        document.getElementById('marte-modal-close').focus();
    }
    document.getElementById('marte-manage-btn').addEventListener('click', () => openManager('games'));
    document.getElementById('marte-modal-close').addEventListener('click', closeManager);
    modalOverlay.addEventListener('click', event => {
        if (event.target === modalOverlay) closeManager();
    });

    document.querySelectorAll('.marte-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.marte-tab').forEach(t => {
                t.classList.remove('active');
                t.setAttribute('aria-selected', 'false');
                t.tabIndex = -1;
            });
            tab.classList.add('active');
            tab.setAttribute('aria-selected', 'true');
            tab.tabIndex = 0;
            document.getElementById('marte-modal-title').textContent = tab.dataset.tab === 'page-tags'
                ? 'Tags found on this page' : 'Manage Hidden Content';
            document.getElementById('marte-manager-list').setAttribute('aria-labelledby', tab.id);
            refreshManagerList(tab.getAttribute('data-tab'));
        });
    });

    document.addEventListener('keydown', event => {
        // Roving tabindex navigation inside card tag rows
        const activeEl = document.activeElement;
        if (activeEl instanceof HTMLElement && ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
            const tagRow = activeEl.closest('.marte-result-tags');
            if (tagRow) {
                const items = [...tagRow.querySelectorAll('button:not([disabled])')];
                const idx = items.indexOf(activeEl);
                if (idx >= 0 && items.length > 1) {
                    event.preventDefault();
                    const nextIdx = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
                        (idx + (event.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length;
                    items.forEach((b, i) => { b.tabIndex = i === nextIdx ? 0 : -1; });
                    items[nextIdx].focus();
                    return;
                }
            }
        }

        if (modalOverlay.getAttribute('aria-hidden') === 'true') {
            if (event.key === 'Escape' && panel.classList.contains('open')) {
                panel.classList.remove('open');
                panel.setAttribute('aria-hidden', 'true');
                heart.classList.remove('active');
                heart.setAttribute('aria-label', 'Open Marte controls');
                heart.setAttribute('aria-expanded', 'false');
                heart.textContent = '❤';
                heart.focus();
            }
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            closeManager();
            return;
        }
        const tabs = [...document.querySelectorAll('.marte-tab')];
        const currentTab = tabs.indexOf(document.activeElement);
        if (currentTab >= 0 && ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
                (currentTab + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
            tabs[index].click();
            tabs[index].focus();
            return;
        }
        if (event.key !== 'Tab') return;
        const focusable = [...modalOverlay.querySelectorAll('button:not([disabled]), input:not([disabled]):not([hidden]), [tabindex="0"]')]
            .filter(node => !node.closest('[hidden]'));
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    // Animated GIF thumbnails & hover info popover for /my-collections
    if (isCollectionsPage) {
        const hoverCard = el('aside', {
            id: 'marte-hover-card',
            role: 'dialog',
            'aria-label': 'Item preview',
            hidden: true
        });
        document.body.appendChild(hoverCard);

        let activeHoverCell = null;
        let showTimer = null;
        let hideTimer = null;

        const stopGif = cell => {
            if (!cell) return;
            const thumb = cell.querySelector('.game_thumb');
            const overlay = cell.querySelector('.gif_overlay');
            if (thumb) thumb.classList.remove('marte-gif-active');
            if (overlay) overlay.replaceChildren();
        };

        const startGif = cell => {
            if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const thumb = cell.querySelector('.game_thumb');
            const overlay = cell.querySelector('.gif_overlay[data-gif]');
            if (!thumb || !overlay) return;
            const gifUrl = overlay.getAttribute('data-gif') || '';
            if (!/^https:\/\/img\.itch\.zone\//.test(gifUrl)) return;
            if (!overlay.querySelector('img.marte-gif-preview')) {
                overlay.replaceChildren(el('img', {
                    className: 'marte-gif-preview',
                    alt: '',
                    referrerpolicy: 'no-referrer',
                    decoding: 'async',
                    src: gifUrl
                }));
            }
            thumb.classList.add('marte-gif-active');
        };

        const positionHoverCard = cell => {
            const rect = cell.getBoundingClientRect();
            const cardW = Math.min(300, window.innerWidth - 24);
            const gap = 12;
            let left = rect.right + gap;
            if (left + cardW > window.innerWidth - 12) left = rect.left - cardW - gap;
            if (left < 12) left = Math.max(12, Math.min(rect.left, window.innerWidth - cardW - 12));
            const top = Math.max(12, Math.min(rect.top, window.innerHeight - hoverCard.offsetHeight - 12));
            hoverCard.style.left = `${Math.round(left)}px`;
            hoverCard.style.top = `${Math.round(top)}px`;
        };

        const renderHoverCard = (cell, meta, loading) => {
            const title = cell.querySelector('.title')?.textContent.trim() || 'Untitled';
            const gameId = cell.getAttribute('data-game_id');
            const children = [el('h3', {textContent: title})];
            if (loading) {
                children.push(el('p', {className: 'marte-hover-desc', textContent: 'Loading preview…'}));
            } else {
                if (meta && meta.description) {
                    children.push(el('p', {className: 'marte-hover-desc', textContent: meta.description}));
                }
                if (meta && meta.screenshots && meta.screenshots.length) {
                    children.push(el('div', {className: 'marte-hover-shots'},
                        ...meta.screenshots.map(src => el('img', {src, alt: '', referrerpolicy: 'no-referrer', decoding: 'async'}))
                    ));
                }
            }
            if (gameId && /^\d+$/.test(gameId)) {
                children.push(el('a', {
                    className: 'marte-hover-more',
                    href: `https://itch.io/games/similar-to-${gameId}`,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    textContent: 'More like this'
                }));
            }
            hoverCard.replaceChildren(...children);
            hoverCard.hidden = false;
            positionHoverCard(cell);
        };

        const hideHoverCard = () => {
            clearTimeout(showTimer);
            hoverCard.hidden = true;
            stopGif(activeHoverCell);
            activeHoverCell = null;
        };

        const openHoverCard = cell => {
            if (!cell || cell.classList.contains('marte-hidden')) return;
            const url = getGamePageURL(cell);
            const cached = url ? gameMetaCache.get(url) : null;
            if (cached) {
                renderHoverCard(cell, cached, false);
                return;
            }
            renderHoverCard(cell, null, Boolean(url));
            if (!url) return;
            requestGamePage(url).then(html => {
                scrapeGamePageTags(html, url);
                if (activeHoverCell === cell && !hoverCard.hidden) {
                    renderHoverCard(cell, gameMetaCache.get(url), false);
                }
            }).catch(() => {
                if (activeHoverCell === cell && !hoverCard.hidden) {
                    renderHoverCard(cell, {description: 'Preview unavailable.', screenshots: []}, false);
                }
            });
        };

        document.addEventListener('pointerover', event => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            if (target.closest('#marte-hover-card')) {
                clearTimeout(hideTimer);
                return;
            }
            const cell = target.closest('.game_cell');
            if (!cell || cell === activeHoverCell) return;
            clearTimeout(hideTimer);
            clearTimeout(showTimer);
            stopGif(activeHoverCell);
            activeHoverCell = cell;
            startGif(cell);
            showTimer = setTimeout(() => openHoverCard(cell), 260);
        });

        document.addEventListener('pointerout', event => {
            const target = event.target instanceof Element ? event.target : null;
            const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
            if (!target) return;
            if (related && (related.closest('#marte-hover-card') || related.closest('.game_cell') === activeHoverCell)) return;
            if (target.closest('.game_cell') === activeHoverCell || target.closest('#marte-hover-card')) {
                clearTimeout(showTimer);
                hideTimer = setTimeout(hideHoverCard, 180);
            }
        });

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !hoverCard.hidden) hideHoverCard();
        });
    }

    updateStats();
    updateStorageStatus();
    scanPage();
    updateTagStatus();
    let scanScheduled = false;
    let pendingMutationRecords = [];
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(records => {
        pendingMutationRecords.push(...records);
        if (scanScheduled) return;
        scanScheduled = true;
        const schedule = window.requestAnimationFrame || (callback => setTimeout(callback, 16));
        schedule(() => {
            scanScheduled = false;
            const recordsToProcess = pendingMutationRecords;
            pendingMutationRecords = [];
            recordsToProcess.forEach(record => {
                const changed = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
                const ownerCard = changed && typeof changed.closest === 'function' ? changed.closest('.game_cell') : null;
                if (ownerCard) processGame(ownerCard);
                record.addedNodes.forEach(node => {
                    if (node.nodeType !== Node.ELEMENT_NODE) return;
                    if (node.matches('.game_cell')) processGame(node);
                    if (typeof node.querySelectorAll === 'function') node.querySelectorAll('.game_cell').forEach(processGame);
                    if (node.matches('.community_post')) processComment(node);
                    if (typeof node.querySelectorAll === 'function') node.querySelectorAll('.community_post').forEach(processComment);
                });
            });
            if (activeManagerTab === 'filtered') refreshManagerList('filtered');
            updatePageTagUI();
            updateTagStatus();
        });
    }) : null;
    if (observer) observer.observe(document.body, { childList: true, characterData: true, attributes: true, attributeFilter: ['data-tags', 'data-tag'], subtree: true });
    else setInterval(() => {
        scanPage();
        updateTagStatus();
    }, 2500);

    console.log("Marte: Loaded Successfully.");

})();
