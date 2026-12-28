#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const MAX_BYTES = 192 * 1024;
const hash = value => createHash('sha256').update(value).digest('hex');
const selectedLocale = process.argv.includes('--locale') ? process.argv[process.argv.indexOf('--locale') + 1]?.toLowerCase() : null;
if (process.argv.includes('--locale') && !selectedLocale) throw new Error('--locale requires a catalog tag');
const source = JSON.parse(await readFile(path.join(root, 'source.en.json'), 'utf8'));
const files = await (await import('node:fs/promises')).readdir(root);
const candidates = ['source.en.json', ...files.filter(name => /^[a-z]{2,3}\.json$/.test(name) && name !== 'en.json')];
for (const file of candidates.filter(name => !selectedLocale || name === (selectedLocale === 'en' ? 'source.en.json' : `${selectedLocale}.json`))) {
    const dictionary = JSON.parse(await readFile(path.join(root, file), 'utf8'));
    const locale = dictionary.language;
    const rows = Object.entries(dictionary.messages || {});
    const shards = [];
    let group = [];
    let groupBytes = 2;
    const emit = async () => {
        if (!group.length) return;
        const bytes = Buffer.from(JSON.stringify(Object.fromEntries(group)));
        const id = String(shards.length).padStart(4, '0');
        await writeFile(path.join(root, `${locale}.${id}.json`), bytes);
        shards.push({id, file: `${locale}.${id}.json`, sha256: hash(bytes), bytes: bytes.length, messages: group.length});
        group = [];
        groupBytes = 2;
    };
    for (const row of rows) {
        const rowBytes = Buffer.byteLength(JSON.stringify(row[0])) + 1 + Buffer.byteLength(JSON.stringify(row[1]));
        const addition = rowBytes + (group.length ? 1 : 0);
        if (groupBytes + addition > MAX_BYTES && group.length) await emit();
        group.push(row);
        groupBytes += rowBytes + (group.length > 1 ? 1 : 0);
        if (groupBytes > MAX_BYTES) throw new Error(`${file}: single message exceeds shard ceiling`);
    }
    await emit();
    const manifest = {
        schemaVersion: 1,
        language: dictionary.language,
        sourceSha256: source.provenance.sourceSha256,
        dictionarySha256: hash(await readFile(path.join(root, file))),
        expectedMessages: Object.keys(source.messages).length,
        coveredMessages: rows.length,
        complete: rows.length === Object.keys(source.messages).length && Object.keys(source.messages).every(id => Object.hasOwn(dictionary.messages, id)),
        mapping: dictionary.mapping,
        fallbackLanguage: dictionary.fallbackLanguage,
        translationPath: dictionary.translationPath,
        provenance: dictionary.provenance,
        shards
    };
    await writeFile(path.join(root, `${locale}.manifest.json`), JSON.stringify(manifest, null, 2) + '\n');
}
console.log(`Built manifests and <= ${MAX_BYTES} byte shards; dictionary coverage remains explicit in each manifest.`);
