#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const archive = path.dirname(fileURLToPath(import.meta.url));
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
    const locale = required('--locale').toLowerCase();
    const pair = required('--pair');
    const correctionsPath = path.resolve(required('--corrections'));
    const outputPath = path.resolve(required('--output'));
    const source = JSON.parse(await readFile(path.join(archive, 'source.en.json'), 'utf8'));
    const catalogFile = JSON.parse(await readFile(path.join(archive, 'catalog.json'), 'utf8'));
    const corrections = JSON.parse(await readFile(correctionsPath, 'utf8'));
    const language = catalogFile.languages?.find(entry => entry.tag === locale);
    if (!language) throw new Error(`unknown catalog language ${locale}`);
    if (source.language !== 'en' || source.sourceLanguage !== 'en' || !source.messages || Array.isArray(source.messages)) {
        throw new Error('archive English source metadata is invalid');
    }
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
    const ids = Object.keys(source.messages);
    if (ids.length !== 67 || new Set(ids).size !== 67) throw new Error('English source must contain 67 unique messages');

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

    const sourceSha256 = source.provenance?.sourceSha256;
    if (!/^[a-f0-9]{64}$/.test(String(sourceSha256 || ''))) throw new Error('canonical source hash is missing');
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
