#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const locale = process.argv[2]?.toLowerCase();
if (!locale) throw new Error('usage: node assemble-locale.mjs LOCALE');
const sourceBytes = await readFile(path.join(root, 'source.en.json'));
const source = JSON.parse(sourceBytes);
const sourceArchiveSha256 = createHash('sha256').update(sourceBytes).digest('hex');
const sourceSha256 = source.provenance?.sourceSha256;
const catalog = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8'));
const language = catalog.languages.find(row => row.tag === locale);
const held = new Set(['kr', 'mad', 'mnp', 'nqo', 'tzm', 'za']);
if (!language || locale === 'en' || held.has(locale)) throw new Error(`${locale} is not an eligible non-English locale`);
const statePath = path.join(root, 'intake', locale, 'state.json');
const state = JSON.parse(await readFile(statePath, 'utf8'));
if (state.locale !== locale || state.sourceSha256 !== sourceSha256 || state.sourceArchiveSha256 !== sourceArchiveSha256) throw new Error('checkpoint source or locale hash differs from the current canonical source');
const classification = JSON.parse(await readFile(path.join(root, 'classification.json'), 'utf8'));
if (classification.sourceSha256 !== sourceSha256 || !Array.isArray(classification.entries)) throw new Error('classification is stale or malformed for the current canonical source');
const classificationById = new Map(classification.entries.map(row => [row.id, row]));
const ids = Object.keys(source.messages);
if (classificationById.size !== ids.length || ids.some(id => !classificationById.has(id))) throw new Error('classification does not cover every source ID exactly once');
const expected = new Set(ids);
const messages = state.messages || {};
const preserved = state.preserved || {};
const reviewById = new Map();
for (const batch of state.batches || []) {
  for (const [id, review] of Object.entries(batch.routeById || {})) {
    if (reviewById.has(id)) throw new Error(`duplicate per-ID route record ${id}`);
    reviewById.set(id, review);
  }
}
const seen = new Set();
for (const [id, text] of Object.entries(messages)) {
  if (!expected.has(id)) throw new Error(`unknown translated ID ${id}`);
  if (seen.has(id)) throw new Error(`duplicate ID ${id}`);
  if (typeof text !== 'string' || !text.trim()) throw new Error(`empty translation ${id}`);
  if (text === source.messages[id]) throw new Error(`accidental English fallback ${id}`);
  seen.add(id);
}
for (const [id, row] of Object.entries(preserved)) {
  if (!expected.has(id)) throw new Error(`unknown preserved ID ${id}`);
  if (seen.has(id)) throw new Error(`duplicate or overlapping ID ${id}`);
  if (row?.text !== source.messages[id] || typeof row.reason !== 'string' || !row.reason.trim()) throw new Error(`invalid preservation record ${id}`);
  messages[id] = row.text;
  seen.add(id);
}
for (const id of ids) {
  const category = classificationById.get(id).classification;
  if (category === 'translate') {
    if (!Object.hasOwn(messages, id) || Object.hasOwn(preserved, id)) throw new Error(`translate-classified ID is not translated: ${id}`);
  } else if (category === 'preserve_exact') {
    if (!Object.hasOwn(preserved, id) || preserved[id]?.text !== source.messages[id] || Object.hasOwn(messages, id)) throw new Error(`preserve_exact ID is not preserved verbatim: ${id}`);
  } else if (category === 'review') {
    const review = reviewById.get(id);
    if (!review || review.reviewStatus !== 'reviewed per ID' || typeof review.reviewer !== 'string' || !review.reviewer.trim() || typeof review.reason !== 'string' || !review.reason.trim()) {
      throw new Error(`review-classified ID has no recorded per-ID decision: ${id}`);
    }
    if (review.disposition === 'translate') {
      if (!Object.hasOwn(messages, id) || Object.hasOwn(preserved, id)) throw new Error(`reviewed translate disposition is not translated: ${id}`);
    } else if (review.disposition === 'preserve_exact') {
      if (!Object.hasOwn(preserved, id) || preserved[id]?.text !== source.messages[id] || Object.hasOwn(messages, id)) throw new Error(`reviewed preserve_exact disposition is not verbatim: ${id}`);
    } else throw new Error(`invalid per-ID review disposition: ${id}`);
  } else throw new Error(`unknown classification for ${id}`);
}
const missing = ids.filter(id => !seen.has(id));
if (missing.length) throw new Error(`locale incomplete: ${seen.size}/${ids.length}; next missing ID ${missing[0]}`);
const batches = state.batches || [];
if (!batches.length || batches.some(batch => batch.sourceSha256 !== sourceSha256 || !batch.route || !batch.generator || !batch.reviewStatus || typeof batch.nativeSpeakerReview !== 'boolean')) throw new Error('batch provenance is incomplete or tied to another source');
const uniqueGenerators = [...new Set(batches.map(batch => batch.generator))];
const dictionary = {
  schemaVersion:1,
  language:locale,
  sourceLanguage:'en',
  mapping:language.fixedCopyMapping,
  fallbackLanguage:language.fallbackLanguage,
  translationPath:language.translationPath,
  messages:Object.fromEntries(ids.map(id => [id, messages[id]])),
  provenance:{
    generator:uniqueGenerators.length === 1 ? uniqueGenerators[0] : 'route-mixed',
    sourceSha256,
    sourceArchiveSha256,
    route:language.translationPath,
    actualRoutes:[...new Set(batches.map(batch => batch.route))],
    batches,
    review:{
      status:'Per-batch review outcomes are recorded in provenance.batches; no unrecorded review is claimed.',
      disposition:'First complete captured-corpus translation. Native-speaker review is complete only if every batch records it.',
      nativeSpeakerReview:batches.every(batch => batch.nativeSpeakerReview === true)
    }
  }
};
const destination = path.join(root, `${locale}.json`);
await writeFile(destination, JSON.stringify(dictionary, null, 2) + '\n');
execFileSync(process.execPath, [path.join(root, 'build-shards.mjs'), '--locale', locale], {stdio:'inherit'});
console.log(`Assembled ${locale}: ${ids.length} messages, source ${sourceSha256}`);
