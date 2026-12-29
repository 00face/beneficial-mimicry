#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const sourceBytes = await readFile(path.join(root, 'source.en.json'));
const source = JSON.parse(sourceBytes);
const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex');
const captureLines = (await readFile(path.resolve(root, '../../captured-itch-copy.en.jsonl'), 'utf8')).split(/\r?\n/u);
const occurrencesById = new Map();
for (const line of captureLines) {
    if (!line) continue;
    const record = JSON.parse(line);
    occurrencesById.set(record.id, Array.isArray(record.occurrences) ? record.occurrences : []);
}
const englishCues = new Set('a an the and or but if then of to in on at for from with by as is are was were be been being do does did have has had it this that these those your our my their you we they can could will would should may must now more new page game games item items view search browse find add remove edit delete save cancel continue back next previous open close account community creator developer profile comment post comments description download install price free update settings privacy policy terms welcome join purchase start play learn help support'.split(' '));
const rows = Object.entries(source.messages).map(([id, text]) => {
    let classification = 'translate';
    let reason = 'English UI or prose candidate; retain source ID and text.';
    const occurrences = occurrencesById.get(id) || [];
    const codeOccurrence = occurrence => occurrence.tag === 'code' ||
        />\s*code(?:\s|>|\.)/i.test(occurrence.selector || '') ||
        (occurrence.tag === 'span' && /pre\.highlight[^>]*> code >/i.test(occurrence.selector || ''));
    const identityOccurrence = occurrence => occurrence.tag === 'a' &&
        /(?:game_author|collection_author|job_listing_author|event_source_user|game_title|title\.game_link|\.jam_cell)/i.test(occurrence.selector || '');
    if (occurrences.length && occurrences.every(codeOccurrence)) {
        classification = 'preserve_exact';
        reason = 'Captured only inside code markup; preserve the code token exactly.';
    } else if (occurrences.length && occurrences.every(identityOccurrence) && !/^\s*pay\s*[$€£¥]/i.test(text)) {
        classification = 'preserve_exact';
        reason = 'Captured only as a creator, project, or jam name link; preserve the published name exactly.';
    }
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(text) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ||
        /^(?:[$€£¥]\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|JPY|CNY|CAD|AUD))$/i.test(text) ||
        /^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/.test(text) ||
        /^[.#][A-Za-z_][A-Za-z0-9_-]*$/.test(text) ||
        /^(?:["'“”‘’])?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?:["'“”‘’])?$/.test(text) ||
        /^[A-Z][A-Z0-9]{1,9}\s+\d+(?:\.\d+)?$/.test(text) ||
        /^\d+\s*[x×]\s*\d+$/i.test(text) ||
        /^(?:[\w./-]+\.(?:zip|glb|gltf|png|jpe?g|webp|gif|svg|mp[34]|pdf|json|js|css|html?|exe|dll|pak|woff2?))$/i.test(text) ||
        (/^[\d\s.,:;()+\-_/\\]+$/.test(text) || /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(text) || /^\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB)(?:\s|$)/i.test(text) || /^-?\d+(?:\.\d+)?\s*(?:%|px|ms|s|fps)$/i.test(text) || /^[\p{P}\p{S}\s]+$/u.test(text) || /^[A-Za-z][A-Za-z0-9_-]*\d[A-Za-z0-9_-]*$/.test(text) || /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(text)) || /^#+[\w-]+(?:\s*,\s*#+[\w-]+)*$/.test(text) || /^#[\p{L}\p{N}_-]+(?:\s+[\p{L}\p{N}_-]+){1,4}$/u.test(text) || /^@[\w.-]+$/.test(text)) {
        classification = 'preserve_exact';
        reason = 'Standalone identifier, URL, filename, numeric/punctuation value, hashtag, or handle; preserve verbatim.';
    } else if (classification !== 'preserve_exact' && (/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}\b/i.test(text) ||
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Thai}\p{Script=Ethiopic}\p{Script=Greek}]/u.test(text) ||
        /(?:^|\s)(?:https?:\/\/|www\.)\S+|(?:^|\s)@[\w.-]+|(?:^|\s)#[\w-]+/u.test(text) ||
        /^[\p{Lu}][\p{L}'’.-]*(?:\s+[\p{Lu}][\p{L}'’.-]*){1,3}$/u.test(text) ||
        /[^\x00-\x7f]/u.test(text) ||
        /^[\p{L}\p{M}'’.-]{1,24}$/u.test(text) ||
        (text.trim().split(/\s+/u).length > 1 && !text.toLowerCase().match(/[a-z]+/g)?.some(word => englishCues.has(word))))) {
        classification = 'review';
        reason = 'Contains non-English script, embedded protected token, or ambiguous name/short token; review before translation.';
    }
    return {id, sourceText: text, classification, reason};
});
let overrides = [];
try {
    overrides = JSON.parse(await readFile(path.join(root, 'classification-overrides.json'), 'utf8')).entries || [];
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}
const rowById = new Map(rows.map(row => [row.id, row]));
const overriddenIds = new Set();
for (const override of overrides) {
    if (!rowById.has(override.id) || overriddenIds.has(override.id) || !['translate', 'preserve_exact', 'review'].includes(override.classification) || typeof override.reason !== 'string' || !override.reason.trim()) {
        throw new Error(`invalid or duplicate classification override: ${override.id}`);
    }
    overriddenIds.add(override.id);
    rowById.set(override.id, {...rowById.get(override.id), classification: override.classification, reason: override.reason, override: true});
}
const outputRows = rows.map(row => rowById.get(row.id));
const output = {schemaVersion: 1, sourceSha256: source.provenance.sourceSha256, sourceArchiveSha256: sourceSha256, policy: 'Context-aware conservative triage; every source ID is retained. Identity and code-only contexts preserve exact text; overrides record evidence-backed per-ID review; review rows require a recorded disposition before assembly.', counts: outputRows.reduce((counts, row) => (counts[row.classification]++, counts), {translate: 0, preserve_exact: 0, review: 0}), entries: outputRows};
await writeFile(path.join(root, 'classification.json'), JSON.stringify(output, null, 2) + '\n');
console.log(`Classified ${rows.length} IDs: ${JSON.stringify(output.counts)}`);
