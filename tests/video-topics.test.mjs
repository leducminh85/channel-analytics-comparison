import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { chooseCaptionTrack, firstWords, isValidNetscapeCookies, json3ToText, youtubeCookieHeader } from '../src/lib/topics/captions.ts';

function loadClassifier() {
  const load = (file, requireFn) => {
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(code, { exports, process, require: requireFn, Map, Set, Object, Array, JSON, Error });
    return exports;
  };
  const taxonomy = load('src/lib/topics/taxonomy.ts', () => ({}));
  return { taxonomy, classifier: load('src/lib/topics/classifier.ts', name => { assert.equal(name, './taxonomy'); return taxonomy; }) };
}

const track = url => [{ ext: 'vtt', url: `${url}.vtt` }, { ext: 'json3', url }];

test('manual English captions win over automatic ones', () => {
  const pick = chooseCaptionTrack({ de: track('de'), 'en-US': track('en-manual') }, { 'en-orig': track('en-auto') });
  assert.deepEqual(pick, { lang: 'en-US', url: 'en-manual', kind: 'manual' });
});

test('automatic captions prefer the spoken (-orig) track over translations', () => {
  const pick = chooseCaptionTrack({}, { en: track('en-translated'), 'en-orig': track('en-orig'), fr: track('fr') });
  assert.equal(pick.url, 'en-orig');
});

test('non-preferred languages fall back to manual tracks, then spoken auto tracks only', () => {
  assert.equal(chooseCaptionTrack({ ja: track('ja') }, {}).url, 'ja');
  assert.equal(chooseCaptionTrack({}, { 'es-orig': track('es'), fr: track('fr-translated') }).url, 'es');
  assert.equal(chooseCaptionTrack({ live_chat: track('chat') }, { fr: track('fr-translated') }), null);
});

test('json3 text is joined, cleaned and cut to the first N words', () => {
  const text = json3ToText({ events: [{ segs: [{ utf8: 'Hello ' }, { utf8: '[ __ ] there' }] }, {}, { segs: [{ utf8: '\nofficer' }] }] });
  assert.equal(text, 'Hello there officer');
  assert.equal(firstWords('a b  c d', 3), 'a b c');
});

test('AI output keeps only known tags, deduped and capped per category', () => {
  const { classifier } = loadClassifier();
  const tags = JSON.parse(JSON.stringify(classifier.normalizeTopicTags({
    locations: ['airport', 'airport', 'moon_base', 'home', 'school', 'bank'],
    subjects: 'girlfriend',
    conflicts: ['murder', 42, 'theft_shoplifting'],
  })));
  assert.deepEqual(tags, { LOCATION: ['airport', 'home', 'school'], SUBJECT: [], CONFLICT: ['murder', 'theft_shoplifting'] });
  assert.deepEqual(JSON.parse(JSON.stringify(classifier.normalizeTopicTags(null))), { LOCATION: [], SUBJECT: [], CONFLICT: [] });
});

test('every tag key is unique and labelled', () => {
  const { taxonomy } = loadClassifier();
  for (const [category, list] of Object.entries(taxonomy.TOPIC_TAGS)) {
    assert.equal(new Set(list.map(tag => tag.key)).size, list.length, category);
    for (const tag of list) assert.ok(/^[a-z_]+$/.test(tag.key) && tag.label && tag.hint, tag.key);
  }
  // Tags of every kind are ranked together, so keys must be unique across kinds too.
  const all = Object.values(taxonomy.TOPIC_TAGS).flat().map(tag => tag.key);
  assert.equal(new Set(all).size, all.length);
  assert.equal(taxonomy.topicTagLabel('airport'), 'Sân bay');
});

const future = Math.floor(Date.now() / 1000) + 86400;
const row = (...fields) => fields.join('\t');
const cookieFile = ['# Netscape HTTP Cookie File', '',
  row('.youtube.com', 'TRUE', '/', 'TRUE', future, 'SID', 'abc'),
  row('#HttpOnly_.youtube.com', 'TRUE', '/', 'TRUE', future, '__Secure-1PSID', 'def'),
  row('.youtube.com', 'TRUE', '/', 'TRUE', 1, 'OLD', 'expired'),
  row('.google.com', 'TRUE', '/', 'TRUE', future, 'NID', 'g')].join('\n');

