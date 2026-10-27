import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
const require = createRequire(import.meta.url);

// Opt-in: creates and removes its own isolated database, never modifies app data.
test('durable queue: concurrent enqueue, checkpoints, retry, restart and global lock', { skip: process.env.WORKER_INTEGRATION_TEST !== '1', timeout: 120000 }, async () => {
  require('@next/env').loadEnvConfig(process.cwd());
  const { Client } = require('pg');
  let url = process.env.DATABASE_URL;
  if (url.startsWith('prisma+postgres:')) url = JSON.parse(Buffer.from(new URL(url).searchParams.get('api_key'), 'base64')).databaseUrl;
  const admin = new Client({ connectionString: url });
  await admin.connect();
  const name = 'worker_test_' + crypto.randomBytes(6).toString('hex');
  const originalUrl = process.env.DATABASE_URL;
  let prisma, contender;
  await admin.query(`CREATE DATABASE "${name}"`);
  try {
    const testUrl = new URL(url); testUrl.pathname = '/' + name;
    process.env.DATABASE_URL = testUrl.toString();
    const setup = spawnSync(process.execPath, [path.resolve('node_modules/prisma/build/index.js'), 'db', 'push'], { env: process.env, encoding: 'utf8', windowsHide: true });
    assert.equal(setup.status, 0, setup.stderr);
    prisma = require('../.worker/lib/prisma.js').default;
    const { enqueueUpdates, WORKER_LOCK } = require('../.worker/lib/updateQueue.js');
    let { processUpdateTask, finishJobIfReady } = require('../.worker/lib/updateProcessor.js');
    await prisma.channel.create({ data: { id: 'channel-a', channel_id: 'youtube-a', channel_url: 'https://youtube.com/channel/youtube-a', title: 'Test', youtubeUpdatedAt: new Date(), vidiqUpdatedAt: new Date() } });
    const batches = await Promise.all(Array.from({ length: 6 }, (_,i) => enqueueUpdates(i % 2 ? 'MANUAL' : 'DAILY', undefined, i % 2 ? undefined : '2026-10-19')));
    assert.equal(new Set(batches.map(x => x.jobId)).size, 1);
    assert.equal(await prisma.updateTask.count(), 1);
    const nextDay = await enqueueUpdates('DAILY', undefined, '2026-10-20');
    assert.notEqual(nextDay.jobId, batches[0].jobId);
    assert.equal((await enqueueUpdates('DAILY', undefined, '2026-10-20')).jobId, nextDay.jobId);
    assert.equal(await prisma.updateTask.count({ where: { jobId: nextDay.jobId, statsComplete: false, status: 'QUEUED' } }), 1);
    assert.equal((await enqueueUpdates('MANUAL')).jobId, batches[0].jobId);
    // Keep processor checks below scoped to the first batch.
    await prisma.updateJob.delete({ where: { id: nextDay.jobId } });
    const jobId = batches[0].jobId;
    let task = await prisma.updateTask.findFirstOrThrow();
    await processUpdateTask(task);
    task = await prisma.updateTask.findFirstOrThrow();
    assert.equal(task.stage, 'VIDEOS');
    const laterDay = await enqueueUpdates('DAILY', undefined, '2026-10-21');
    assert.notEqual(laterDay.jobId, jobId);
    assert.equal((await prisma.updateTask.findFirstOrThrow({ where: { jobId: laterDay.jobId } })).statsComplete, false);
    await prisma.updateJob.delete({ where: { id: laterDay.jobId } });
    const youtube = require('../.worker/lib/services/youtubeVideos.js');
    const vidiq = require('../.worker/lib/services/vidiq.js');
    youtube.fetchVideoPage = async (_id, token) => ({ playlistId: 'uploads', nextPageToken: token ? '' : 'page2', videos: [{ id: token ? 'video-b' : 'video-a', title: 'Video', description: '', durationSeconds: 300, viewCount: 42n, syncedAt: new Date() }] });
    await processUpdateTask(task);
    assert.equal((await prisma.updateTask.findFirstOrThrow()).pageToken, 'page2');
    // Reload processor: it must resume from the persisted checkpoint, not page one.
    delete require.cache[require.resolve('../.worker/lib/updateProcessor.js')];
    ({ processUpdateTask, finishJobIfReady } = require('../.worker/lib/updateProcessor.js'));
    await processUpdateTask(await prisma.updateTask.findFirstOrThrow());
    assert.equal(await prisma.channelVideo.count(), 2);
    assert.equal((await prisma.updateTask.findFirstOrThrow()).stage, 'METRICS');
    vidiq.getVidiqVideoMetrics = async () => { throw new vidiq.VidiqRetryError(3600000); };
    const before = Date.now();
    await processUpdateTask(await prisma.updateTask.findFirstOrThrow());
    task = await prisma.updateTask.findFirstOrThrow();
    assert.equal(task.status, 'QUEUED');
    assert.equal(task.metricCursor, '');
    assert.ok(task.availableAt.getTime() >= before + 3600000);
    vidiq.getVidiqVideoMetrics = async ids => ({ data: ids.map(video_id => ({ video_id, breakout_score: 3 })) });
    await processUpdateTask(task);
    task = await prisma.updateTask.findFirstOrThrow();
    assert.equal(task.metricCursor, 'video-b');
    await processUpdateTask(task);
    await finishJobIfReady(jobId);
    assert.equal((await prisma.updateJob.findUniqueOrThrow({ where: { id: jobId } })).status, 'COMPLETED');
    assert.equal((await enqueueUpdates('DAILY', undefined, '2026-10-19')).jobId, jobId);
    // Independent transport instances share the database gate across endpoints.
    const originalFetch = globalThis.fetch;
    const transportPath = require.resolve('../.worker/lib/services/vidiqRateLimit.js');
    const firstTransport = require(transportPath);
    delete require.cache[transportPath];
    const secondTransport = require(transportPath);
    const starts = [];
    globalThis.fetch = async () => { starts.push(Date.now()); return new Response('{}', { status: 403 }); };
    try {
      await Promise.all([
        firstTransport.vidiqFetch('https://api.vidiq.com/youtube/videos/metrics', {}),
        secondTransport.vidiqFetch('https://api.vidiq.com/youtube/channels/public/stats', {}),
      ]);
      assert.equal(starts.length, 2);
      assert.ok(starts[1] - starts[0] >= 30000, `Gap was ${starts[1] - starts[0]}ms`);
      const deadline = await prisma.apiCooldown.findUniqueOrThrow({ where: { key: 'vidiq-global-request' } });
      assert.ok(deadline.until.getTime() >= starts[1] + 29000);
    } finally { globalThis.fetch = originalFetch; }
    // Idle transport pools close their test database connections.
    await new Promise(resolve => setTimeout(resolve, 1500));
    // PostgreSQL session lock rejects a second owner, then releases on disconnect.
    const owner = new Client({ connectionString: testUrl.toString() });
    contender = new Client({ connectionString: testUrl.toString() });
    await owner.connect(); await contender.connect();
    assert.equal((await owner.query('SELECT pg_try_advisory_lock($1) AS ok', [WORKER_LOCK])).rows[0].ok, true);
    assert.equal((await contender.query('SELECT pg_try_advisory_lock($1) AS ok', [WORKER_LOCK])).rows[0].ok, false);
    await owner.end();
    assert.equal((await contender.query('SELECT pg_try_advisory_lock($1) AS ok', [WORKER_LOCK])).rows[0].ok, true);
  } finally {
    if (contender) await contender.end();
    if (prisma) await prisma.$disconnect();
    process.env.DATABASE_URL = originalUrl;
    await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    await admin.end();
  }
});
