#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const archive = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(archive, '../..');
const allowGaps = process.argv.includes('--allow-gaps');
let failures = 0;
function check(ok, message) {
    if (!ok) {
        failures++;
        console.error(`FAIL: ${message}`);
    }
}
function fail(message) { failures++; console.error(`FAIL: ${message}`); }

try {
    const [sourceBytes, sourceData, catalogData] = await Promise.all([
        readFile(path.join(archive, 'source.en.json')),
        readFile(path.join(archive, 'source.en.json'), 'utf8').then(JSON.parse),
        readFile(path.join(archive, 'catalog.json'), 'utf8').then(JSON.parse)
    ]);
    const ledger = JSON.parse(await readFile(path.join(archive, 'locale-ledger.json'), 'utf8'));
    const archiveDigest = createHash('sha256').update(sourceBytes).digest('hex');
    const authoringBytes = await readFile(path.join(project, 'itch-ui-copy.en.jsonl'));
    const authoringRows = authoringBytes.toString('utf8').trimEnd().split(/\r?\n/).map((line, index) => {
        try { return JSON.parse(line); } catch { throw new Error(`JSONL line ${index + 1} is invalid JSON`); }
    });
    const authoringMessages = Object.fromEntries(authoringRows.map(row => [row.id, row.text]));
    const authoringHash = createHash('sha256').update(authoringBytes).digest('hex');
    const canonicalSourceHash = sourceData.provenance?.sourceSha256;
    const catalog = catalogData.languages;
    const sourceIds = Object.keys(sourceData.messages || {});
    check(sourceData.schemaVersion === 1 && sourceData.language === 'en' && sourceData.sourceLanguage === 'en', 'English source metadata is invalid');
    check(sourceData.mapping === 'source' && sourceData.fallbackLanguage === null && Array.isArray(sourceData.translationPath) && sourceData.translationPath.length === 0, 'English source route metadata is invalid');
    check(sourceIds.length === 67 && new Set(sourceIds).size === 67, 'English source must have 67 unique IDs');
    check(authoringRows.length === 67 && authoringRows.every(row => row && typeof row.id === 'string' && typeof row.category === 'string' && row.category && typeof row.text === 'string' && row.text.trim()), 'canonical JSONL must have 67 valid id/category/text records');
    check(new Set(authoringRows.map(row => row.id)).size === authoringRows.length, 'canonical JSONL IDs are not unique');
    check(JSON.stringify(sourceData.messages) === JSON.stringify(authoringMessages), 'archive English messages differ from canonical JSONL');
    check(canonicalSourceHash === authoringHash && sourceData.provenance?.sourceFile === 'deimos/itch-ui-copy.en.jsonl', 'archive English source provenance differs from canonical JSONL');
    check(/^[a-f0-9]{64}$/.test(String(canonicalSourceHash || '')), 'English source canonical hash is invalid');
    check(catalogData.schemaVersion === 1 && catalogData.version && Array.isArray(catalog), 'catalog metadata is invalid');
    check(catalog?.length === 120 && new Set(catalog.map(language => language.tag)).size === 120, 'catalog must contain 120 unique tags');
    check(catalog?.some(language => language.tag === 'en'), 'catalog is missing English');

    const expectedIncompleteTags = ['kr', 'mad', 'mnp', 'nqo', 'tzm', 'za'];
    const incompleteTags = ledger.locales.filter(row => row.status === 'incomplete').map(row => row.locale).sort();
    check(JSON.stringify(incompleteTags) === JSON.stringify(expectedIncompleteTags), 'locale ledger incomplete tags differ from the six documented gaps');
    for (const tag of expectedIncompleteTags) {
        const entry = catalog?.find(row => row.tag === tag);
        const ledgerEntry = ledger.locales.find(row => row.locale === tag);
        check(entry?.fixedCopyMapping === 'unsupported' && entry.translationPath.length === 0 && entry.fallbackLanguage === null, `${tag} must remain unsupported in the catalog until a qualified dictionary exists`);
        check(ledgerEntry?.dictionary === null && ledgerEntry.generator === null && ledgerEntry.nativeSpeakerReview !== true, `${tag} incomplete ledger state must not claim a dictionary, generator, or native-speaker review`);
    }

    const files = (await readdir(archive)).filter(name => /^[a-z]{2,3}\.json$/.test(name));
    const present = new Set(['en', ...files.filter(name => name !== 'en.json').map(name => name.slice(0, -5))]);
    for (const filename of files) {
        const tag = filename.slice(0, -5);
        if (tag === 'en') continue;
        const language = catalog.find(entry => entry.tag === tag);
        check(Boolean(language), `${filename} is absent from the catalog`);
        if (!language) continue;
        let data;
        try { data = JSON.parse(await readFile(path.join(archive, filename), 'utf8')); }
        catch (error) { fail(`${filename} is invalid JSON: ${error.message}`); continue; }
        check(data.schemaVersion === 1 && data.language === tag && data.sourceLanguage === 'en', `${filename} language metadata is invalid`);
        check(data.mapping === language.fixedCopyMapping && data.fallbackLanguage === language.fallbackLanguage && JSON.stringify(data.translationPath) === JSON.stringify(language.translationPath), `${filename} route metadata differs from the catalog`);
        const ids = Object.keys(data.messages || {});
        check(ids.length === 67 && sourceIds.every(id => typeof data.messages?.[id] === 'string' && data.messages[id].trim()), `${filename} must contain all 67 non-empty source IDs`);
        check(sourceIds.some(id => data.messages?.[id] !== sourceData.messages[id]), `${filename} is an English fallback`);
        const p = data.provenance;
        const codexGenerated = p?.generator === 'Codex';
        if (codexGenerated) {
            check(!p.engine && !p.packages && !p.translationLicense, `${filename} must not invent engine, package, or license metadata for Codex output`);
            check(Boolean(p.review?.status && p.review?.disposition && p.review.nativeSpeakerReview === false), `${filename} lacks honest Codex review provenance`);
        } else {
            check(Boolean(p?.engine?.name && p.engine.version), `${filename} lacks engine/version provenance`);
            check(Array.isArray(p?.packages) && p.packages.length > 0 && p.packages.every(pkg => pkg.name && pkg.version && pkg.license), `${filename} lacks package license provenance`);
            check(Boolean(p?.translationLicense), `${filename} lacks output license provenance`);
            check(Array.isArray(p?.route) && p.route.length > 0, `${filename} lacks route provenance`);
            check(Boolean(p?.review?.status) && typeof p.review.nativeSpeakerReview === 'boolean', `${filename} lacks an honest review disposition`);
        }
        check(Array.isArray(p?.route) && JSON.stringify(p.route) === JSON.stringify(language.translationPath), `${filename} provenance route differs from the catalog`);
        check(p?.sourceSha256 === canonicalSourceHash, `${filename} was generated from a different source dictionary`);
    }

    const missing = catalog.filter(language => !present.has(language.tag));
    check(JSON.stringify(missing.map(row => row.tag).sort()) === JSON.stringify(expectedIncompleteTags), 'missing dictionaries differ from the six incomplete ledger locales');
    console.log(`Source messages: ${sourceIds.length}`);
    console.log(`Archive source SHA-256: ${archiveDigest}`);
    console.log(`Canonical English SHA-256: ${canonicalSourceHash}`);
    console.log(`Catalog languages: ${catalog.length}`);
    console.log(`Dictionaries present: ${present.size}/120`);
    console.log(`Non-English dictionaries validated: ${files.filter(name => name !== 'en.json').length}`);
    if (missing.length) {
        console.log(`Missing dictionaries (${missing.length}): ${missing.map(language => language.tag).join(', ')}`);
        if (!allowGaps) fail(`archive is incomplete; ${missing.length} dictionaries are missing`);
    }
} catch (error) {
    fail(error.message);
}
if (failures) process.exitCode = 1;
