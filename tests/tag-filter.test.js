import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const source = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'marte.js'), 'utf8');
const queueStart = source.indexOf('    function enqueueGameTagURL(');
const queueEnd = source.indexOf('\n\n    function persistGameTagCache', queueStart);
assert.ok(queueStart >= 0 && queueEnd > queueStart);
const insertGameTagURL = new Function(`${source.slice(queueStart, queueEnd)}\nreturn enqueueGameTagURL;`)();
const normalizeStart = source.indexOf('    function normalizeTag(');
const normalizeEnd = source.indexOf('\n\n    function normalizeTagList', normalizeStart);
const listStart = source.indexOf('    function normalizeTagList(');
const listEnd = source.indexOf('\n\n    function validateState', listStart);
const matchStart = source.indexOf('    function findBlockedTagMatch(');
const matchEnd = source.indexOf('\n    rebuildTagMatcher();', matchStart);
const urlStart = source.indexOf('    function isAllowedGamePageURL(');
const urlEnd = source.indexOf('\n\n    function scrapeGamePageTags', urlStart);
const stateStart = source.indexOf('    const MAX_BLOCKED_TAG_LENGTH =');
const stateEnd = source.indexOf('\n\n    function normalizeTag(', stateStart);
const validateStart = source.indexOf('    function validateState(');
const validateEnd = source.indexOf('\n\n    function mergeState', validateStart);
assert.ok(normalizeStart >= 0 && normalizeEnd > normalizeStart);
assert.ok(matchStart >= 0 && matchEnd > matchStart);
assert.ok(urlStart >= 0 && urlEnd > urlStart);
assert.ok(stateStart >= 0 && stateEnd > stateStart);
assert.ok(validateStart >= 0 && validateEnd > validateStart);
assert.ok(listStart >= 0 && listEnd > listStart);
const actualHelpers = new Function(`const location = {href: 'https://itch.io/games'};\n${source.slice(stateStart, stateEnd)}\n${source.slice(normalizeStart, normalizeEnd)}\n${source.slice(listStart, listEnd)}\n${source.slice(validateStart, validateEnd)}\n${source.slice(matchStart, matchEnd)}\n${source.slice(urlStart, urlEnd)}\nreturn {normalizeTag, findBlockedTagMatch, isAllowedGamePageURL, validateState, validateImport};`)();

test('normalizes tags consistently across case, punctuation, and Unicode forms', () => {
    assert.equal(actualHelpers.normalizeTag('  #Dark-Fantasy  '), 'dark fantasy');
    assert.equal(actualHelpers.normalizeTag('ＣＲＥＥＰＹ'), 'creepy');
});

