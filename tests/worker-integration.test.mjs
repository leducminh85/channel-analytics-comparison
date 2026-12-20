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
    const own = new Client({ connectionString: testUrl.toString() });
    await own.connect(); await own.query('CREATE EXTENSION IF NOT EXISTS vector'); await own.end();
    const setup = spawnSync(process.execPath, [path.resolve('node_modules/prisma/build/index.js'), 'db', 'push'], { env: process.env, encoding: 'utf8', windowsHide: true });
    assert.equal(setup.status, 0, setup.stderr);
    prisma = require('../.worker/lib/prisma.js').default;
    const { enqueueUpdates, WORKER_LOCK } = require('../.worker/lib/updateQueue.js');
    let { nextUpdateTask, processUpdateTask, finishJobIfReady } = require('../.worker/lib/updateProcessor.js');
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
    youtube.fetchVideoPage = async (_id, token) => ({ playlistId: 'uploads', nextPageToken: token ? '' : 'page2', videos: [{ id: token ? 'video-b' : 'video-a', title: 'Video', description: '', durationSeconds: 300, viewCount: 42n, syncedAt: new Date() }] });
    await processUpdateTask(task);
    assert.equal((await prisma.updateTask.findFirstOrThrow()).pageToken, 'page2');
    // Reload processor: it must resume from the persisted checkpoint, not page one.
    delete require.cache[require.resolve('../.worker/lib/updateProcessor.js')];
    ({ processUpdateTask, finishJobIfReady } = require('../.worker/lib/updateProcessor.js'));
    await processUpdateTask(await prisma.updateTask.findFirstOrThrow());
    assert.equal(await prisma.channelVideo.count(), 2);
    assert.equal((await prisma.updateTask.findFirstOrThrow()).stage, 'METRICS');
    // Breakout scores are computed locally in one step; two videos are too few to score.
    await processUpdateTask(await prisma.updateTask.findFirstOrThrow());
    assert.equal((await prisma.updateTask.findFirstOrThrow()).status, 'COMPLETED');
    assert.equal(await prisma.channelVideo.count({ where: { metricsUpdatedAt: { not: null }, outlierScore: null } }), 2);
    await finishJobIfReady(jobId);
    assert.equal((await prisma.updateJob.findUniqueOrThrow({ where: { id: jobId } })).status, 'COMPLETED');
    assert.equal((await enqueueUpdates('DAILY', undefined, '2026-10-19')).jobId, jobId);
    // A channel someone just added goes ahead of a running daily job, videos before stats.
    await prisma.channel.createMany({ data: ['b', 'c'].map(x => ({ id: 'channel-' + x, channel_id: 'youtube-' + x, channel_url: 'https://youtube.com/channel/youtube-' + x, title: x })) });
    const daily = await enqueueUpdates('DAILY', undefined, '2026-10-22');
    await prisma.channel.create({ data: { id: 'channel-new', channel_id: 'youtube-new', channel_url: 'https://youtube.com/channel/youtube-new', title: 'New' } });
    assert.equal((await enqueueUpdates('ADD', ['channel-new'])).jobId, daily.jobId);
    youtube.fetchVideoPage = async (_id, token) => ({ playlistId: 'uploads', nextPageToken: token ? '' : 'page2', videos: [{ id: token ? 'new-b' : 'new-a', title: 'Video', description: '', durationSeconds: 300, viewCount: 1n, syncedAt: new Date() }] });
    for (const stage of ['VIDEOS', 'VIDEOS', 'METRICS', 'LAST_STATS']) {
      const next = await nextUpdateTask();
      assert.equal(next.channelId, 'channel-new');
      assert.equal(next.stage, stage);
      if (stage !== 'LAST_STATS') await processUpdateTask(next);
    }
    assert.ok((await prisma.channelVideoSync.findUniqueOrThrow({ where: { channelId: 'channel-new' } })).completedAt);
    await prisma.channel.update({ where: { id: 'channel-new' }, data: { youtubeUpdatedAt: new Date(), vidiqUpdatedAt: new Date() } });
    await processUpdateTask(await nextUpdateTask());
    assert.equal((await prisma.updateTask.findFirstOrThrow({ where: { channelId: 'channel-new' } })).status, 'COMPLETED');
    assert.notEqual((await nextUpdateTask()).channelId, 'channel-new');
    // A job stuck on long retries does not hold back the next day's job.
    await prisma.updateTask.updateMany({ where: { jobId: daily.jobId }, data: { availableAt: new Date(Date.now() + 3600000) } });
    const following = await enqueueUpdates('DAILY', undefined, '2026-10-23');
    assert.equal((await nextUpdateTask()).jobId, following.jobId);
    // A changed title drops the stored embedding so the video is read again; an unchanged one keeps it.
    await prisma.updateJob.deleteMany();
    const vec = '[' + Array(1024).fill(0.03125).join(',') + ']';
    for (const id of ['new-a', 'new-b']) await prisma.$executeRaw`INSERT INTO video_embeddings ("videoId", model, vec) VALUES (${id}, 'x', ${vec}::halfvec)`;
    await enqueueUpdates('VIDEO', ['channel-new'], undefined, true);
    youtube.fetchVideoPage = async () => ({ playlistId: 'uploads', nextPageToken: '', videos: [['new-a', 'New title'], ['new-b', 'Video']].map(([id, title]) => ({ id, title, description: '', durationSeconds: 300, viewCount: 9n, syncedAt: new Date() })) });
    await processUpdateTask(await nextUpdateTask());
    assert.deepEqual((await prisma.videoEmbedding.findMany({ select: { videoId: true } })).map(x => x.videoId), ['new-b']);
    await prisma.updateJob.deleteMany();
    // During the VidIQ gap the worker fetches video lists; stats wait, and take the first turn after it.
    await enqueueUpdates('DAILY', undefined, '2026-10-24');
    await prisma.updateTask.updateMany({ where: { channelId: 'channel-c' }, data: { stage: 'VIDEOS', statsComplete: true, updatedAt: new Date() } });
    const gap = until => prisma.apiCooldown.upsert({ where: { key: 'vidiq-global-request' }, create: { key: 'vidiq-global-request', until }, update: { until } });
    await gap(new Date(Date.now() + 30000));
    assert.equal((await nextUpdateTask()).channelId, 'channel-c');
    await gap(new Date(0));
    assert.equal((await nextUpdateTask()).stage, 'STATS');
    // YouTube and VidIQ run at the same time; one failing keeps the other's numbers, and only it is retried.
    const channelApi = require('../.worker/lib/services/youtube.js'), vidiqApi = require('../.worker/lib/services/vidiq.js');
    const real = [channelApi.getChannelStats, vidiqApi.getVidiqStats];
    const calls = [];
    const slow = async (name, result) => { calls.push(name); await new Promise(resolve => setTimeout(resolve, 400)); if (result instanceof Error) throw result; return result; };
    channelApi.getChannelStats = () => slow('youtube', { title: 'B2', logo_url: null, subscriberCount: 5, videoCount: 1, viewCount: 9 });
    vidiqApi.getVidiqStats = () => slow('vidiq', new Error('down'));
    const taskB = () => prisma.updateTask.findFirstOrThrow({ where: { channelId: 'channel-b' } });
    let began = Date.now();
    await processUpdateTask(await taskB());
    assert.ok(Date.now() - began < 750, `Took ${Date.now() - began}ms`);
    let b = await prisma.channel.findUniqueOrThrow({ where: { id: 'channel-b' } });
    assert.equal(b.subscriberCount, 5);
    assert.equal(b.lastUpdateStatus, 'VIDIQ_FAILED');
    assert.equal((await taskB()).statsComplete, false);
    vidiqApi.getVidiqStats = () => slow('vidiq', { views30Days: 7, dailyStats: [], monthlyStats: [] });
    await processUpdateTask(await taskB());
    assert.deepEqual(calls, ['youtube', 'vidiq', 'vidiq']);
    b = await prisma.channel.findUniqueOrThrow({ where: { id: 'channel-b' } });
    assert.equal(Number(b.views30Days), 7);
    assert.equal(b.lastUpdateStatus, 'SUCCESS');
    assert.equal((await taskB()).stage, 'VIDEOS');
    [channelApi.getChannelStats, vidiqApi.getVidiqStats] = real;
    await prisma.updateJob.deleteMany();
    // Links added by a user: kept in order, one bad link does not stop the rest, and "@b" is not "@bb".
    const { queueChannelImports, importNextChannel } = require('../.worker/lib/channelImport.js');
    const user = await prisma.user.create({ data: { email: 'a@example.test' } });
    const group = await prisma.compareGroup.create({ data: { name: 'g', userId: user.id } });
    await prisma.channel.create({ data: { id: 'bb', channel_id: 'UCbb', channel_url: 'https://www.youtube.com/@Bb', title: 'bb' } });
    const realGet = youtube.youtubeGet, asked = [];
    youtube.youtubeGet = async (_resource, params) => {
      asked.push(params.forHandle);
      if (params.forHandle === '@down') throw new Error('network');
      return params.forHandle.toLowerCase() === '@b' ? { items: [{ id: 'UCb', snippet: { title: 'b', thumbnails: {} }, statistics: { viewCount: '3' } }] } : {};
    };
    const imports = async () => (await prisma.channelImport.findMany({ orderBy: { createdAt: 'asc' } })).map(x => `${x.url.split('/').pop()} ${x.status}`);
    assert.equal(await queueChannelImports(group.id, ['youtube.com/@b', 'https://m.youtube.com/@B?x=1', 'https://example.com/@x', '@x', 'https://www.youtube.com/@missing/videos', 'youtube.com/@down', 'youtube.com/@bb']), 4);
    while (await importNextChannel());
    assert.deepEqual(await imports(), ['@B DONE', '@missing FAILED', '@down FAILED', '@bb DONE']);
    assert.deepEqual(asked, ['@B', '@missing', '@down']);
    youtube.youtubeGet = realGet;
    assert.equal(await prisma.groupChannel.count({ where: { groupId: group.id } }), 2);
    await queueChannelImports(group.id, ['youtube.com/@bb']);
    while (await importNextChannel());
    assert.deepEqual(await imports(), ['@bb EXISTS']);
    // A saved channel with its videos is linked without reading them all again.
    await prisma.updateTask.deleteMany();
    await prisma.groupChannel.deleteMany({ where: { channelId: 'bb' } });
    await prisma.channelVideoSync.create({ data: { channelId: 'bb', status: 'COMPLETED', completedAt: new Date() } });
    await queueChannelImports(group.id, ['youtube.com/@bb']);
    while (await importNextChannel());
    assert.deepEqual(await imports(), ['@bb DONE']);
    assert.equal(await prisma.updateTask.count(), 0);
    await queueChannelImports(group.id, ['youtube.com/@one']);
    await prisma.compareGroup.delete({ where: { id: group.id } });
    assert.equal(await importNextChannel(), false);
    await prisma.updateJob.deleteMany();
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
