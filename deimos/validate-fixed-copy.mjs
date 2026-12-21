#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(here);
const sourcePath = path.join(here, 'itch-ui-copy.en.jsonl');
const runtimePath = path.join(here, 'deimos.js');
const defaultDirectory = path.join(here, 'translations', 'v1');
const allowGaps = process.argv.includes('--allow-gaps');
const directoryArg = process.argv.find((arg, index) => index > 1 && !arg.startsWith('--'));
const dictionaryDirectory = path.resolve(directoryArg || defaultDirectory);

function fail(message) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
}

function check(condition, message) {
    if (!condition) fail(message);
}

function parseCatalog(source) {
    const match = source.match(/const LANGUAGE_CATALOG = (\[[\s\S]*?\n    \]);/);
    if (!match) throw new Error('cannot find embedded language catalog');
    return JSON.parse(match[1].replace(/,\s*\]$/, ']'));
}

try {
    const sourceBytes = await readFile(sourcePath);
    const sourceRows = sourceBytes.toString('utf8').trimEnd().split(/\r?\n/).map((line, index) => {
        try { return JSON.parse(line); } catch { throw new Error(`JSONL line ${index + 1} is invalid JSON`); }
    });
    const runtime = await readFile(runtimePath, 'utf8');
    const catalog = parseCatalog(runtime);
    const archiveCatalog = JSON.parse(await readFile(path.join(dictionaryDirectory, 'catalog.json'), 'utf8'));
    const ledger = JSON.parse(await readFile(path.join(dictionaryDirectory, 'locale-ledger.json'), 'utf8'));
    const sourceHash = createHash('sha256').update(sourceBytes).digest('hex');
    const sourceIds = sourceRows.map(row => row.id);
    const sourceMessages = Object.fromEntries(sourceRows.map(row => [row.id, row.text]));

    check(sourceRows.every(row => row && typeof row.id === 'string' && typeof row.category === 'string' && row.category && typeof row.text === 'string'), 'JSONL records must retain id, category, and text');
    check(sourceRows.length === 67, `English source has ${sourceRows.length} entries; expected 67`);
    check(new Set(sourceIds).size === sourceIds.length, 'English source IDs are not unique');
    check(sourceRows.every(row => row.category && typeof row.text === 'string' && row.text.trim()), 'English source has a missing category or text');
    check(catalog.length === 120 && new Set(catalog.map(row => row.tag)).size === 120, 'runtime catalog must contain 120 unique tags');
    check(archiveCatalog.schemaVersion === 1 && archiveCatalog.version === 'wikidata-2026-12-18', 'archive catalog metadata is invalid');
    check(JSON.stringify(archiveCatalog.languages) === JSON.stringify(catalog), 'archive catalog differs from the runtime catalog');

    const expectedIncompleteTags = ['kr', 'mad', 'mnp', 'nqo', 'tzm', 'za'];
    const incompleteTags = ledger.locales.filter(row => row.status === 'incomplete').map(row => row.locale).sort();
    check(JSON.stringify(incompleteTags) === JSON.stringify(expectedIncompleteTags), 'locale ledger incomplete tags differ from the six documented gaps');
    for (const tag of expectedIncompleteTags) {
        const entry = catalog.find(row => row.tag === tag);
        const ledgerEntry = ledger.locales.find(row => row.locale === tag);
        check(entry?.fixedCopyMapping === 'unsupported' && entry.translationPath.length === 0 && entry.fallbackLanguage === null, `${tag} must remain unsupported in the catalog until a qualified dictionary exists`);
        check(ledgerEntry?.dictionary === null && ledgerEntry.generator === null && ledgerEntry.nativeSpeakerReview !== true, `${tag} incomplete ledger state must not claim a dictionary, generator, or native-speaker review`);
    }
    const unavailableDefinition = runtime.match(/const UNAVAILABLE_FIXED_COPY_TAGS = new Set\(\[([^\]]*)\]\);/);
    const unavailableTags = new Set([...String(unavailableDefinition?.[1] || '').matchAll(/'([a-z]{2,3})'/g)].map(match => match[1]));
    check(expectedIncompleteTags.every(tag => unavailableTags.has(tag)), 'runtime selector must keep all six incomplete locales unavailable');

    const archiveSource = JSON.parse(await readFile(path.join(dictionaryDirectory, 'source.en.json'), 'utf8'));
    check(archiveSource.schemaVersion === 1 && archiveSource.language === 'en' && archiveSource.sourceLanguage === 'en', 'archive English source metadata is invalid');
    check(archiveSource.mapping === 'source' && archiveSource.fallbackLanguage === null, 'archive English source mapping is invalid');
    check(JSON.stringify(archiveSource.messages) === JSON.stringify(sourceMessages), 'archive English messages do not match the canonical source');
    check(archiveSource.provenance?.sourceFile === 'deimos/itch-ui-copy.en.jsonl' && archiveSource.provenance?.sourceSha256 === sourceHash, 'archive English source provenance does not match the canonical JSONL source');

    const filenames = (await readdir(dictionaryDirectory)).filter(name => /^[a-z]{2,3}\.json$/.test(name));
    const available = new Set(['en', ...filenames.filter(name => name !== 'en.json').map(name => name.slice(0, -5))]);
    const gaps = catalog.filter(language => !available.has(language.tag));
    check(JSON.stringify(gaps.map(row => row.tag).sort()) === JSON.stringify(expectedIncompleteTags), 'missing dictionaries differ from the six incomplete ledger locales');
    for (const filename of filenames) {
        const tag = filename.slice(0, -5);
        if (tag === 'en') continue;
        const language = catalog.find(row => row.tag === tag);
        check(Boolean(language), `${filename} does not match a catalog language`);
        if (!language) continue;
        let dictionary;
        try {
            dictionary = JSON.parse(await readFile(path.join(dictionaryDirectory, filename), 'utf8'));
        } catch (error) {
            fail(`${filename} is not valid JSON: ${error.message}`);
            continue;
        }
        check(dictionary.schemaVersion === 1 && dictionary.language === tag && dictionary.sourceLanguage === 'en', `${filename} language metadata is invalid`);
        check(dictionary.mapping === language.fixedCopyMapping, `${filename} mapping does not match the runtime catalog`);
        check(dictionary.fallbackLanguage === language.fallbackLanguage, `${filename} fallback does not match the runtime catalog`);
        check(JSON.stringify(dictionary.translationPath) === JSON.stringify(language.translationPath), `${filename} route does not match the runtime catalog`);
        check(dictionary.messages && !Array.isArray(dictionary.messages), `${filename} messages must be an object`);
        if (!dictionary.messages || Array.isArray(dictionary.messages)) continue;
        const ids = Object.keys(dictionary.messages);
        check(ids.length === sourceIds.length && sourceIds.every(id => typeof dictionary.messages[id] === 'string' && dictionary.messages[id].trim()), `${filename} does not contain exactly the 67 source IDs with non-empty values`);
        check(sourceIds.some(id => dictionary.messages[id] !== sourceMessages[id]), `${filename} is an English fallback, not a translated dictionary`);
        const provenance = dictionary.provenance;
        if (provenance?.generator === 'Codex') {
            check(!provenance.engine && !provenance.packages && !provenance.translationLicense, `${filename} invents engine, package, or license metadata for Codex output`);
            check(Boolean(provenance.review?.status && provenance.review?.disposition && provenance.review.nativeSpeakerReview === false), `${filename} is missing honest Codex review provenance`);
        } else {
            check(Boolean(provenance?.engine?.name && provenance.engine.version), `${filename} is missing engine/version provenance`);
            check(Array.isArray(provenance?.packages) && provenance.packages.length > 0 && provenance.packages.every(pkg => pkg.name && pkg.version && pkg.license), `${filename} is missing pair-package license provenance`);
            check(Boolean(provenance?.translationLicense), `${filename} is missing output license provenance`);
            check(Array.isArray(provenance?.route) && provenance.route.length > 0, `${filename} is missing route provenance`);
            check(Boolean(provenance?.review?.status) && typeof provenance.review.nativeSpeakerReview === 'boolean', `${filename} is missing an honest review disposition`);
        }
        check(Array.isArray(provenance?.route) && JSON.stringify(provenance.route) === JSON.stringify(language.translationPath), `${filename} provenance route differs from the runtime catalog`);
        check(provenance?.sourceSha256 === sourceHash, `${filename} was generated from a different English source revision`);
    }

    console.log(`English source: ${sourceRows.length} unique messages (${sourceHash})`);
    console.log(`Catalog: ${catalog.length} unique language tags`);
    console.log(`Dictionaries present: ${available.size}/120`);
    console.log(`Non-English dictionaries validated: ${filenames.filter(name => name !== 'en.json').length}`);
    if (gaps.length) {
        console.log(`Missing dictionaries (${gaps.length}): ${gaps.map(row => row.tag).join(', ')}`);
        if (!allowGaps) fail(`archive is incomplete; ${gaps.length} dictionaries are missing`);
    }
} catch (error) {
    fail(error.message);
}

if (process.exitCode) process.exit(process.exitCode);
