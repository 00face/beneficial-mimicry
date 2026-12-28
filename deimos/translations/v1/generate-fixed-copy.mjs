#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const archive = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(archive, '../..');
// The capture ledger is the canonical fixed-copy source. Keep the older 67
// string authoring file as migration evidence only.
const authoringPath = path.join(project, 'captured-itch-copy.en.jsonl');
const args = process.argv.slice(2);
function option(name) {
    const index = args.indexOf(name);
    return index < 0 ? null : args[index + 1] || null;
}
function required(name) {
    const value = option(name);
    if (!value) throw new Error(`missing required option ${name}`);
    return value;
}

try {
    const authoringBytes = await readFile(authoringPath);
    const authoringRows = authoringBytes.toString('utf8').trimEnd().split(/\r?\n/).map((line, index) => {
        try { return JSON.parse(line); }
        catch { throw new Error(`JSONL line ${index + 1} is invalid JSON`); }
    });
    if (authoringRows.length !== 19200 || authoringRows.some(row => !row || typeof row.id !== 'string' || typeof row.text !== 'string' || !row.text.trim() || !Array.isArray(row.occurrences) || !row.occurrences.length) || new Set(authoringRows.map(row => row.id)).size !== authoringRows.length) {
        throw new Error('Captured JSONL source must contain exactly 19,200 unique records with occurrence provenance');
    }
    const authoringMessages = Object.fromEntries(authoringRows.map(row => [row.id, row.text]));
    const sourceSha256 = createHash('sha256').update(authoringBytes).digest('hex');
    const source = {schemaVersion: 2, language: 'en', sourceLanguage: 'en', mapping: 'source', fallbackLanguage: null, translationPath: [], messages: authoringMessages, provenance: {sourceFile: 'deimos/captured-itch-copy.en.jsonl', sourceSha256, uniqueStrings: authoringRows.length, occurrences: authoringRows.reduce((sum, row) => sum + row.occurrences.length, 0)}};
    const sourceOutput = path.join(archive, 'source.en.json');
    if (args.includes('--source-only')) {
        await writeFile(sourceOutput, JSON.stringify(source, null, 2) + '\n');
        console.log(`Wrote canonical English source: ${authoringRows.length} messages (${sourceSha256})`);
        process.exit(0);
    }
    const locale = required('--locale').toLowerCase();
    const pairArg = option('--pair');
    const correctionsArg = option('--corrections');
    const outputPath = path.resolve(required('--output'));
    const codexMessagesPath = option('--codex-messages');
    const archivedSource = JSON.parse(await readFile(sourceOutput, 'utf8'));
    const catalogFile = JSON.parse(await readFile(path.join(archive, 'catalog.json'), 'utf8'));
    const language = catalogFile.languages?.find(entry => entry.tag === locale);
    if (!language) throw new Error(`unknown catalog language ${locale}`);
    if (JSON.stringify(archivedSource.messages) !== JSON.stringify(source.messages) || archivedSource.provenance?.sourceSha256 !== sourceSha256) {
        throw new Error('source.en.json is stale; run generate-fixed-copy.mjs --source-only');
    }
    const ids = Object.keys(source.messages);
    if (ids.length !== 19200 || new Set(ids).size !== 19200) throw new Error('English source must contain 19,200 unique messages');

    if (!/^[a-f0-9]{64}$/.test(String(sourceSha256 || ''))) throw new Error('canonical source hash is missing');
    if (codexMessagesPath) {
        if (correctionsArg) throw new Error('use --codex-messages or --corrections, not both');
        const supplied = JSON.parse(await readFile(path.resolve(codexMessagesPath), 'utf8'));
        const messages = supplied.messages;
        const review = supplied.review;
        if (!messages || Array.isArray(messages) || Object.keys(messages).length !== ids.length ||
            ids.some(id => typeof messages[id] !== 'string' || !messages[id].trim())) {
            throw new Error('Codex input must contain exactly the 19,200 source IDs with non-empty translations');
        }
        if (!ids.some(id => messages[id] !== source.messages[id])) throw new Error('translation output is identical to English source');
        if (!review?.status || !review?.disposition || typeof review.nativeSpeakerReview !== 'boolean' || review.nativeSpeakerReview !== false) {
            throw new Error('Codex input must record review status, disposition, and no native-speaker review');
        }
        const dictionary = {
            schemaVersion: 1,
            language: locale,
            sourceLanguage: 'en',
            mapping: language.fixedCopyMapping,
            fallbackLanguage: language.fallbackLanguage,
            translationPath: language.translationPath,
            messages,
            provenance: {generator: 'Codex', sourceSha256, route: language.translationPath, review}
        };
        await writeFile(outputPath, JSON.stringify(dictionary, null, 2) + '\n');
        console.log(`Wrote ${locale}: ${ids.length} Codex-translated messages`);
        process.exit(0);
    }

    if (!correctionsArg) throw new Error('missing required option --corrections (or provide --codex-messages)');
    if (!pairArg) throw new Error('missing required option --pair');
    const pair = pairArg;
    const correctionsPath = path.resolve(correctionsArg);
    const corrections = JSON.parse(await readFile(correctionsPath, 'utf8'));
    if (corrections.language !== locale || corrections.mapping !== language.fixedCopyMapping ||
        corrections.fallbackLanguage !== language.fallbackLanguage ||
        JSON.stringify(corrections.translationPath) !== JSON.stringify(language.translationPath)) {
        throw new Error('correction ledger route metadata does not match the catalog');
    }
    if (!Array.isArray(corrections.packages) || !corrections.packages.length ||
        corrections.packages.some(pkg => !pkg.name || !pkg.version || !pkg.license) ||
        !corrections.translationLicense || !corrections.review?.status ||
        typeof corrections.review.nativeSpeakerReview !== 'boolean') {
        throw new Error('correction ledger provenance is incomplete');
    }

    const translator = process.env.APERTIUM_BIN || 'apertium';
    const inputDirectory = await mkdtemp(path.join(os.tmpdir(), 'deimos-apertium-'));
    const inputPath = path.join(inputDirectory, 'source.txt');
    let result;
    try {
        await writeFile(inputPath, ids.map(id => source.messages[id]).join('\n') + '\n');
        result = spawnSync(translator, [pair, inputPath], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024});
    } finally {
        await rm(inputDirectory, {recursive: true, force: true});
    }
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Apertium exited ${result.status}: ${(result.stderr || '').trim()}`);
    const outputs = result.stdout.split(/\r?\n/);
    if (outputs.at(-1) === '') outputs.pop();
    const machineMessages = outputs.map(text => text.trim());
    if (machineMessages.length !== ids.length) throw new Error(`Apertium returned ${machineMessages.length} lines for ${ids.length} source messages`);

    const correctionById = new Map();
    for (const correction of corrections.corrections || []) {
        if (correctionById.has(correction.id)) throw new Error(`duplicate correction for ${correction.id}`);
        correctionById.set(correction.id, correction);
    }
    const messages = {};
    for (let index = 0; index < ids.length; index++) {
        const id = ids[index];
        const correction = correctionById.get(id);
        if (correction) {
            if (correction.machineOutput !== machineMessages[index]) throw new Error(`Apertium output changed for ${id}; review it again`);
            messages[id] = correction.corrected;
            correctionById.delete(id);
        } else {
            messages[id] = machineMessages[index];
        }
        if (!messages[id]) throw new Error(`empty translation for ${id}`);
    }
    if (correctionById.size) throw new Error(`correction ledger has unknown IDs: ${[...correctionById.keys()].join(', ')}`);
    if (!ids.some(id => messages[id] !== source.messages[id])) throw new Error('translation output is identical to English source');

    const dictionary = {
        schemaVersion: 1,
        language: locale,
        sourceLanguage: 'en',
        mapping: corrections.mapping,
        fallbackLanguage: corrections.fallbackLanguage,
        translationPath: corrections.translationPath,
        messages,
        provenance: {
            engine: corrections.engine,
            packages: corrections.packages,
            translationLicense: corrections.translationLicense,
            route: corrections.translationPath,
            sourceSha256,
            generatedAt: corrections.generatedAt,
            review: corrections.review
        }
    };
    await writeFile(outputPath, JSON.stringify(dictionary, null, 2) + '\n');
    console.log(`Wrote ${locale}: ${Object.keys(messages).length} messages from ${pair}`);
} catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
}
