import { TOPIC_CATEGORIES, activeTopicTags, isTopicTagEnabled, type TopicCategory } from "./taxonomy";

// qwen2.5 (3b and 7b) kept tagging girlfriends as wives and inventing drugs; qwen3.5:9b
// follows the rules below and answers in ~4 s per video on a 12 GB GPU (thinking off).
export const TOPIC_MODEL = process.env.TOPIC_OLLAMA_MODEL || "qwen3.5:9b";
export const OLLAMA_URL = (process.env.OLLAMA_BASE_URL || process.env.OLLAMA_HOST || "http://localhost:11434").replace(/\/$/, "");

const FIELDS: Record<TopicCategory, string> = { LOCATION: "locations", SUBJECT: "subjects", CONFLICT: "conflicts" };

export type TopicTags = Record<TopicCategory, string[]>;

export class OllamaUnavailableError extends Error {}

function schema() {
  const properties = Object.fromEntries(TOPIC_CATEGORIES.map(category => [FIELDS[category.key], {
    type: "array", maxItems: category.max, items: { type: "string", enum: activeTopicTags(category.key).map(tag => tag.key) },
  }]));
  // A one-sentence story summary first grounds the small model before it picks tags
  // (without it qwen2.5:3b tends to pick whatever tag is listed first).
  return { type: "object", properties: { story: { type: "string" }, ...properties }, required: ["story", ...Object.values(FIELDS)] };
}

