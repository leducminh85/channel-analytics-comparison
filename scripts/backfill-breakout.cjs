/* eslint-disable @typescript-eslint/no-require-imports */
// One-off: compute in-house breakout scores for every stored channel. Run after `npm run build:worker`.
require('@next/env').loadEnvConfig(process.cwd());
const prisma = require('../.worker/lib/prisma.js').default;
const { refreshChannelBreakoutScores } = require('../.worker/lib/breakoutScore.js');

(async () => {
  const channels = await prisma.channel.findMany({ select: { id: true } });
  let videos = 0;
  for (const channel of channels) videos += await refreshChannelBreakoutScores(prisma, channel.id);
  console.log(`Scored ${videos} long videos across ${channels.length} channels`);
  await prisma.$disconnect();
})().catch(error => { console.error(error); process.exit(1); });
