import test from 'node:test';
import assert from 'node:assert/strict';
import { dueUpdateDay } from '../src/lib/dailySchedule.ts';

test('daily schedule starts at 03:00 UTC+7 and catches up later that day', () => {
  assert.equal(dueUpdateDay(new Date('2026-10-19T19:59:59Z')), null);
  assert.equal(dueUpdateDay(new Date('2026-10-19T20:00:00Z')), '2026-10-20');
  assert.equal(dueUpdateDay(new Date('2026-10-20T12:00:00Z')), '2026-10-20');
  assert.equal(dueUpdateDay(new Date('2026-10-20T17:00:00Z')), null);
  assert.equal(dueUpdateDay(new Date('2026-12-31T20:00:00Z')), '2027-01-01');
});