export function tagList(category: TopicCategory) {
  return activeTopicTags(category).map(tag => `- ${tag.key}: ${tag.hint}`).join("\n");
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
    const allowed = new Set(activeTopicTags(category.key).map(tag => tag.key));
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
    // The model reads police uniforms as "staff"; an employee needs a work word in the title or scene.
    employee: { words: /\b(employees?|workers?|cashiers?|staff|clerks?|managers?|nurses?|waitress|waiters?|bartenders?|fired|uniformed (store|shop))\b/gi, min: 1 },
    // Guessed from a face or a car in the thumbnail unless the place or the word is there.
    passenger: { words: /\b(passengers?|plane|flights?|airports?|airlines?|bus|train|subway|taxi|cab|uber|lyft|rideshare|cruise|travell?ers?|flyers?)\b/gi, min: 1 },
    customer: { words: /\b(customers?|guests?|shoppers?|diners?|stores?|shops?|restaurants?|cafe|bar|hotel|motel|salon|mall|walmart|target|mcdonald'?s|checkout|cashier|counter|ordered|buying|bought|bill)\b/gi, min: 1 },
    teen_minor: { words: /\b(teens?|teenagers?|minors?|juveniles?|high school|kids?|\d+[- ]year[- ]olds?)\b/gi, min: 1 },
    elderly: { words: /\b(elderly|old (man|woman|lady|men|women)|grand(ma|pa|mother|father)s?|seniors?|retire\w*|[6-9]\d[- ]year[- ]olds?)\b/gi, min: 1 },
  },
  CONFLICT: {
    drugs: { words: /\b(drugs?|cocaine|meth|heroin|fentanyl|weed|marijuana|pills|overdos)/gi, min: 2 },
    dui: { words: /\b(dui|dwi|drunk|sobriety|intoxicated|under the influence|breathalyzer)/gi, min: 2 },
    dine_and_dash: { words: /\b(pay|paid|bill|check|tab|dine and dash|dash)/gi, min: 2 },
    // "10 Craziest Moments Caught on Dashcam" is not a fatal crash.
    fatal_crash: { words: /\b(fatal|deadly|killed|kills|died|dies|death|dead)\b/gi, min: 1 },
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

// "Husband Beater", "Wife Killer": the partner named before these words is the victim.
const VICTIM_SUFFIX = /^\s+(beaters?|abusers?|killers?|batterers?|slayers?)\b/i;
// "Executes His Wife", "Woman With Child": a possessive or preposition right before a person names the victim.
const VICTIM_PREFIX = /\b(his|her|their|my|your|with|for|from|of|to|on|at|slaughtered|murdered|dead|missing|injured|kidnapped|pregnant)\s+$/i;
// "Dad Discovers Son-in-Law Just Killed…": whoever discovers or finds out is not the offender.
const DISCOVER_VERB = /\b(discover(s|ed)?|finds?( out)?|found( out)?|learns?|learned|had no idea|walks? in on|catch(es)?)\b/i;
// What the offender does to the victim: people named after the first of these verbs are victims
// ("2 Sisters Beat Up Boyfriend", "Unhinged Daughter Attacks Mom").
const ACTION_VERB = /\b(attack(s|ed|ing)?|punch(es|ed|ing)?|slap(s|ped|ping)?|kick(s|ed|ing)?|beat(s|ing)?|stab(s|bed|bing)?|shoot(s|ing)?|kill(s|ed|ing)?|murder(s|ed|ing)?|execut(es|ed|ing)|abus(es|ed|ing)|assault(s|ed|ing)?|chok(es|ed|ing)|strangl(es|ed|ing)|threaten(s|ed|ing)?|harass(es|ed|ing)?|rob(s|bed|bing)?|scam(s|med|ming)?|ram(s|med|ming)?|spits? on|mistreat\w*|abduct\w*|kidnap\w*|terroriz\w*|bull(y|ies|ied|ying)|confront(s|ed|ing)?|hits?|tases?|tased|sues?|sued)\b/i;

function firstActionAt(title: string) {
  return ACTION_VERB.exec(title)?.index ?? Infinity;
}

/**
 * Partner roles in a title. In "Wives Snap Over Husbands" the partner named first is the offender;
 * in "Cops Rescue Boyfriends From Psycho Girlfriends" the offender comes after "from".
 */
export function titlePartners(title: string) {
  const rescue = /\b(save[sd]?|rescue[sd]?|protect(s|ed)?|defend(s|ed)?)\b.*?\bfrom\b/i.exec(title);
  const offset = rescue ? rescue.index + rescue[0].length : 0;
  const action = rescue ? Infinity : firstActionAt(title);
  const matches = PARTNER_WORDS.flatMap(([tag, words]) => [...title.matchAll(new RegExp(words.source, "gi"))].map(match => ({
    tag, at: match.index, victim: match.index < offset || match.index > action
      || VICTIM_SUFFIX.test(title.slice(match.index + match[0].length)) || VICTIM_PREFIX.test(title.slice(0, match.index)),
  })));
  // "Husband Beater ... Slapping Husband": once a partner is named as the victim, every mention of it is.
  const victims = new Set(matches.filter(match => match.victim).map(match => match.tag));
  let first: { tag: string; at: number } | null = null;
  for (const match of matches) {
    if (!victims.has(match.tag) && (!first || match.at < first.at)) first = match;
  }
  return { offender: first?.tag ?? null, victims };
}

export function titleOffender(title: string) {
  return titlePartners(title).offender;
}

// `relaxed` needs a single mention: thumbnail tagging only has the title and the model's own scene description.
export function dropUnsupportedTags(tags: TopicTags, input: { title: string; text: string }, { relaxed = false } = {}): TopicTags {
  const haystack = `${input.title}\n${input.text}`;
  const mentions = (words: RegExp) => haystack.match(words)?.length ?? 0;
  const { offender, victims } = titlePartners(input.title);
  return Object.fromEntries(Object.entries(tags).map(([category, list]) => {
    const rules = EVIDENCE[category as TopicCategory] ?? {};
    let kept = list.filter(tag => !rules[tag] || mentions(rules[tag].words) >= (relaxed ? 1 : rules[tag].min));
    if (category === "SUBJECT") {
      // A partner the title only names as the victim is never the offender.
      kept = kept.filter(tag => !victims.has(tag) || tag === offender);
      // When the title names a partner as the offender, that partner is the only partner-type subject.
      if (offender) {
        kept = kept.filter(tag => !PARTNER_WORDS.some(([partner]) => partner === tag) || tag === offender);
        if (!kept.includes(offender)) kept = [offender, ...kept].slice(0, 2);
      }
    }
    return [category, kept];
  })) as TopicTags;
}

// Formulaic titles name the crime outright ("Killer", "Drug Bust", "Punches", "Scam"); the model
// still skips some of them, so these are added from the title itself.
const TITLE_CONFLICTS: [string, RegExp][] = [
  ["fatal_crash", /\b(fatal (crash|accident|wreck)|deadly (crash|accident)|killed an? (pedestrian|cyclist|biker)|hit[- ]and[- ]run)\b/i],
  ["murder", /\b(kill(s|ed|er|ers|ing)?|murder\w*|slaughter\w*|homicide|execut(es|ed|ing) (his|her|their))\b/i],
  ["drugs", /\b(drugs?|cocaine|meth|fentanyl|heroin|narcotics?)\b/i],
  ["theft_shoplifting", /\b(steal(s|ing)?|stole|stolen|thief|thieves|shoplift\w*|theft)\b/i],
  ["fraud_scam", /\b(scam\w*|fraud\w*|con artists?|counterfeit|fake (ids?|checks?|money|cash|badges?)|embezzl\w*|impersonat\w*|forg(ed|ery|ing)|got away with \$)/i],
  ["assault_fight", /\b(punch\w*|attack\w*|slap\w*|assault\w*|brawl\w*|beat(s|ing|er|ers)?|kick(s|ed|ing)?(?!\s+(out|off))|headbutt\w*|fist ?fight\w*)\b/i],
  ["shooting_weapon", /\b(guns?|gunpoint|shoot\w*|shot|knife|stab\w*|armed)\b/i],
  ["police_chase", /\b(chase|pursuit|flee(s|ing)?|fled|outrun\w*|runs? from (the )?(cops|police))\b/i],
  ["dui", /\b(dui|dwi|drunk(en)? driv\w*|drunk (crash|wreck))\b/i],
  ["sexual_offense", /\b(predators?|sex offenders?|hidden camera|voyeur\w*|molest\w*|rap(e|ed|ist|ists))\b/i],
  ["arson", /\b(arson\w*|sets? .{0,30}on fire|set fire|burn(s|ed)? down)\b/i],
  ["child_abuse_neglect", /\b(child abuse|(mistreat\w*|neglect\w*|abus(es|ed|ing)|starv\w*) (his|her|their|a|the) (kids?|child(ren)?|bab(y|ies)|sons?|daughters?|toddlers?))\b/i],
  ["kidnapping", /\b(abduct\w*|kidnap\w*)\b/i],
  ["resisting_arrest", /\b(resist(s|ed|ing)? arrest|avoid(s|ed|ing)? arrest|rams? (police|cops?|patrol)|rammed (police|cops?|patrol))\b/i],
  ["dine_and_dash", /\b(dine[- ]and[- ]dash|eat and run|refuse(s|d)? to pay|ignore the bill|skip(s|ped)? the bill)\b/i],
  ["sovereign_citizen", /\bsovereign citizens?\b/i],
  ["hate_racism", /\b(racist\w*|racism|hate crime|racial slurs?)\b/i],
  ["trespassing", /\b(trespass\w*|squatters?|refuse(s|d)? to (leave|vacate))\b/i],
];
// Subjects only count near the start of the title, where the offender is named
// ("Abusive Woman Punches Publix Employee": the employee is the victim).
const TITLE_SUBJECTS: [string, RegExp][] = [
  ["karen_entitled", /\b(karens?|entitled|spoiled|privileged|brat(s|ty)?)\b/i],
  ["thief", /\b(thie(f|ves)|shoplifters?|robbers?|burglars?)\b/i],
  ["scammer", /\b(scammers?|con artists?|fraudsters?)\b/i],
  ["killer", /\b(killers?|murderers?)\b/i],
  ["drug_dealer", /\b(drug dealers?|dealers?|traffickers?|smugglers?)\b/i],
  ["passenger", /\b(passengers?|travell?ers?|flyers?)\b/i],
  ["driver", /\b(drivers?|motorists?|bikers?)\b/i],
  ["former_employee", /\b(fired|ex-employees?|former employees?)\b/i],
  ["employee", /\b(employees?|workers?|cashiers?)\b/i],
  ["customer", /\b(customers?|guests?|shoppers?|diners?|moviegoers?|visitors?)\b/i],
  ["drunk_person", /\b(drunk(en)?|intoxicated|wasted)\b/i],
  ["student", /\b(college students?|students?)\b/i],
  ["teen_minor", /\b(teens?|teenagers?|(1[0-7]|[5-9])[- ]year[- ]olds?)\b/i],
  ["elderly", /\b(elderly|grandmas?|grandpas?|seniors?)\b/i],
  ["parent", /\b(moms?|mothers?|dads?|fathers?|parents?|step(mom|dad|mother|father)s?)\b/i],
  ["child", /\b(sons?|daughters?|step(son|daughter)s?|child(ren)?)\b(?!-in-law)/i],
  ["neighbor", /\bneighbou?rs?\b/i],
  ["tenant", /\b(squatters?|tenants?)\b/i],
  ["relative", /\b(\w+-in-laws?|sisters?|brothers?|cousins?|aunts?|uncles?|nephews?|nieces?)\b/i],
];
const SUBJECT_WORDS = 4;
// "Her 16-Year-Old Son Is A Killer": the words before "is a killer" name the offender.
const PREDICATE = /\b(is|was|are|were)\s+(an?\s+|the\s+)?(\w+\s+)?(killers?|murderers?|thie(f|ves)|scammers?|predators?|drug dealers?)\b/i;

/** The part of the title that names the offender, and whether possessives there still count. */
function offenderWindow(title: string) {
  const predicate = PREDICATE.exec(title);
  if (predicate) {
    const before = title.slice(0, predicate.index).trim().split(/\s+/).slice(-3).join(" ");
    return { text: `${before} ${predicate[0]}`, strict: false };
  }
  // Skip a leading quote ("“You Can't Touch Me!” — Entitled Teen…"), "When", "Cops Give", "Police Rescue"...
  const lead = title
    .replace(/^\s*["“'][^"”]*["”]\s*[—–:,|-]*\s*/, "")
    .replace(/^\s*(when\s+)?((cops|police|officers?|deputies|troopers?)\s+\w+\s+)?/i, "")
    .replace(new RegExp(`^(\\S+\\s+){0,2}?${DISCOVER_VERB.source}\\s+`, "i"), "");
  const cut = firstActionAt(lead);
  return { text: lead.slice(0, cut === Infinity ? undefined : cut).split(/\s+/).slice(0, SUBJECT_WORDS).join(" "), strict: true };
}

/** Tags stated in the title itself, offender candidates first. */
export function titleKeywordTags(title: string): TopicTags {
  const conflicts: string[] = [];
  for (const [tag, words] of TITLE_CONFLICTS) {
    if (tag === "murder" && conflicts.includes("fatal_crash")) continue;
    if (words.test(title)) conflicts.push(tag);
  }
  const head = offenderWindow(title);
  const subjects = TITLE_SUBJECTS.filter(([, words]) => [...head.text.matchAll(new RegExp(words.source, "gi"))]
    .some(match => !head.strict || !VICTIM_PREFIX.test(head.text.slice(0, match.index)))).map(([tag]) => tag);
  // "Fired Employees" are former employees, not current ones.
  const subject = subjects.includes("former_employee") ? subjects.filter(tag => tag !== "employee") : subjects;
  return { LOCATION: [], SUBJECT: subject, CONFLICT: conflicts };
}

/**
 * A title that names neither an offender nor an act ("Camera Captures What No One Was Supposed To See",
 * "Police Immediately Knew Something Wasn't Right"): thumbnails say little about these, the caption does.
 */
export function isGenericTitle(title: string) {
  const tags = titleKeywordTags(title);
  return !tags.SUBJECT.length && !tags.CONFLICT.length && !titlePartners(title).offender;
}

/** Title-stated tags first, then the model's, capped per category. */
export function withTitleTags(tags: TopicTags, title: string): TopicTags {
  const fromTitle = titleKeywordTags(title);
  const victims = new Set(titlePartners(title).victims);
  // A subject word the title only uses after the offender ("...Punches Publix Employee") names the victim.
  for (const [tag, words] of TITLE_SUBJECTS) if (words.test(title) && !fromTitle.SUBJECT.includes(tag)) victims.add(tag);
  return Object.fromEntries(TOPIC_CATEGORIES.map(category => {
    let merged = [...new Set([...fromTitle[category.key], ...tags[category.key]])].filter(isTopicTagEnabled);
    if (category.key === "SUBJECT") merged = merged.filter(tag => !victims.has(tag));
    // A deadly crash is not a murder.
    if (category.key === "CONFLICT" && merged.includes("fatal_crash")) merged = merged.filter(tag => tag !== "murder");
    return [category.key, merged.slice(0, category.max)];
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
    return withTitleTags(dropUnsupportedTags(normalizeTopicTags(JSON.parse(body.message?.content || "{}")), input), input.title);
  } catch {
    throw new Error("AI trả kết quả không phải JSON hợp lệ.");
  }
}
