#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const sourceBytes = await readFile(path.join(root, 'source.en.json'));
const source = JSON.parse(sourceBytes);
const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex');
const englishCues = new Set('a an the and or but if then of to in on at for from with by as is are was were be been being do does did have has had it this that these those your our my their you we they can could will would should may must now more new page game games item items view search browse find add remove edit delete save cancel continue back next previous open close account community creator developer profile comment post comments description download install price free update settings privacy policy terms welcome join purchase start play learn help support'.split(' '));
const rows = Object.entries(source.messages).map(([id, text]) => {
    let classification = 'translate';
    let reason = 'English UI or prose candidate; retain source ID and text.';
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(text) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ||
        /^(?:[\w./-]+\.(?:zip|glb|gltf|png|jpe?g|webp|gif|svg|mp[34]|pdf|json|js|css|html?|exe|dll|pak|woff2?))$/i.test(text) ||
        /^[\d\s.,:;()+\-_/\\]+$/.test(text) || /^#+[\w-]+(?:\s*,\s*#+[\w-]+)*$/.test(text) || /^@[\w.-]+$/.test(text)) {
        classification = 'preserve_exact';
        reason = 'Standalone identifier, URL, filename, numeric/punctuation value, hashtag, or handle; preserve verbatim.';
    } else if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Thai}\p{Script=Ethiopic}\p{Script=Greek}]/u.test(text) ||
        /(?:^|\s)(?:https?:\/\/|www\.)\S+|(?:^|\s)@[\w.-]+|(?:^|\s)#[\w-]+/u.test(text) ||
        /^[\p{Lu}][\p{L}'’.-]*(?:\s+[\p{Lu}][\p{L}'’.-]*){1,3}$/u.test(text) ||
        /[^\x00-\x7f]/u.test(text) ||
        /^[\p{L}\p{M}'’.-]{1,24}$/u.test(text) ||
        (text.trim().split(/\s+/u).length > 1 && !text.toLowerCase().match(/[a-z]+/g)?.some(word => englishCues.has(word)))) {
        classification = 'review';
        reason = 'Contains non-English script, embedded protected token, or ambiguous name/short token; review before translation.';
    }
    return {id, sourceText: text, classification, reason};
});
const output = {schemaVersion: 1, sourceSha256: source.provenance.sourceSha256, sourceArchiveSha256: sourceSha256, policy: 'Conservative triage; every source ID is retained. Review rows require human or qualified language review; preserve_exact rows are copied byte-for-byte.', counts: rows.reduce((counts, row) => (counts[row.classification]++, counts), {translate: 0, preserve_exact: 0, review: 0}), entries: rows};
await writeFile(path.join(root, 'classification.json'), JSON.stringify(output, null, 2) + '\n');
console.log(`Classified ${rows.length} IDs: ${JSON.stringify(output.counts)}`);
