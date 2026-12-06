import prisma from "../prisma";
import { MIN_VIDEO_DURATION_SECONDS } from "../services/youtubeVideos";
import { CHANNEL_CATEGORIES, CRIME_CATEGORIES } from "./taxonomy";
import { CRIME_KEYWORDS, ollamaChat, type TopicFamily } from "./classifier";

// A channel's Main Category, decided once from its 20 most-viewed long titles.
// The AI alone called many real bodycam channels "Drama / Story" (their titles read like stories),
// so a channel whose titles are 30 %+ police/crime words joins the crime family too (244 / 296 channels in the test).
const TITLES = 20;
const DRAMA_CRIME_SHARE = 30;

export type ChannelCategory = { category: string; family: TopicFamily };

function prompt(name: string, titles: string[]) {
  return `Classify this YouTube channel into ONE category from its most-viewed video titles.

Categories:
${CHANNEL_CATEGORIES.map(category => `- ${category.key}: ${category.hint}`).join("\n")}

Hints:
- Bodycam channels often use dramatic titles ("When Corrupt Cops Realize They've Been Caught", "Karen Gets Arrested"). If most titles are about police, arrests, suspects or people getting caught, it is "Police / Bodycam".
- Judge by the MAJORITY of titles.

Channel: ${name}
Top titles:
${titles.map((title, index) => `${index + 1}. ${title}`).join("\n")}

Answer JSON only: {"category": "<one category name>", "reason": "<max 15 words>"}`;
}

export async function detectChannelCategory(channelId: string): Promise<ChannelCategory> {
  const channel = await prisma.channel.findUniqueOrThrow({ where: { id: channelId }, select: { title: true } });
  const titles = (await prisma.channelVideo.findMany({
    where: { channelId, durationSeconds: { gt: MIN_VIDEO_DURATION_SECONDS } },
    orderBy: [{ viewCount: "desc" }, { id: "asc" }],
    take: TITLES,
    select: { title: true },
  })).map(video => video.title);
  let category = "Police / Bodycam";
  if (titles.length >= 3) {
    const content = await ollamaChat({
      format: { type: "object", properties: { category: { type: "string", enum: CHANNEL_CATEGORIES.map(item => item.key) }, reason: { type: "string" } }, required: ["category", "reason"] },
      options: { temperature: 0, num_ctx: 8192, num_predict: 120 },
      messages: [{ role: "user", content: prompt(channel.title.trim(), titles) }],
    });
    let picked: string | undefined;
    try { picked = (JSON.parse(content) as { category?: string }).category; } catch { picked = undefined; }
    if (picked && CHANNEL_CATEGORIES.some(item => item.key === picked)) category = picked;
  }
  const crimeShare = titles.length ? 100 * titles.filter(title => CRIME_KEYWORDS.test(title)).length / titles.length : 100;
  const family: TopicFamily = CRIME_CATEGORIES.has(category) || (category === "Drama / Story" && crimeShare >= DRAMA_CRIME_SHARE) ? "CRIME" : "OTHER";
  // Story-titled bodycam channels are bodycam for tagging purposes.
  if (family === "CRIME" && !CRIME_CATEGORIES.has(category)) category = "Police / Bodycam";
  await prisma.channel.update({ where: { id: channelId }, data: { topicCategory: category, topicFamily: family, topicCategoryAt: new Date() } });
  return { category, family };
}

/** The stored category, detected now when the channel has none yet. */
export async function channelCategory(channelId: string): Promise<ChannelCategory & { title: string }> {
  const channel = await prisma.channel.findUniqueOrThrow({ where: { id: channelId }, select: { title: true, topicCategory: true, topicFamily: true } });
  if (channel.topicCategory && channel.topicFamily) {
    return { title: channel.title.trim(), category: channel.topicCategory, family: channel.topicFamily === "OTHER" ? "OTHER" : "CRIME" };
  }
  return { title: channel.title.trim(), ...await detectChannelCategory(channelId) };
}
