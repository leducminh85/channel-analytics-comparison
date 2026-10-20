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
import { normalizeVideoMetrics, publicationRange } from '../src/lib/videoFilters.ts';

test('metrics match IDs, preserve null and reject invalid or unsolicited scores', () => {
  const result = normalizeVideoMetrics({ data: [
    { video_id: 'red', breakout_score: 10 },
    { video_id: 'blue', breakout_score: 2.65 },
    { video_id: 'boundary', breakout_score: 2 },
    { video_id: 'empty', breakout_score: null },
    { video_id: 'bad', breakout_score: '8' },
    { video_id: 'negative', breakout_score: -1 },
    { video_id: 'infinite', breakout_score: Infinity },
    { video_id: 'outsider', breakout_score: 20 },
  ] }, ['red', 'blue', 'boundary', 'empty', 'bad', 'negative', 'infinite', 'missing']);
  assert.deepEqual([...result], [['red', 10], ['blue', 2.65], ['boundary', 2], ['empty', null]]);
  assert.throws(() => normalizeVideoMetrics({}, ['red']));
});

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

test('metrics tries remaining tokens after 403 and sends only long video IDs', async () => {
  const names = ['VIDIQ_BEARER_TOKEN', 'VIDIQ_BEARER_TOKEN2', 'VIDIQ_BEARER_TOKEN3', 'VIDIQ_BEARER_TOKEN4', 'VIDIQ_BEARER_TOKEN5', 'VIDIQ_BEARER_TOKEN6'];
  const previous = names.map(name => process.env[name]);
  names.forEach((name, index) => { if (index < 3) process.env[name] = `test-${index}`; else delete process.env[name]; });
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.vidiq.com/youtube/videos/metrics');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { longVideos: ['test-video'], shortVideos: [] });
    attempts++;
    return attempts < 3 ? new Response('', { status: 403 }) : Response.json({ data: [{ video_id: 'test-video', breakout_score: 10 }] });
  };
  try {
    const { getVidiqVideoMetrics } = loadVidiq();
    assert.deepEqual(await getVidiqVideoMetrics(['test-video']), { data: [{ video_id: 'test-video', breakout_score: 10 }] });
    assert.equal(attempts, 3);
    await assert.rejects(() => getVidiqVideoMetrics(Array(31).fill('video')));
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
  }
});

test('Retry-After is restored after restart and metrics cooldown does not block stats', async () => {
  const names = ['VIDIQ_BEARER_TOKEN', 'VIDIQ_BEARER_TOKEN2', 'VIDIQ_BEARER_TOKEN3', 'VIDIQ_BEARER_TOKEN4', 'VIDIQ_BEARER_TOKEN5', 'VIDIQ_BEARER_TOKEN6'];
  const previous = names.map(n => process.env[n]);
  names.forEach((n,i) => { if (i === 0) process.env[n] = 'retry-test'; else delete process.env[n]; });
  const originalFetch = globalThis.fetch;
  try {
    const mod = loadVidiq();
    let metricsCalls = 0, statsCalls = 0;
    globalThis.fetch = async url => {
      if (String(url).includes('/videos/metrics')) {
        metricsCalls++;
        return new Response('', { status: 429, headers: { 'retry-after': '3600' } });
      }
      statsCalls++;
      return Response.json([{ id: 'test', stats: [
        { recorded_at: '2026-10-17T00:00:00Z', subscribers: 10, views: 100, videos: 2 },
        { recorded_at: '2026-10-18T00:00:00Z', subscribers: 12, views: 200, videos: 2 },
      ] }]);
    };
    await assert.rejects(() => mod.getVidiqVideoMetrics(['test']), e => e.retryAfterMs > 3590000);
    const rows = mod.vidiqCooldowns();
    assert.equal(rows.length, 1);
    const restarted = loadVidiq();
    restarted.restoreVidiqCooldowns(rows);
    await assert.rejects(() => restarted.getVidiqVideoMetrics(['test']), e => e.retryAfterMs > 3590000);
    assert.equal(metricsCalls, 1);
    await restarted.getVidiqStats('test');
    assert.equal(statsCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((n,i) => { if (previous[i] === undefined) delete process.env[n]; else process.env[n] = previous[i]; });
  }
});
