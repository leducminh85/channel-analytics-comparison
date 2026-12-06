import { CRIME_CATEGORIES, OTHER_ANGLE, STORY_ANGLES, TOPIC_CATEGORIES, isTopicTagEnabled, type TopicCategory } from "./taxonomy";
import { BEHAVIORS, NONE_VALUE, OTHER_ANGLES, dropImplied, vocabularyFor, type VocabEntry } from "./vocabulary";

// qwen3.5:9b with thinking off answers in ~2 s per video (title + thumbnail + caption excerpt) on a 12 GB GPU.
// Measured on 6 test sets (tester report, Dec 2026): the 9B model copies examples, invents names and
// mixes up similar list values, so every answer is checked by the code below.
export const TOPIC_MODEL = process.env.TOPIC_OLLAMA_MODEL || "qwen3.5:9b";
export const OLLAMA_URL = (process.env.OLLAMA_BASE_URL || process.env.OLLAMA_HOST || "http://localhost:11434").replace(/\/$/, "");

export type TopicTags = Record<TopicCategory, string[]>;
export type TopicFamily = "CRIME" | "OTHER";
export type VideoInput = {
  title: string;
  channel: string;
  category: string;
  family: TopicFamily;
  caption?: string | null;
  image?: Buffer | null;
};
export type VideoTopics = { tags: TopicTags; detail: string };

export class OllamaUnavailableError extends Error {}

/** Titles about police or crime: decides the crime family next to the AI's channel category. */
export const CRIME_KEYWORDS = /\b(cops?|police|officers?|deputy|deputies|sheriff|troopers?|arrest(ed|s)?|cuffed|jail(ed)?|prison|busted|caught|suspects?|criminals?|felon|warrant|911|bodycam|body cam|dashcam|interrogat\w*|detectives?|fbi|swat|karens?|killers?|murder\w*|kill(s|ed)?|shoplift\w*|steal\w*|stole|thie(f|ves)|robber\w*|dui|drunk|court(room)?|judge|sentenced|scam\w*|fraud|predator)\b/i;

// Words that name a role, not a person (for isGenericTitle: a title with none of them says little).
const ROLE_LIST = "ex|wife|wives|husband|girlfriend|boyfriend|partner|spouse|lover|mistress|karen|teen|kid|child|children|bab(y|ies)|mom|dad|mother|father|son|daughter|sister|brother|parent|famil(y|ies)|couple|guest|suspect|thief|thieves|cop|police|victim|neighbou?r|nurse|inmate|pilot|juvenile|minor|gang|group|friend|grandma|grandpa|senior|elderly|homeless|nanny|celebrity|influencer|cheat|vigilante|fan|mob|crowd|patient|coach|athlete|animal|dog|cat|bear|shark|people|person|crew|staff|employee|student|tenant|resident|official|deput(y|ies)|sheriff|detective|agent|soldier|stranger|bull(y|ies)|bride|groom|teacher|doctor|principal|boss|ceo|heir|king|queen|prince|princess|alien|robot|zombie|monster|human|you|thug|creep|psycho|maniac|addict|junkie|bigot|pervert|witness|hero|guard|twin|duo|trio|pair|team|host|priest|pastor|nun|cult|ghost|demon|troll|punk|brat|chef|maid|clown|captain|marine|vet|veteran|predator|attendant|passenger|customer|diner|shopper|motorist|cyclist|biker|tourist|visitor|squatter|toddler|infant|youth|adult|stepdad|stepmom|law|unknown";
const ROLE_WORD = new RegExp(`^(\\w*(er|or|ist|ian|ant|ent|man|men|woman|women|boy|girl|guy|lady|ladies)s?|(${ROLE_LIST})(s|es)?)$`, "i");
// Common words that end like a role but name nobody (for isGenericTitle).
const NOT_ROLE = /^(never|ever|other|after|over|under|later|better|whatever|forever|together|another|either|neither|rather|whether|before|first|most|almost|recent|moment|silent|current|different|important|instant|giant|water|power|order|matter|number|paper|weather|corner|color|horror|error|mirror|door|floor|terror|pent|went|sent|spent|meant|want|cant|wont|dont)$/i;

