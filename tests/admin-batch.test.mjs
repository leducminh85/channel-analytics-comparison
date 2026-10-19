import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

for (const scheduled of [false, true]) {
test(`bulk sync is sequential and isolates failures (scheduled=${scheduled})`, async () => {
  const now = new Date();
  const channels = ['a', 'b', 'c'].map(id => ({ id, youtubeUpdatedAt: now, vidiqUpdatedAt: now, updatedAt: now }));
  const callbacks = [], calls = [];
  let active = 0, peak = 0;
  const mocks = {
    '@/lib/prisma': { default: { channel: { findMany: async () => channels } } },
    'next-auth': { getServerSession: async () => { assert.equal(scheduled, false); return { user: { role: 'ADMIN' } }; } },
    'next/cache': { revalidatePath() { assert.equal(scheduled, false); } },
    'next/server': { after: callback => callbacks.push(callback) },
    '@/lib/services/videoSync': { scheduleVideoSync: async (id, background) => {
      assert.equal(background, false);
      calls.push(id); active++; peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5)); active--;
      if (id === 'b') throw new Error('database unavailable');
    } },
  };
  const output = ts.transpileModule(fs.readFileSync('src/lib/channelOperations.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, require: name => mocks[name] || {}, process, Date, Intl, console: { error() {} }, setTimeout });
  const result = scheduled ? await exports.runAllChannelUpdates(true) : await exports.updateAllAdminChannels();
  assert.equal(result.skipped, 3);
  assert.equal(callbacks.length, scheduled ? 0 : 1);
  if (!scheduled) {
    assert.equal(calls.length, 0);
    await callbacks[0]();
  }
  assert.deepEqual(calls, ['a', 'b', 'c']);
  assert.equal(peak, 1);
});

}
