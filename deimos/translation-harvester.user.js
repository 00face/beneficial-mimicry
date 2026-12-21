// ==UserScript==
// @name         itch.io Text Harvester (JSONL)
// @namespace    https://github.com/00face
// @version      1.2.0
// @description  Capture page text and translatable attributes locally for translation review.
// @match        *://itch.io/*
// @match        *://*.itch.io/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addValueChangeListener
// @grant        GM.registerMenuCommand
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.listValues
// @grant        GM.addValueChangeListener
// ==/UserScript==

(() => {
    'use strict';

    const FLUSH_MS = 120;
    const PREFIX = 'itchtxt:';
    const SKIP = new Set(['script', 'style', 'noscript', 'template', 'textarea']);
    const ATTRS = ['title', 'alt', 'placeholder', 'aria-label', 'value', 'content'];
    const UI_ID = '__itch_harvest_ui';
    const RUNTIME_ID = '__itch_harvest_runtime';

    const tabId = Math.random().toString(36).slice(2, 8);
    let sequence = 0;
    let total = 0;
    let storageFull = false;
    const seen = new Set();
    const buffer = [];
    const pendingNodes = [];
    const pendingAttributes = new Set();
    let flushTimer = 0;
    let badge;
    let badgeLabel;
    let progressTrack;

    function hash(value) {
        let a = 0xdeadbeef, b = 0x41c6ce57;
        for (let i = 0; i < value.length; i++) {
            const code = value.charCodeAt(i);
            a = Math.imul(a ^ code, 2654435761);
            b = Math.imul(b ^ code, 1597334677);
        }
        a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
        b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
        return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
    }

    const sharedManagerStorage = Boolean(
        (typeof GM_getValue === 'function' && typeof GM_setValue === 'function' && typeof GM_listValues === 'function') ||
        (globalThis.GM?.getValue && globalThis.GM?.setValue && globalThis.GM?.listValues)
    );

    async function managerList() {
        if (typeof GM_listValues === 'function') return GM_listValues();
        if (globalThis.GM?.listValues) return GM.listValues();
        return [];
    }

    async function managerGet(key, fallback = null) {
        if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
        if (globalThis.GM?.getValue) return GM.getValue(key, fallback);
        return fallback;
    }

    async function managerSet(key, value) {
        if (typeof GM_setValue === 'function') return GM_setValue(key, value);
        if (globalThis.GM?.setValue) return GM.setValue(key, value);
    }

    async function managerDelete(key) {
        if (typeof GM_deleteValue === 'function') return GM_deleteValue(key);
        if (globalThis.GM?.deleteValue) return GM.deleteValue(key);
    }

    function storageSignal() {
        return `${Date.now()}-${tabId}-${sequence++}`;
    }

    function registerMenu(label, callback) {
        if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(label, callback);
        else if (globalThis.GM?.registerMenuCommand) GM.registerMenuCommand(label, callback);
    }

    const selectorCache = new WeakMap();
    function selectorFor(element) {
        if (selectorCache.has(element)) return selectorCache.get(element);
        const parts = [];
        let node = element;
        while (node && node.nodeType === 1 && node !== document.documentElement) {
            let part = node.localName;
            if (node.id && /^[A-Za-z][\w-]*$/.test(node.id)) {
                parts.unshift(part + '#' + node.id);
                break;
            }
            const classes = [...node.classList].slice(0, 2).map(name => '.' + CSS.escape(name)).join('');
            part += classes;
            const parent = node.parentElement;
            if (parent) {
                const sameTag = [...parent.children].filter(child => child.localName === node.localName);
                if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
            }
            parts.unshift(part);
            node = parent;
        }
        const selector = parts.join(' > ');
        selectorCache.set(element, selector);
        return selector;
    }

    function elementLanguage(element) {
        return (element.closest('[lang]') || document.documentElement).getAttribute('lang') || null;
    }

    function emit(element, attribute, childIndex, text) {
        const route = location.pathname + location.search;
        const selector = selectorFor(element);
        const language = elementLanguage(element);
        // Include locale in the location key so observations from different page languages survive deduplication.
        const key = hash(`${route}|${language || ''}|${selector}|${childIndex}|${attribute || ''}`);
        const id = hash(`${key}|${text}`);
        if (seen.has(id)) return;
        seen.add(id);
        buffer.push({
            id,
            k: key,
            url: location.href,
            sel: selector,
            tag: element.localName,
            attr: attribute || null,
            n: childIndex,
            text,
            lang: language,
            frame: window === window.top ? 'top' : 'iframe',
            ts: Date.now()
        });
    }

    function handleText(node) {
        const parent = node.parentElement;
        if (!parent || parent.closest(`${[...SKIP].join(',')},#${UI_ID}`)) return;
        const text = node.nodeValue.replace(/\s+/g, ' ').trim();
        if (text) emit(parent, null, Array.prototype.indexOf.call(parent.childNodes, node), text);
    }

    function scanAttributes(element) {
        if (element.closest?.('#' + UI_ID)) return;
        const tag = element.localName;
        for (const attribute of ATTRS) {
            if (!element.hasAttribute(attribute)) continue;
            if (attribute === 'value' && !(tag === 'input' && /^(submit|button|reset)$/i.test(element.type))) continue;
            if (attribute === 'content') {
                if (tag !== 'meta') continue;
                const name = element.getAttribute('name') || element.getAttribute('property') || '';
                if (!/^(description|og:title|og:description|twitter:title|twitter:description)$/i.test(name)) continue;
            }
            const value = (element.getAttribute(attribute) || '').replace(/\s+/g, ' ').trim();
            if (value) emit(element, attribute, -1, value);
        }
    }

    function scan(root) {
        if (root.nodeType === Node.TEXT_NODE) return handleText(root);
        const base = root.nodeType === Node.DOCUMENT_NODE ? root.documentElement : root;
        if (!base || (base.nodeType !== Node.ELEMENT_NODE && base.nodeType !== Node.DOCUMENT_FRAGMENT_NODE)) return;
        if (base.nodeType === Node.ELEMENT_NODE) {
            if (SKIP.has(base.localName)) return;
            scanAttributes(base);
        }
        const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
            acceptNode(node) {
                return node.nodeType === Node.ELEMENT_NODE && SKIP.has(node.localName)
                    ? NodeFilter.FILTER_REJECT
                    : NodeFilter.FILTER_ACCEPT;
            }
        });
        let node;
        while ((node = walker.nextNode())) node.nodeType === Node.TEXT_NODE ? handleText(node) : scanAttributes(node);
    }

    function isChunkKey(key) {
        return key?.startsWith(PREFIX) && key.split(':').length === 4 && key !== `${PREFIX}signal`;
    }

    function localChunkKeys() {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (isChunkKey(key)) keys.push(key);
        }
        return keys;
    }

    async function chunkKeys() {
        const localKeys = localChunkKeys();
        if (!sharedManagerStorage) return localKeys;
        const managerKeys = (await managerList()).filter(isChunkKey);
        return [...new Set([...managerKeys, ...localKeys])];
    }

    async function chunkValue(key) {
        if (sharedManagerStorage) {
            const value = await managerGet(key, null);
            if (typeof value === 'string') return value;
        }
        return localStorage.getItem(key) || '';
    }

    async function collect() {
        const latestByLocation = new Map();
        const keys = await chunkKeys();
        keys.sort((left, right) => Number(left.split(':')[3]) - Number(right.split(':')[3]));
        for (const key of keys) {
            for (const line of (await chunkValue(key)).split('\n')) {
                try {
                    const record = JSON.parse(line);
                    latestByLocation.set(record.k, record);
                } catch (_error) { /* Ignore corrupt records and keep collecting. */ }
            }
        }
        return [...latestByLocation.values()];
    }

    async function migrateLocalChunks() {
        if (!sharedManagerStorage) return;
        const keys = localChunkKeys();
        for (const key of keys) {
            if (await managerGet(key, null) === null) await managerSet(key, localStorage.getItem(key) || '');
        }
        if (keys.length) await managerSet(`${PREFIX}signal`, storageSignal());
    }

    async function compact() {
        try {
            const records = await collect();
            const keys = await chunkKeys();
            for (const key of keys) {
                localStorage.removeItem(key);
                if (sharedManagerStorage) await managerDelete(key);
            }
            if (records.length) {
                const key = `${PREFIX}cmp:0:${Date.now()}`;
                const lines = records.map(record => JSON.stringify(record)).join('\n');
                if (sharedManagerStorage) {
                    await managerSet(key, lines);
                    await managerSet(`${PREFIX}signal`, storageSignal());
                } else localStorage.setItem(key, lines);
            }
        } catch (_error) { storageFull = true; }
    }

    async function store(lines) {
        const key = `${PREFIX}${tabId}:${sequence++}:${Date.now()}`;
        if (sharedManagerStorage) {
            try {
                await managerSet(key, lines);
                await managerSet(`${PREFIX}signal`, storageSignal());
                return;
            } catch (_error) { storageFull = true; return; }
        }
        try { localStorage.setItem(key, lines); return; } catch (_error) { /* Try compaction once. */ }
        await compact();
        try { localStorage.setItem(key, lines); } catch (_error) { storageFull = true; }
    }

    async function flush() {
        flushTimer = 0;
        const nodes = pendingNodes.splice(0);
        for (const node of nodes) if (node.isConnected) scan(node);
        const elements = [...pendingAttributes];
        pendingAttributes.clear();
        for (const element of elements) if (element.isConnected) scanAttributes(element);
        if (buffer.length) {
            const records = buffer.splice(0);
            await store(records.map(record => JSON.stringify(record)).join('\n'));
        }
        total = (await collect()).length;
        updateBadge(Boolean(flushTimer));
    }

    function scheduleFlush() {
        updateBadge(true);
        if (!flushTimer) flushTimer = setTimeout(() => { flush().catch(() => { storageFull = true; updateBadge(false); }); }, FLUSH_MS);
    }

    function saveFile(name, data, type) {
        const anchor = document.createElement('a');
        const objectUrl = URL.createObjectURL(new Blob([data], {type}));
        anchor.href = objectUrl;
        anchor.download = name;
        document.documentElement.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }

    function timestamp() {
        return new Date().toISOString().replace(/[:.]/g, '-');
    }

    async function exportJSONL() {
        if (flushTimer) { clearTimeout(flushTimer); await flush(); }
        const lines = (await collect()).map(record => JSON.stringify(record)).join('\n');
        saveFile(`itch_text_${timestamp()}.jsonl`, lines ? lines + '\n' : '', 'application/x-ndjson');
    }

    async function exportUnique() {
        if (flushTimer) { clearTimeout(flushTimer); await flush(); }
        const unique = new Map();
        for (const record of await collect()) {
            const entry = unique.get(record.text) || {text: record.text, count: 0, ids: []};
            entry.count++;
            entry.ids.push(record.id);
            unique.set(record.text, entry);
        }
        saveFile(`itch_unique_strings_${timestamp()}.json`, JSON.stringify([...unique.values()], null, 1), 'application/json');
    }

    function toggleAutoScroll() {
        if (toggleAutoScroll.timer) {
            clearInterval(toggleAutoScroll.timer);
            toggleAutoScroll.timer = 0;
            return;
        }
        let lastHeight = 0;
        let stillAtBottom = 0;
        toggleAutoScroll.timer = setInterval(() => {
            window.scrollBy(0, Math.round(window.innerHeight * 0.8));
            const height = document.documentElement.scrollHeight;
            const atBottom = window.innerHeight + window.scrollY >= height - 4;
            stillAtBottom = atBottom && height === lastHeight ? stillAtBottom + 1 : 0;
            lastHeight = height;
            if (stillAtBottom >= 4) toggleAutoScroll();
        }, 600);
    }

    function updateBadge(scanning = false) {
        if (!document.body) return;
        removeLegacyPanel();
        if (!badge) {
            badge = document.getElementById(UI_ID) || document.createElement('div');
            badge.id = UI_ID;
            badge.style.cssText = 'position:fixed;right:8px;bottom:38px;z-index:2147483646;display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid #778398;border-radius:6px;background:#171b24;color:#f4f6fb;font:11px/1.35 system-ui,sans-serif;box-shadow:0 2px 10px #0006';
            badgeLabel = document.createElement('span');
            badgeLabel.setAttribute('aria-live', 'polite');
            progressTrack = document.createElement('progress');
            progressTrack.max = 100;
            progressTrack.setAttribute('aria-label', 'Page text capture progress');
            progressTrack.style.cssText = 'display:block;width:54px;height:8px;accent-color:#79d49b';
            const exportButton = document.createElement('button');
            exportButton.type = 'button';
            exportButton.textContent = 'Export JSONL';
            exportButton.style.cssText = 'font:inherit;color:inherit;background:#343e50;border:1px solid #8792a2;border-radius:4px;padding:3px 6px;cursor:pointer';
            exportButton.addEventListener('click', exportJSONL);
            badge.replaceChildren(badgeLabel, progressTrack, exportButton);
            if (!badge.isConnected) document.body.appendChild(badge);
        }
        const pending = pendingNodes.length + pendingAttributes.size;
        badgeLabel.textContent = storageFull ? `Storage full · ${total} captured` : scanning ? `Scanning · ${total} captured · ${pending} queued` : `Watching · ${total} captured across tabs`;
        progressTrack.style.display = scanning ? 'block' : 'none';
    }

    function removeLegacyPanel() {
        document.getElementById('deimos-ui-harvester')?.remove();
    }

    async function refreshSharedCount() {
        try {
            total = (await collect()).length;
            updateBadge(Boolean(flushTimer));
        } catch (_error) { /* Keep the last displayed count if shared storage is briefly unavailable. */ }
    }

    function claimRuntime() {
        if (document.getElementById(RUNTIME_ID)) return false;
        const parent = document.head || document.documentElement;
        if (!parent) return null;
        const marker = document.createElement('meta');
        marker.id = RUNTIME_ID;
        parent.append(marker);
        return true;
    }

    if (claimRuntime() === false) return;

    registerMenu('Export JSONL', exportJSONL);
    registerMenu('Export unique strings (JSON)', exportUnique);
    registerMenu('Compact storage (dedupe)', async () => {
        if (flushTimer) { clearTimeout(flushTimer); await flush(); }
        await compact();
        await refreshSharedCount();
    });
    registerMenu('Toggle auto-scroll', toggleAutoScroll);
    registerMenu('Clear stored data', async () => {
        if (!window.confirm('Delete all harvested text stored for this site?')) return;
        for (const key of await chunkKeys()) {
            localStorage.removeItem(key);
            if (sharedManagerStorage) await managerDelete(key);
        }
        if (sharedManagerStorage) await managerSet(`${PREFIX}signal`, storageSignal());
        storageFull = false;
        total = 0;
        updateBadge();
    });

    new MutationObserver(mutations => {
        for (const mutation of mutations) {
            if (mutation.type === 'childList') mutation.addedNodes.forEach(node => {
                if (node.nodeType === Node.ELEMENT_NODE && (node.id === 'deimos-ui-harvester' || node.querySelector?.('#deimos-ui-harvester'))) {
                    removeLegacyPanel();
                    return;
                }
                pendingNodes.push(node);
            });
            else if (mutation.type === 'characterData') pendingNodes.push(mutation.target);
            else if (mutation.type === 'attributes') pendingAttributes.add(mutation.target);
        }
        scheduleFlush();
    }).observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ATTRS
    });

    function scanAll() {
        pendingNodes.push(document);
        scheduleFlush();
    }

    function registerCrossTabUpdates() {
        const refresh = () => { refreshSharedCount(); };
        window.addEventListener('storage', event => {
            if (event.key?.startsWith(PREFIX)) refresh();
        });
        if (typeof GM_addValueChangeListener === 'function') GM_addValueChangeListener(`${PREFIX}signal`, refresh);
        else if (globalThis.GM?.addValueChangeListener) GM.addValueChangeListener(`${PREFIX}signal`, refresh);
    }

    function start() {
        updateBadge(true);
        scanAll();
        registerCrossTabUpdates();
        migrateLocalChunks().then(refreshSharedCount);
        let lastUrl = location.href;
        setInterval(() => {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                scanAll();
            }
        }, 400);
    }

    window.addEventListener('load', scanAll);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) scanAll(); });
    window.addEventListener('popstate', scanAll);
    let scrollTimer = 0;
    window.addEventListener('scroll', () => {
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(scanAll, 800);
    }, {passive: true});
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
    else start();
})();