// Titles that state the act outright: the code picks the Story Angle, the model only fills in the rest.
const TITLE_ANGLES: [string, RegExp][] = [
  ["Refuses to Pay", /\b(dine[- ]and[- ]dash|dash(es|ed)? (out|on the bill)|refuse(s|d)? to pay|without paying|(don'?t|doesn'?t|do not|does not) (have|want) to pay|skip(s|ped)? the bill|won'?t pay)\b/i],
  ["Refuses to Leave", /\b(refuse(s|d)? to (leave|vacate|check out|get off|exit)|won'?t leave|can'?t be kicked out|refuse(s|d)? to move)\b/i],
  ["Resists Arrest", /\bresist(s|ed|ing)? arrest\b/i],
  ["Flees From Police", /\b(flee(s|ing)?|fled|outrun\w*|runs? from (the )?(cops|police))\b/i],
  ["Acts Above the Law", /\b(above the law|do you know who i am)\b/i],
];

export function titleAngles(title: string) {
  return TITLE_ANGLES.filter(([, pattern]) => pattern.test(title)).map(([angle]) => angle);
}

// Titles that name the crime: used when the model gives no topic, and to fix store theft the model calls fraud.
const SHOPLIFT = /\b(shoplift\w*|self[- ]checkout|steal(s|ing)? (from|at) (a |the )?(store|stores|walmart|target|mall|shop)|walk(s|ed)? out with (stolen|unpaid))\b/i;
const TITLE_TOPICS: [string, RegExp][] = [
  ["Shoplifting", SHOPLIFT],
  ["DUI Stop", /\b(dui|dwi|drunk(en)? driv\w*|driving (drunk|high|impaired))\b/i],
  ["Predator Sting", /\b(predators?|lure(s|d)? (a )?(child|teen|minor))\b/i],
  ["Sovereign Citizen Stop", /\bsovereign citizens?\b/i],
  ["Fraud and Scam", /\b(scam\w*|fraud\w*|fake (checks?|money|cash)|con artists?|counterfeit|embezzl\w*)\b/i],
  ["Ex-Partner Harassment", /\b(ex|exes|ex-\w+)\b.*\b(stalk\w*|obsess\w*|can'?t accept|won'?t accept|won'?t let go)\b/i],
];

function crimeTopic(title: string, fromModel: string | undefined) {
  if (SHOPLIFT.test(title) && (!fromModel || ["Fraud and Scam", "Store Incident", "Employee Theft", "Police Encounter"].includes(fromModel))) return "Shoplifting";
  return fromModel ?? TITLE_TOPICS.find(([, pattern]) => pattern.test(title))?.[0];
}

const strings = (value: unknown) => (Array.isArray(value) ? value : value ? [value] : [])
  .filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean);
const unique = (list: string[]) => list.filter((item, index) => list.indexOf(item) === index);

/** The values the model may pick for one video, admin-deleted tags left out. */
function choices(category: string) {
  const vocab = vocabularyFor(category);
  const active = (list: VocabEntry[]) => list.filter(item => isTopicTagEnabled(item.key));
  return {
    crime: vocab.crime,
    topics: active(vocab.topics),
    characters: active(vocab.characters),
    behaviors: active(BEHAVIORS),
    angles: active(vocab.crime ? STORY_ANGLES : OTHER_ANGLES),
  };
}

/** Code checks on the model's answer: only listed values, the title decides obvious crime angles. */
export function cleanVideoTopics(raw: unknown, input: VideoInput): VideoTopics {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const max = Object.fromEntries(TOPIC_CATEGORIES.map(category => [category.key, category.max])) as Record<TopicCategory, number>;
  const allowed = choices(input.category);
  const pick = (field: unknown, list: VocabEntry[], limit: number) => {
    const keys = new Set(list.map(item => item.key));
    return unique(strings(field).filter(item => item !== NONE_VALUE && keys.has(item))).slice(0, limit);
  };

  let angle = pick(value.story_angle, allowed.angles, 2);
  let topic = pick(value.primary_topic, allowed.topics, max.TOPIC);
  if (allowed.crime) {
    angle = unique([...titleAngles(input.title).filter(isTopicTagEnabled), ...angle]);
    const fixed = crimeTopic(input.title, topic[0]);
    topic = fixed && isTopicTagEnabled(fixed) ? [fixed] : [];
  }

  // Tags that only repeat another tag of the video are dropped before the caps.
  const kept = dropImplied([
    ...topic.map(tag => ({ category: "TOPIC", tag })),
    ...pick(value.main_character, allowed.characters, 3).map(tag => ({ category: "CHARACTER", tag })),
    ...pick(value.main_behavior, allowed.behaviors, 4).map(tag => ({ category: "BEHAVIOR", tag })),
    ...angle.map(tag => ({ category: "ANGLE", tag })),
  ]);
  const of = (category: TopicCategory) => kept.filter(item => item.category === category).map(item => item.tag).slice(0, max[category]);

  return {
    tags: {
      CATEGORY: [input.category],
      TOPIC: of("TOPIC"),
      CHARACTER: of("CHARACTER"),
      BEHAVIOR: of("BEHAVIOR"),
      ANGLE: of("ANGLE"),
    },
    detail: typeof value.angle_detail === "string" ? value.angle_detail.trim().slice(0, 200) : "",
  };
}

const listing = (list: VocabEntry[]) => list.map(item => `   * ${item.key}${item.hint ? `: ${item.hint}` : ""}`).join("\n");

export function buildVideoSystemPrompt(category: string) {
  const { crime, topics, characters, behaviors, angles } = choices(category);
  return `ROLE
You are a professional YouTube Content Analyst specializing in video classification, niche research, and content performance analysis.
OBJECTIVE
Analyze each YouTube video and tag it from FIXED LISTS, so videos can later be grouped by topic, character, behavior and story pattern and compared by views. Every value must be copied exactly from its list; use "${NONE_VALUE}" when nothing fits.
CLASSIFICATION FRAMEWORK
1. Main Category - already decided for the whole channel and given with the video. Do not output it.
2. Primary Topic - the ONE ${crime ? "incident type" : "subject"} the video is about. Pick the most specific value:
${listing(topics)}
3. Main Character - ${crime
    ? `WHO the person behind the incident is (the offender, the wrongdoer) - their identity, not their crime (the crime is the Primary Topic). Titles often describe what the POLICE did ("Cops Rescue Boyfriends From Psycho Ex-Girlfriends"): the main character is still the wrongdoer (Ex-Partner), never the officers or the victim. Prefer the role the title names (Passenger, Driver, Customer, Ex-Partner, Teenager) over Man. Pick 1, or 2 only when two wrongdoers are equally central; [] when nobody did wrong:`
    : `who or what the video is mainly about. Pick 1, or 2 only when two are equally central; [] when there is none (pure facts):`}
${listing(characters)}
4. Main Behavior - at most 2 traits that STAND OUT in how the main character${crime ? " (not the police, not the victim)" : ""} acts. Do not tag what every such video has (most suspects lie and argue); tag a trait only when the video is about it. [] if nothing stands out or no one acts (explainers, advice):
${listing(behaviors)}
5. Story Angle - ${crime ? "what the MAIN CHARACTER does that makes the video interesting" : "the story pattern or hook that makes the video interesting"}. Pick 1-2, the most specific first:
${listing([...angles, { key: OTHER_ANGLE, hint: crime ? "none of the above fits, or there is no conflict (rescue, accident, positive story)" : "none of the above fits" }])}
   Also write "angle_detail": one short phrase (3-8 words) describing what actually happens in THIS video.
CLASSIFICATION RULES
1. Use the title, thumbnail and transcript; the transcript wins when they disagree. Never invent details.
2. Every tag must add something: never repeat in one field what another already says (Primary Topic "Predator Sting" needs no "Predatory" behavior; "Fortnite" needs no "Gamer").
3. Main Behavior is HOW the person acts; Story Angle is WHAT happens.
4. Prioritize accuracy over the number of tags; fewer, sharper tags are better.
OUTPUT
You receive ONE video at a time. Answer JSON only:
{"primary_topic": "...", "main_character": ["..."], "main_behavior": ["..."], "story_angle": ["..."], "angle_detail": "..."}`;
}

function videoSchema(category: string) {
  const { topics, characters, behaviors, angles } = choices(category);
  const oneOf = (list: VocabEntry[]) => ({ type: "string", enum: [...list.map(item => item.key), NONE_VALUE] });
  return {
    type: "object",
    properties: {
      primary_topic: oneOf(topics),
      main_character: { type: "array", items: oneOf(characters) },
      main_behavior: { type: "array", items: oneOf(behaviors) },
      story_angle: { type: "array", items: oneOf(angles) },
      angle_detail: { type: "string" },
    },
    required: ["primary_topic", "main_character", "main_behavior", "story_angle", "angle_detail"],
  };
}

const CAPTION_CHARS = 2000;

export async function ollamaChat(body: Record<string, unknown>): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(180000),
      // Reasoning mode multiplies the time per video and is not needed for picking tags.
      body: JSON.stringify({ model: TOPIC_MODEL, stream: false, think: false, keep_alive: "30m", ...body }),
    });
  } catch (error) {
    throw new OllamaUnavailableError(`Không kết nối được Ollama tại ${OLLAMA_URL}: ${(error as Error).message}`);
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    if (response.status === 404) throw new OllamaUnavailableError(`Ollama chưa có model ${TOPIC_MODEL}. Chạy: ollama pull ${TOPIC_MODEL}`);
    throw new Error(`Ollama lỗi ${response.status}: ${detail}`);
  }
  const parsed = await response.json() as { message?: { content?: string } };
  return parsed.message?.content || "{}";
}

