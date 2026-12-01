import { TOPIC_CATEGORIES, TOPIC_TAGS, type TopicCategory } from "./taxonomy";

// qwen2.5 (3b and 7b) kept tagging girlfriends as wives and inventing drugs; qwen3.5:9b
// follows the rules below and answers in ~4 s per video on a 12 GB GPU (thinking off).
export const TOPIC_MODEL = process.env.TOPIC_OLLAMA_MODEL || "qwen3.5:9b";
export const OLLAMA_URL = (process.env.OLLAMA_BASE_URL || process.env.OLLAMA_HOST || "http://localhost:11434").replace(/\/$/, "");

const FIELDS: Record<TopicCategory, string> = { LOCATION: "locations", SUBJECT: "subjects", CONFLICT: "conflicts" };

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

export function tagList(category: TopicCategory) {
  return TOPIC_TAGS[category].map(tag => `- ${tag.key}: ${tag.hint}`).join("\n");
}

export function buildTopicPrompt(input: { title: string; text: string; source: "CAPTION" | "TITLE" }) {
  return `You label YouTube videos for a content-research database (neutral archival indexing of already-published videos).
Pick tags ONLY from the allowed lists, most important first. Use an empty list when nothing clearly applies.

RULES
1. The TITLE is the main source of truth. The ${input.source === "CAPTION" ? "transcript is only the first minutes of a long compilation" : "description is short"}, so use it to confirm details, never to override the title.
2. subjects = WHO the offender is (the person causing the trouble, usually the plural noun in the title:
   "Dumb Customers", "Karens", "Psycho Wives", "VIP Passengers"). Never the victim, never the police.
   - "Karens" / entitled behaviour -> karen_entitled
   - customers or guests of a restaurant, salon, shop, hotel, club, casino, cinema or theme park -> customer
     (a family or a group of friends who eat and leave without paying are still customer)
   - airport, plane, bus, train or taxi riders -> passenger
   - fired or former workers -> former_employee; current workers -> employee
   - "wives" -> wife, "husbands" -> husband, "girlfriends" -> girlfriend, "boyfriends" -> boyfriend,
     "ex" / "ex-girlfriends" / "ex-wives" -> ex_partner. Use the exact word: never wife for a girlfriend.
   - add drunk_person only when being drunk is central to the story.
   Pick the 1-2 tags that best describe the offender.
3. conflicts: tag only what the title or text explicitly shows happening.
   - drugs ONLY if drugs are explicitly named (drugs, cocaine, meth, weed, pills, overdose) AND found, used or sold. Otherwise never.
   - dui ONLY if drunk driving, a sobriety test or driving under the influence is explicitly described.
   - not paying for food, a service (nails, hair, tattoo), a taxi fare, a hotel or any bill -> dine_and_dash,
     NOT theft_shoplifting. theft_shoplifting is only for taking goods or property.
   - An officer asking "have you been drinking or taking anything?" is NOT drugs and NOT dui; a passing mention of a park is NOT park.
4. Police appear in most videos: never add a subject or conflict just because police are involved.
5. Usually 1-2 tags per category; a third only when clearly central. Never guess beyond the text.

First write "story": one short sentence saying where the main events happen, who the offender is, who the victim is and what happens. Then pick tags that match that sentence.

locations (max 3) — where the main events happen:
${tagList("LOCATION")}

subjects (max 2) — who the offender is:
${tagList("SUBJECT")}

conflicts (max 3) — the main conflict / action of the story:
${tagList("CONFLICT")}

Video title: ${input.title}
${input.source === "CAPTION" ? "Transcript (first minutes only)" : "Description"}:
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

// Tags the model likes to invent: each is kept only when its words really appear in the title or
// text, `min` times or more (a single booking-room sign saying "weapons or drugs" is not a drug case).
const EVIDENCE: Partial<Record<TopicCategory, Record<string, { words: RegExp; min: number }>>> = {
  SUBJECT: {
    wife: { words: /\b(wife|wives)/gi, min: 1 },
    husband: { words: /\bhusband/gi, min: 1 },
    girlfriend: { words: /\b(girlfriend|gf|fiancee)/gi, min: 1 },
    boyfriend: { words: /\b(boyfriend|bf|fiance)\b/gi, min: 1 },
    ex_partner: { words: /\b(ex|ex-\w+|exes|former (wife|husband|girlfriend|boyfriend))\b/gi, min: 1 },
    drunk_person: { words: /\b(drunk|intoxicated|wasted|under the influence|been drinking|too much to drink)/gi, min: 2 },
  },
  CONFLICT: {
    drugs: { words: /\b(drugs?|cocaine|meth|heroin|fentanyl|weed|marijuana|pills|overdos)/gi, min: 2 },
    dui: { words: /\b(dui|dwi|drunk|sobriety|intoxicated|under the influence|breathalyzer)/gi, min: 2 },
    dine_and_dash: { words: /\b(pay|paid|bill|check|tab|dine and dash|dash)/gi, min: 2 },
  },
};

// Partner/spouse subjects as they are written in titles ("Ex Wives" is one ex_partner, not a wife).
const PARTNER_WORDS: [string, RegExp][] = [
  ["ex_partner", /\b(ex|ex-\w+|exes)\b(\s+(wives|wife|husbands?|girlfriends?|boyfriends?))?/i],
  ["wife", /\b(wife|wives)\b/i],
  ["husband", /\bhusbands?\b/i],
  ["girlfriend", /\bgirlfriends?\b/i],
  ["boyfriend", /\bboyfriends?\b/i],
];

/** In "Wives Snap Over Husbands" the offender is the partner named first; the later one is the victim. */
export function titleOffender(title: string) {
  // "Cops Rescue Boyfriends From Psycho Girlfriends": the victim comes first, the offender after "from".
  const rescue = /\b(save[sd]?|rescue[sd]?|protect(s|ed)?|defend(s|ed)?)\b.*?\bfrom\b/i.exec(title);
  const offset = rescue ? rescue.index + rescue[0].length : 0;
  const scope = title.slice(offset);
  let first: { tag: string; at: number } | null = null;
  for (const [tag, words] of PARTNER_WORDS) {
    const match = words.exec(scope);
    if (match && (!first || match.index < first.at)) first = { tag, at: match.index };
  }
  return first?.tag ?? null;
}

// `relaxed` needs a single mention: thumbnail tagging only has the title and the model's own scene description.
export function dropUnsupportedTags(tags: TopicTags, input: { title: string; text: string }, { relaxed = false } = {}): TopicTags {
  const haystack = `${input.title}\n${input.text}`;
  const mentions = (words: RegExp) => haystack.match(words)?.length ?? 0;
  const offender = titleOffender(input.title);
  return Object.fromEntries(Object.entries(tags).map(([category, list]) => {
    const rules = EVIDENCE[category as TopicCategory] ?? {};
    let kept = list.filter(tag => !rules[tag] || mentions(rules[tag].words) >= (relaxed ? 1 : rules[tag].min));
    // When the title names a partner, that partner is the only partner-type subject.
    if (category === "SUBJECT" && offender) {
      kept = kept.filter(tag => !PARTNER_WORDS.some(([partner]) => partner === tag) || tag === offender);
      if (!kept.includes(offender)) kept = [offender, ...kept].slice(0, 2);
    }
    return [category, kept];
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
        // Reasoning mode multiplies the time per video and is not needed for picking tags.
        think: false,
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
    return dropUnsupportedTags(normalizeTopicTags(JSON.parse(body.message?.content || "{}")), input);
  } catch {
    throw new Error("AI trả kết quả không phải JSON hợp lệ.");
  }
}
