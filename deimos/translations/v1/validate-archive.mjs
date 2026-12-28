#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const allowGaps = process.argv.includes('--allow-gaps');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (ok, message) => { if (!ok) throw new Error(message); };
try {
    const sourceBytes = await readFile(path.join(root, 'source.en.json'));
    const source = JSON.parse(sourceBytes);
    const captureBytes = await readFile(path.resolve(root, '../../captured-itch-copy.en.jsonl'));
    const captureRows = captureBytes.toString('utf8').trimEnd().split(/\r?\n/).map((line, index) => {
        try { return JSON.parse(line); } catch { throw new Error(`canonical capture JSONL line ${index + 1} is invalid`); }
    });
    const catalog = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8'));
    const classification = JSON.parse(await readFile(path.join(root, 'classification.json'), 'utf8'));
    const ids = Object.keys(source.messages || {});
    const canonicalHash = hash(captureBytes);
    check(source.schemaVersion === 2 && source.language === 'en' && source.sourceLanguage === 'en', 'English source metadata invalid');
    check(ids.length === 19200 && new Set(ids).size === ids.length, 'source must retain 19,200 unique IDs');
    check(source.provenance?.sourceSha256 === canonicalHash && source.provenance?.occurrences === 116633, 'source provenance does not match canonical capture JSONL');
    check(captureRows.length === ids.length && captureRows.every(row => row && typeof row.id === 'string' && typeof row.text === 'string' && Array.isArray(row.occurrences) && row.occurrences.length), 'canonical capture rows are incomplete');
    check(JSON.stringify(source.messages) === JSON.stringify(Object.fromEntries(captureRows.map(row => [row.id, row.text]))), 'source messages differ from canonical capture JSONL');
    check(catalog.schemaVersion === 1 && Array.isArray(catalog.languages) && catalog.languages.length === 120 && new Set(catalog.languages.map(row => row.tag)).size === 120, 'catalog must contain 120 unique language tags');
    check(classification.schemaVersion === 1 && classification.sourceSha256 === canonicalHash && classification.sourceArchiveSha256 === hash(sourceBytes), 'classification source hashes mismatch');
    check(classification.entries.length === ids.length && classification.entries.every((row, i) => row.id === ids[i] && row.sourceText === source.messages[ids[i]] && ['translate','preserve_exact','review'].includes(row.classification)), 'classification must retain each source ID and exact text once in canonical order');
    const counts = classification.entries.reduce((result, row) => (result[row.classification]++, result), {translate: 0, preserve_exact: 0, review: 0});
    check(JSON.stringify(counts) === JSON.stringify(classification.counts), 'classification counts do not reconcile');
    const files = await readdir(root);
    const complete = new Set(['en']);
    const partial = new Set();
    for (const filename of files.filter(name => /^[a-z]{2,3}\.json$/.test(name))) {
        const tag = filename.slice(0, -5);
        if (tag === 'en') continue;
        const data = JSON.parse(await readFile(path.join(root, filename), 'utf8'));
        const coveredIds = Object.keys(data.messages || {});
        const full = coveredIds.length === ids.length && ids.every(id => typeof data.messages[id] === 'string' && data.messages[id].trim());
        if (full) complete.add(tag); else partial.add(tag);
        check(full || allowGaps, `${filename} is explicitly partial (${coveredIds.length}/${ids.length})`);
    }
    for (const filename of files.filter(name => /^[a-z]{2,3}\.manifest\.json$/.test(name))) {
        const manifest = JSON.parse(await readFile(path.join(root, filename), 'utf8'));
        check(manifest.language === filename.slice(0, -14) && manifest.sourceSha256 === canonicalHash, `${filename} locale or source mismatch`);
        let actualMessages = 0;
        const shardedIds = new Set();
        for (const shard of manifest.shards || []) {
            check(/^[a-z]{2,3}\.\d{4}\.json$/.test(shard.file), `${filename} contains unsafe shard path`);
            const bytes = await readFile(path.join(root, shard.file));
            check(bytes.length === shard.bytes && bytes.length <= 192 * 1024 && hash(bytes) === shard.sha256, `${shard.file} size or SHA-256 mismatch`);
            const rows = JSON.parse(bytes);
            const rowIds = Object.keys(rows);
            check(rowIds.length === shard.messages, `${shard.file} message count mismatch`);
            for (const id of rowIds) check(!shardedIds.has(id) && typeof rows[id] === 'string' && rows[id].trim(), `${shard.file} has duplicate or invalid message ID ${id}`);
            rowIds.forEach(id => shardedIds.add(id));
            actualMessages += rowIds.length;
        }
        check(actualMessages === manifest.coveredMessages && manifest.complete === (manifest.coveredMessages === manifest.expectedMessages), `${filename} coverage metadata mismatch`);
        if (manifest.language === 'en') check(manifest.complete && manifest.expectedMessages === ids.length && actualMessages === ids.length && ids.every(id => shardedIds.has(id)), 'English shards must cover all 19,200 source IDs exactly');
    }
    console.log(`Source: ${ids.length} IDs; ${source.provenance.occurrences} occurrences; source ${canonicalHash}`);
    console.log(`Classification: ${JSON.stringify(counts)}`);
    const missing = catalog.languages.map(row => row.tag).filter(tag => !complete.has(tag) && !partial.has(tag));
    console.log(`Catalog: ${catalog.languages.length}; complete dictionaries ${complete.size}/120; partial dictionaries ${partial.size}; missing dictionaries ${missing.length}`);
    if ((partial.size || missing.length) && !allowGaps) throw new Error(`${partial.size} partial and ${missing.length} missing locale dictionaries remain`);
} catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
}