test('matches normalized blocked tags without substring false positives', () => {
    const matches = (text, blockedTags) => {
        const blockedTagSet = new Set(blockedTags.map(actualHelpers.normalizeTag));
        const escaped = [...blockedTagSet].sort((a, b) => b.length - a.length).map(tag => tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const blockedTagRegex = new RegExp(`(?:^| )(${escaped.join('|')})(?: |$)`);
        const helper = new Function('blockedTagSet', 'blockedTagRegex', 'values', `const unicodeSeparator = /[^\\w\\u0080-\\uFFFF]+/g; const normalizeTag = ${actualHelpers.normalizeTag.toString()}; ${actualHelpers.findBlockedTagMatch.toString()}; return findBlockedTagMatch(values);`);
        return helper(blockedTagSet, blockedTagRegex, [text]) !== undefined;
    };
    assert.equal(matches('horror', ['Horror']), true);
    assert.equal(matches('dark', ['Dark Fantasy']), false);
    assert.equal(matches('creepy', ['creepy, unsettling']), false);
    assert.equal(matches('horror', ['horrorshow']), false);
    assert.equal(matches('dark fantasy', ['dark fantasy romance']), false);
    assert.equal(matches('scary', ['cozy puzzle']), false);
});

test('live tag requests are HTTPS-only, itch.io-scoped, and bounded', () => {
    assert.match(source, /@match\s+https:\/\/itch\.io\/\*/);
    assert.doesNotMatch(source, /@match\s+http:\/\//);
    const allowed = actualHelpers.isAllowedGamePageURL;
    assert.equal(allowed('https://itch.io/game'), true);
    assert.equal(allowed('https://creator.itch.io/game'), true);
    assert.equal(allowed('http://creator.itch.io/game'), false);
    assert.equal(allowed('https://itch.io.attacker.invalid/game'), false);
    assert.equal(allowed('https://creator.itch.io@attacker.invalid/game'), false);
    assert.equal(allowed('https://creator.itch.io:8443/game'), false);
    assert.equal(allowed('javascript:alert(1)'), false);
    assert.match(source, /const MAX_QUEUED_GAME_TAGS = 500/);
    assert.match(source, /body\.length <= 5 \* 1024 \* 1024/);
});

test('tag lookup pending state conceals cards until the result or failure is known', () => {
    assert.match(source, /node\.classList\.toggle\('marte-tag-pending', Boolean\(hasPendingPageTags\)\)/);
    assert.match(source, /isGameBlocked \|\| isUserBlocked \|\| isTagBlocked \|\| hasPendingPageTags/);
});

test('stored and imported settings have bounded tag and comment values', () => {
    const valid = actualHelpers.validateState({
        games: [], users: [], comments: ['x'.repeat(700)],
        tags: ['Horror', 'x'.repeat(201), 5], tagMatchMode: 'unexpected'
    });
    assert.deepEqual(valid.tags, ['horror']);
    assert.equal(valid.comments[0].length, 500);
    assert.equal(valid.tagMatchMode, 'tags-and-text');
    assert.throws(() => actualHelpers.validateImport({games: [], users: [], comments: 'invalid'}));
});

test('tag input errors remain available to assistive technology and keyboard tabs support Home/End', () => {
    assert.match(source, /'aria-describedby': 'marte-tag-input-help'/);
    assert.match(source, /'aria-errormessage': 'marte-tag-input-error'/);
    assert.match(source, /id: 'marte-tag-input-error', role: 'alert'/);
    assert.match(source, /\['ArrowRight', 'ArrowLeft', 'Home', 'End'\]/);
});

test('found tags are presented as toggles in results, the page drawer, and reversible filters', () => {
    assert.match(source, /function collectKnownPageTags\(/);
    assert.match(source, /function renderResultTagControls\(/);
    assert.match(source, /function renderCurrentProjectTagControls\(/);
    assert.match(source, /id: `marte-tab-\$\{id\}`/);
    assert.match(source, /dataset: \{tab: id\}/);
    assert.match(source, /aria-pressed/, 'tag toggles expose their blocked state');
    assert.match(source, /id: 'marte-active-tag-filters'/);
    assert.match(source, /function toggleTagRule\(/);
    assert.match(source, /state\.tags\.length > 0 \|\| !tagVisibilityObserver\) scheduleGameTagLookup\(gameURL, state\.tags\.length > 0\)/);
    assert.match(source, /textContent: 'Retry'/);
});

test('prioritized result tag checks stay in top-to-bottom enqueue order', () => {
    const queue = [];
    const prioritized = new Set();
    insertGameTagURL(queue, prioritized, 'top-result', true);
    insertGameTagURL(queue, prioritized, 'second-result', true);
    insertGameTagURL(queue, prioritized, 'later-background-item', false);
    insertGameTagURL(queue, prioritized, 'third-result', true);
    assert.deepEqual(queue, ['top-result', 'second-result', 'third-result', 'later-background-item']);
    assert.match(source, /entries\.filter\(entry => entry\.isIntersecting\)\.sort\(\(a, b\) =>/);
    assert.doesNotMatch(source, /gameTagQueue\.unshift\(/);
});

test('tag drawer stays within viewport dimensions and keeps its list scrollable', () => {
    assert.match(source, /position: fixed; inset: 0; width: auto; height: auto/);
    assert.doesNotMatch(source, /#marte-modal-overlay\s*\{[^}]*\b(?:width|height):\s*100vw/s);
    assert.match(source, /width: min\(520px, 100%\)/);
    assert.match(source, /env\(safe-area-inset-top\)/);
    assert.match(source, /\.marte-list[^}]+min-height: 0; overflow-y: auto/s);
});

test('floating controls stay within short and narrow viewports and remain scrollable', () => {
    assert.match(source, /#marte-panel\s*\{[^}]*width: min\(280px, calc\(100vw - 24px\)\)/s);
    assert.match(source, /#marte-panel\s*\{[^}]*max-height: calc\(100vh - 100px\); max-height: max\(0px, calc\(100dvh - 100px\)\)/s);
    assert.match(source, /\.marte-body\s*\{[^}]*min-height: 0; overflow-y: auto; overscroll-behavior: contain/s);
    assert.match(source, /@media \(max-width: 480px\)\s*\{\s*#marte-panel\s*\{[^}]*left: max\(12px, env\(safe-area-inset-left\)\); right: max\(12px, env\(safe-area-inset-right\)\); width: auto; max-width: 340px/s);
});
