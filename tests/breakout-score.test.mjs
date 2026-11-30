import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBreakoutScores } from '../src/lib/breakoutScore.ts';

const now = new Date('2026-11-30T00:00:00Z');
const daysAgo = days => new Date(now.getTime() - days * 86400000);

test('scores views against the median of nearby videos from the same channel', () => {
  const videos = Array.from({ length: 12 }, (_, i) => ({ id: `v${i}`, views: 1000, publishedAt: daysAgo(100 - i * 7) }));
  videos[5].views = 5000;
  const scores = computeBreakoutScores(videos, now);
  assert.equal(scores.get('v5'), 5);
  assert.equal(scores.get('v0'), 1);
});

test('leaves too-new, undated and sparse channels unscored', () => {
  const sparse = computeBreakoutScores([1, 2, 3].map(i => ({ id: `s${i}`, views: 100, publishedAt: daysAgo(30 * i) })), now);
  assert.deepEqual([...sparse.values()], [null, null, null]);
  const videos = Array.from({ length: 8 }, (_, i) => ({ id: `v${i}`, views: 100, publishedAt: daysAgo(20 + i) }));
  videos.push({ id: 'fresh', views: 9000, publishedAt: daysAgo(1) }, { id: 'undated', views: 9000, publishedAt: null });
  const scores = computeBreakoutScores(videos, now);
  assert.equal(scores.get('fresh'), null);
  assert.equal(scores.get('undated'), null);
  assert.equal(scores.get('v0'), 1);
});
