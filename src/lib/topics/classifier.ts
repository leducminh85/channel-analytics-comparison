import { TOPIC_CATEGORIES, TOPIC_TAGS, type TopicCategory } from "./taxonomy";

// Deep-searching uses qwen2.5:7b for long summaries; tagging only needs short structured
// output, so a 3B model is plenty and several times faster.
export const TOPIC_MODEL = process.env.TOPIC_OLLAMA_MODEL || "qwen2.5:3b";
const OLLAMA_URL = (process.env.OLLAMA_BASE_URL || process.env.OLLAMA_HOST || "http://localhost:11434").replace(/\/$/, "");

const FIELDS: Record<TopicCategory, string> = { LOCATION: "locations", RELATIONSHIP: "relationships", CONFLICT: "conflicts" };

export type TopicTags = Record<TopicCategory, string[]>;

export class OllamaUnavailableError extends Error {}

function schema() {
  const properties = Object.fromEntries(TOPIC_CATEGORIES.map(category => [FIELDS[category.key], {
    type: "array", maxItems: category.max, items: { type: "string", enum: TOPIC_TAGS[category.key].map(tag => tag.key) },
  }]));
  // A one-sentence story summary first grounds the small model before it picks tags
  // (without it qwen2.5:3b tends to pick whatever tag is listed first).
  return { type: "object", properties: { story: { type: "string" }, ...properties }, required: ["story", ...Object.values(FIELDS)] };
}

function tagList(category: TopicCategory) {
  return TOPIC_TAGS[category].map(tag => `- ${tag.key}: ${tag.hint}`).join("\n");
}

export function buildTopicPrompt(input: { title: string; text: string; source: "CAPTION" | "TITLE" }) {
  return `You label YouTube videos for a content-research database (neutral archival indexing of already-published videos).
Pick tags ONLY from the allowed lists, most important first. The title states the main theme; the text adds detail.
Usually 1-2 tags per category; add a third only when it is clearly central. Use an empty list when nothing clearly applies.
A tag must describe something that actually HAPPENS in the video, not something merely asked about or mentioned
(e.g. an officer asking "have you been drinking or taking drugs?" is NOT drugs; a passing mention of a park is NOT park).
Police officers appear in most videos: never tag a relationship just because police are involved.
A family/romantic relationship tag requires the text to state it (e.g. "my wife", "her boyfriend").
Never guess beyond the text.
First write "story": one short sentence saying where the main events happen, who is involved and what they do. Then pick tags that match that sentence.

locations (max 3) — where the main events happen:
${tagList("LOCATION")}

relationships (max 3) — who is involved and how they relate to each other:
${tagList("RELATIONSHIP")}

conflicts (max 3) — the main conflict / action of the story:
${tagList("CONFLICT")}

Video title: ${input.title}
${input.source === "CAPTION" ? "Transcript (first part)" : "Description"}:
${input.text}`;
}

export function normalizeTopicTags(raw: unknown): TopicTags {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(TOPIC_CATEGORIES.map(category => {
    const allowed = new Set(TOPIC_TAGS[category.key].map(tag => tag.key));
    const list = Array.isArray(value[FIELDS[category.key]]) ? value[FIELDS[category.key]] as unknown[] : [];
    const picked = [...new Set(list.filter((tag): tag is string => typeof tag === "string" && allowed.has(tag)))];
    return [category.key, picked.slice(0, category.max)];
  })) as TopicTags;
}

export async function classifyTopics(input: { title: string; text: string; source: "CAPTION" | "TITLE" }): Promise<TopicTags> {
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        model: TOPIC_MODEL,
        stream: false,
        format: schema(),
        keep_alive: "30m",
        messages: [{ role: "user", content: buildTopicPrompt(input) }],
        options: { temperature: 0.1, num_ctx: 8192, num_predict: 300 },
      }),
    });
  } catch (error) {
    throw new OllamaUnavailableError(`Không kết nối được Ollama tại ${OLLAMA_URL}: ${(error as Error).message}`);
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    if (response.status === 404) throw new OllamaUnavailableError(`Ollama chưa có model ${TOPIC_MODEL}. Chạy: ollama pull ${TOPIC_MODEL}`);
    throw new Error(`Ollama lỗi ${response.status}: ${detail}`);
  }
  const body = await response.json() as { message?: { content?: string } };
  try {
    return normalizeTopicTags(JSON.parse(body.message?.content || "{}"));
  } catch {
    throw new Error("AI trả kết quả không phải JSON hợp lệ.");
  }
}
