import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadBackfill() {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync('src/lib/topics/thumbnailBackfill.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const stub = name => name === './taxonomy' ? { TOPIC_CATEGORIES: [], TOPIC_TAGS: {} } : name === './classifier' ? { tagList: () => '' } : { default: {} };
  vm.runInNewContext(code, { exports, require: stub, process, Buffer, Date, Math, Number, Object, Array, Promise, setTimeout });
  return exports;
}

test('the night window wraps past midnight and uses Vietnam time', () => {
  const { inBackfillWindow, vietnamHour } = loadBackfill();
  assert.equal(vietnamHour(new Date('2026-12-01T17:30:00Z')), 0);
  assert.equal(vietnamHour(new Date('2026-12-01T22:59:00Z')), 5);
  assert.ok(inBackfillWindow(0, 0, 5) && inBackfillWindow(4, 0, 5));
  assert.ok(!inBackfillWindow(5, 0, 5) && !inBackfillWindow(23, 0, 5));
  assert.ok(inBackfillWindow(23, 22, 5) && inBackfillWindow(2, 22, 5) && !inBackfillWindow(12, 22, 5));
  assert.ok(inBackfillWindow(12, 3, 3));
});

test('"run now" overrides a disabled or closed window until it expires', () => {
  const { backfillActive } = loadBackfill();
  const noon = new Date('2026-12-02T05:00:00Z');
  assert.equal(backfillActive({ enabled: true, startHour: 0, endHour: 5, forceUntil: null }, noon), false);
  assert.equal(backfillActive({ enabled: false, startHour: 0, endHour: 5, forceUntil: new Date('2026-12-02T05:10:00Z') }, noon), true);
  assert.equal(backfillActive({ enabled: false, startHour: 0, endHour: 5, forceUntil: new Date('2026-12-02T04:50:00Z') }, noon), false);
});

test('the prompt numbers every title in grid order', () => {
  const { buildThumbnailPrompt } = loadBackfill();
  const prompt = buildThumbnailPrompt([{ id: 'a', title: 'When Dumb Customers Refuse to Pay' }, { id: 'b', title: 'Karens at Airports' }]);
  assert.match(prompt, /grid of numbered thumbnails/);
  assert.match(prompt, /1\. When Dumb Customers Refuse to Pay\n2\. Karens at Airports$/);
});
