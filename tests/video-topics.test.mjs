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
    vm.runInNewContext(code, { exports, process, require: requireFn, Map, Set, Object, Array, JSON, Error, RegExp });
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

test('crimes and offenders named in the title become tags; victims named by the offender do not', () => {
  const { classifier } = loadClassifier();
  const k = title => JSON.parse(JSON.stringify(classifier.titleKeywordTags(title)));
  assert.deepEqual(k('Killer Husband Realizes Wife Is Still Breathing').CONFLICT, ['murder']);
  assert.deepEqual(k('The Moment She Realized She Killed a Pedestrian').CONFLICT, ['fatal_crash']);
  assert.deepEqual(k('Routine Traffic Stop Turns Into Gigantic Drug Bust').CONFLICT, ['drugs']);
  assert.deepEqual(k('Home Depot Thief Tries to Flee with $1,600+ Cart').SUBJECT, ['thief']);
  assert.deepEqual(k('Abusive Woman Punches Publix Employee In Front Of Police'), { LOCATION: [], SUBJECT: [], CONFLICT: ['assault_fight'] });
  assert.deepEqual(k('COPS Give Out-Of-Control TEENS A BRUTAL Reality Check').SUBJECT, ['teen_minor']);
  assert.deepEqual(k('When Dumb Employees Get FIRED and Throw a Tantrum').SUBJECT, ['former_employee']);
  const partners = classifier.titlePartners('Husband Beater Caught Red-Handed, Slapping Husband While Baby Is In The Hospital');
  assert.equal(partners.offender, null);
  assert.ok(partners.victims.has('husband'));
  const merged = classifier.withTitleTags({ LOCATION: ['hospital'], SUBJECT: ['husband'], CONFLICT: ['domestic_violence'] }, 'Husband Beater Caught Red-Handed, Slapping Husband');
  assert.deepEqual(JSON.parse(JSON.stringify(merged)), { LOCATION: ['hospital'], SUBJECT: [], CONFLICT: ['assault_fight', 'domestic_violence'] });
});

test('people named after the act, after his/her or by whoever finds out are victims, not offenders', () => {
  const { classifier } = loadClassifier();
  const k = title => JSON.parse(JSON.stringify(classifier.titleKeywordTags(title)));
  assert.deepEqual(k('Unhinged Daughter Attacks Mom On Bodycam').SUBJECT, ['child']);
  assert.deepEqual(k('2 Sisters Beat Up Boyfriend Over Tax Money').SUBJECT, ['relative']);
  assert.deepEqual(k('Dad Discovers Son-in-Law Just Killed His Pregnant Daughter').SUBJECT, ['relative']);
  assert.deepEqual(k('Mom Had No Idea Her 16-Year-Old Son Is A Killer').SUBJECT.slice(0, 2), ['killer', 'teen_minor']);
  assert.deepEqual(k('“You Can’t Touch Me!” — Entitled Teen Gets Humbled').SUBJECT, ['karen_entitled', 'teen_minor']);
  assert.deepEqual(k('Woman With Child in Car Rams Police Cars').SUBJECT, []);
  assert.ok(classifier.titlePartners('SWAT Raid Pastor Moments After He Executes His Wife').victims.has('wife'));
  assert.ok(classifier.titlePartners('2 Sisters Beat Up Boyfriend Over Tax Money').victims.has('boyfriend'));
  assert.deepEqual(k('SWAT Raid Pastor Moments After He Executes His Wife').CONFLICT, ['murder']);
  assert.deepEqual(k('When Dumb Motel Guests Think They Can\'t Be Kicked Out').CONFLICT, []);
  assert.deepEqual(k('Predator College Student Arrested After Police Find His Hidden Camera'), { LOCATION: [], SUBJECT: ['student'], CONFLICT: ['sexual_offense'] });
  assert.deepEqual(k('Drunk Crash: This Woman Worsens Arrest').CONFLICT, ['dui']);
});

test('titles naming neither an offender nor an act are generic (tagged from the caption)', () => {
  const { classifier } = loadClassifier();
  assert.equal(classifier.isGenericTitle('Camera Captures What No One Was Supposed To See'), true);
  assert.equal(classifier.isGenericTitle('Police Immediately Knew Something Wasn\'t Right'), true);
  assert.equal(classifier.isGenericTitle('Live PD: Top 5 Busts | A&E'), true);
  assert.equal(classifier.isGenericTitle('When Psycho Ex Girlfriends Turn Breakups Into Crime Scenes'), false);
  assert.equal(classifier.isGenericTitle('When Dumb Customers Think Stores Can\'t Say NO to Them'), false);
  assert.equal(classifier.isGenericTitle('Man Tries to Outrun Police Horse'), false);
});

test('tags an admin deleted are never offered to or kept from the AI', () => {
  const { taxonomy, classifier } = loadClassifier();
  taxonomy.setDisabledTopicTags(['drugs', 'karen_entitled']);
  assert.ok(!classifier.tagList('CONFLICT').includes('- drugs:'));
  const tags = JSON.parse(JSON.stringify(classifier.normalizeTopicTags({ conflicts: ['drugs', 'theft_shoplifting'], subjects: ['karen_entitled'] })));
  assert.deepEqual(tags, { LOCATION: [], SUBJECT: [], CONFLICT: ['theft_shoplifting'] });
  const merged = classifier.withTitleTags(tags, 'Entitled Karen Caught With Drugs');
  assert.deepEqual(JSON.parse(JSON.stringify(merged)).SUBJECT, []);
  assert.deepEqual(JSON.parse(JSON.stringify(merged)).CONFLICT, ['theft_shoplifting']);
});