test('cookie files are validated like deep-searching', () => {
  assert.equal(isValidNetscapeCookies(cookieFile), true);
  assert.equal(isValidNetscapeCookies('﻿' + cookieFile), true);
  assert.equal(isValidNetscapeCookies('not a cookie file'), false);
  assert.equal(isValidNetscapeCookies('# Netscape HTTP Cookie File\n' + row('.youtube.com', 'TRUE', '/')), false);
  assert.equal(isValidNetscapeCookies('# Netscape HTTP Cookie File\n'), false);
});

test('caption download sends only live youtube.com cookies', () => {
  assert.equal(youtubeCookieHeader(cookieFile), 'SID=abc; __Secure-1PSID=def');
});

test('tags the model tends to invent are dropped without supporting words', () => {
  const { classifier } = loadClassifier();
  const tags = { LOCATION: ['home'], SUBJECT: ['wife', 'girlfriend'], CONFLICT: ['assault_fight', 'drugs', 'dui'] };
  const kept = JSON.parse(JSON.stringify(classifier.dropUnsupportedTags(tags, { title: 'When Clingy Girlfriends Get DUMPED', text: 'he was drunk, so drunk, and she hit him' })));
  assert.deepEqual(kept, { LOCATION: ['home'], SUBJECT: ['girlfriend'], CONFLICT: ['assault_fight', 'dui'] });
  const wives = JSON.parse(JSON.stringify(classifier.dropUnsupportedTags(tags, { title: 'Wives snap', text: 'cocaine was found in the car, more drugs in the bag' })));
  assert.deepEqual(wives.SUBJECT, ['wife']);
  assert.deepEqual(wives.CONFLICT, ['assault_fight', 'drugs']);
});

test('a single passing mention is not enough for drugs or dui', () => {
  const { classifier } = loadClassifier();
  const tags = { LOCATION: [], SUBJECT: [], CONFLICT: ['drugs', 'dui'] };
  const kept = classifier.dropUnsupportedTags(tags, { title: 'Girlfriends', text: 'I will read the sign: if you have weapons or drugs on you, tell me. Were you drunk?' });
  assert.deepEqual([...kept.CONFLICT], []);
});

test('the partner named first in the title is the offender; the victim partner is dropped', () => {
  const { classifier } = loadClassifier();
  const run = (title, subjects) => [...classifier.dropUnsupportedTags({ LOCATION: [], SUBJECT: subjects, CONFLICT: [] }, { title, text: 'she was drunk, very drunk' }).SUBJECT];
  assert.equal(classifier.titleOffender('When PARANOID Wives Snap Over Husbands’ Suspected Cheating'), 'wife');
  assert.deepEqual(run('When PARANOID Wives Snap Over Husbands’ Suspected Cheating', ['wife', 'husband']), ['wife']);
  assert.deepEqual(run('When HYSTERICAL Girlfriends Take Their Rage Way Too Far', ['wife', 'drunk_person']), ['girlfriend', 'drunk_person']);
  assert.deepEqual(run('When NARCISSISTIC Ex Wives Think Their Husbands Still Belong to Them', ['ex_partner', 'wife']), ['ex_partner']);
  assert.deepEqual(run('When Dumb Customers Refuse to Pay Taxi Fares', ['customer']), ['customer']);
});

test('in rescue titles the offender is named after "from"', () => {
  const { classifier } = loadClassifier();
  assert.equal(classifier.titleOffender('Cops Rescue Boyfriends From The Most Psycho Girlfriends'), 'girlfriend');
  assert.equal(classifier.titleOffender('When Cops Save Boyfriends From Psycho Ex-Girlfriends'), 'ex_partner');
  assert.equal(classifier.titleOffender('When Psycho Wives Think Beating Husbands Is Totally Normal'), 'wife');
});
