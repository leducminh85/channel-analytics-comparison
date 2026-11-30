import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function loadVidiq() {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync('src/lib/services/vidiq.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, process, console, URL, Date, Error, Response,
    require: name => { assert.equal(name, './vidiqRateLimit'); return { vidiqFetch: (...args) => globalThis.fetch(...args) }; },
  });
  return exports;
}
import test from 'node:test';
import assert from 'node:assert/strict';
import { publicationRange } from '../src/lib/videoFilters.ts';

test('inclusive GMT+7 dates include full end day and allow one-sided ranges', () => {
  const range = publicationRange('2026-10-09', '2026-10-09');
  assert.equal(range.gte.toISOString(), '2026-10-08T17:00:00.000Z');
  assert.equal(range.lt.toISOString(), '2026-10-09T17:00:00.000Z');
  assert.deepEqual(publicationRange(), {});
  assert.equal(publicationRange('2026-10-09').lt, undefined);
  assert.equal(publicationRange(undefined, '2026-10-09').gte, undefined);
  assert.throws(() => publicationRange('2026-02-30'));
  assert.throws(() => publicationRange('invalid'));
  assert.throws(() => publicationRange('2026-10-10', '2026-10-09'));
});

test('Retry-After on stats is restored after restart', async () => {
  const names = ['VIDIQ_BEARER_TOKEN', 'VIDIQ_BEARER_TOKEN2', 'VIDIQ_BEARER_TOKEN3', 'VIDIQ_BEARER_TOKEN4', 'VIDIQ_BEARER_TOKEN5', 'VIDIQ_BEARER_TOKEN6'];
  const previous = names.map(n => process.env[n]);
  names.forEach((n,i) => { if (i === 0) process.env[n] = 'retry-test'; else delete process.env[n]; });
  const originalFetch = globalThis.fetch;
  try {
    const mod = loadVidiq();
    let calls = 0;
    globalThis.fetch = async () => { calls++; return new Response('', { status: 429, headers: { 'retry-after': '3600' } }); };
    await assert.rejects(() => mod.getVidiqStats('test'), e => e.retryAfterMs > 3590000);
    const rows = mod.vidiqCooldowns();
    assert.equal(rows.length, 1);
    const restarted = loadVidiq();
    restarted.restoreVidiqCooldowns(rows);
    await assert.rejects(() => restarted.getVidiqStats('test'), e => e.retryAfterMs > 3590000);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((n,i) => { if (previous[i] === undefined) delete process.env[n]; else process.env[n] = previous[i]; });
  }
});