/** One video per call: title, thumbnail and (when stored) the start of its transcript. */
export async function classifyVideo(input: VideoInput): Promise<VideoTopics> {
  const caption = input.caption ? input.caption.slice(0, CAPTION_CHARS) : null;
  const user = `Channel: ${input.channel}
Main Category (channel): ${input.category}
Video Title: ${input.title}
${caption ? `Transcript excerpt:\n${caption}` : "Transcript: not available"}`;
  const content = await ollamaChat({
    format: videoSchema(input.category),
    options: { temperature: 0.1, num_ctx: 12288, num_predict: 300 },
    messages: [
      { role: "system", content: buildVideoSystemPrompt(input.category) },
      { role: "user", content: user, ...(input.image ? { images: [input.image.toString("base64")] } : {}) },
    ],
  });
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new Error("AI trả kết quả không phải JSON hợp lệ.");
  }
  return cleanVideoTopics(raw, { ...input, caption });
}

/** Crime-family title that names neither a person nor an act: the caption says more than the thumbnail. */
export function isGenericTitle(title: string) {
  const words = title.split(/[\s-]+/).map(word => word.replace(/[^\w]/g, "")).filter(Boolean);
  return !CRIME_KEYWORDS.test(title) && !words.some(word => ROLE_WORD.test(word) && !NOT_ROLE.test(word));
}

// Narrower than CRIME_KEYWORDS ("Killer Whale", "Caught on Camera" are not police videos).
const POLICE_TITLE = /\b(cops?|police|officers?|deputy|deputies|sheriff|troopers?|arrest(ed|s|ing)?|bodycam|body cam|dashcam|911|interrogat\w*|detectives?|fbi|swat|shoplift\w*|dui|karens?)\b/i;

/** The Main Category used for one video: crime-like titles in a non-crime channel still get the bodycam prompt. */
export function videoCategory(channel: { category: string; family: TopicFamily }, title: string): { category: string; family: TopicFamily } {
  if (channel.family === "OTHER" && POLICE_TITLE.test(title)) return { category: "Police / Bodycam", family: "CRIME" };
  return { category: channel.category, family: CRIME_CATEGORIES.has(channel.category) ? "CRIME" : channel.family };
}
