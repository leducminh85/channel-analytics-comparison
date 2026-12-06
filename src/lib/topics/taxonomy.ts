import { TAG_LABELS_VI } from "./labelsVi";
import { ALL_CHARACTERS, ALL_TOPICS, BEHAVIORS, OTHER_ANGLES, type VocabEntry } from "./vocabulary";

// Five tag dimensions per video (English, as in the analyst prompt):
// CATEGORY (decided per channel), TOPIC, CHARACTER, BEHAVIOR and ANGLE, each picked from a fixed list
// (vocabulary.ts; crime channels have their own topic, character and angle lists) so videos can be counted.
// Tags are stored as their English text; the same text means the same tag in statistics.

export type TopicCategory = "CATEGORY" | "TOPIC" | "CHARACTER" | "BEHAVIOR" | "ANGLE";

export type TopicTagDef = { key: string; label: string; hint: string };
const def = (entry: VocabEntry): TopicTagDef => ({ key: entry.key, label: entry.key, hint: entry.hint });

export const TOPIC_CATEGORIES: { key: TopicCategory; label: string; max: number }[] = [
  { key: "CATEGORY", label: "Thể loại", max: 1 },
  { key: "TOPIC", label: "Chủ đề chính", max: 1 },
  { key: "CHARACTER", label: "Nhân vật chính", max: 2 },
  { key: "BEHAVIOR", label: "Hành vi", max: 2 },
  { key: "ANGLE", label: "Góc câu chuyện", max: 2 },
];

/** Channel Main Category. "Police / Bodycam" and "True Crime Story" channels form the crime family. */
export const CHANNEL_CATEGORIES: TopicTagDef[] = [
  { key: "Police / Bodycam", label: "Police / Bodycam", hint: "Real police footage: bodycam, dashcam, interrogations, arrests, 911 calls, court, crime-on-camera compilations" },
  { key: "True Crime Story", label: "True Crime Story", hint: "Narrated true-crime cases and documentaries about real murders, missing people, serial killers" },
  { key: "Drama / Story", label: "Drama / Story", hint: "Scripted or AI-made fiction: humiliation then reveal, revenge, romance, family drama, fantasy stories" },
  { key: "Fight / Sports", label: "Fight / Sports", hint: "Fights, martial arts, combat sports, road rage or bikers fighting back" },
  { key: "Animation / What If", label: "Animation / What If", hint: "Animated \"What if you…\", \"Your life as…\", superpower or hypothetical stories" },
  { key: "Education / Explainer", label: "Education / Explainer", hint: "Science, space, history, nature, technology, facts and comparisons" },
  { key: "Advice / Self-Help", label: "Advice / Self-Help", hint: "Parenting, psychology, safety tips, motivation, habits" },
  { key: "Other Content", label: "Other Content", hint: "None of the above" },
];
export const CRIME_CATEGORIES = new Set(["Police / Bodycam", "True Crime Story"]);

/** Story Angle for crime channels: how the main character acts out the story. The crime itself is the Primary Topic,
 *  so there is no "Shoplifts" or "Kills Someone" here (those only repeated the topic). */
export const STORY_ANGLES: TopicTagDef[] = ([
  ["Refuses to Leave", "will not leave a plane, store, hotel, bar, home, property or workplace when told to"],
  ["Refuses Police Orders", "ignores or argues with police instructions: will not exit the car, give ID, sign a ticket, take a test"],
  ["Resists Arrest", "physically fights or blocks being handcuffed, put in the car or taken to jail"],
  ["Flees From Police", "runs, drives off or leads a chase"],
  ["Attacks Police", "hits, kicks, spits on, bites, rams or shoots at officers"],
  ["Taunts Police", "dares, insults, lectures or threatens officers without attacking them"],
  ["Acts Above the Law", "thinks rules do not apply to them: \"do you know who I am\", fake legal status, demands special treatment"],
  ["Causes a Scene", "public meltdown, screaming, harassing staff or customers, trashing a place"],
  ["Refuses to Pay", "dine and dash, will not pay a bill, a ride, a room or a ticket"],
  ["Attacks or Threatens Someone", "punches, stabs, threatens or pulls a weapon on someone who is not police"],
  ["Lies to Police", "false story, plays innocent, gives a fake name, blames someone else"],
  ["Hides a Crime", "hides evidence, a body, a kidnapped person or what they did, until police find out"],
  ["Makes False Accusations", "falsely accuses police or others of racism, assault or theft"],
  ["Gets Caught in a Trap", "walks into a police sting or decoy, caught on their own camera, caught red-handed"],
  ["Discovers a Shocking Crime", "the story is someone finding out: a parent learns their child is a killer, a body is found"],
] as const).map(([key, hint]) => ({ key, label: key, hint }));
/** Offered to the AI but never stored: it says nothing for statistics. */
export const OTHER_ANGLE = "Other";

/** Built-in tags per dimension: the model picks only from these (see vocabulary.ts). */
export const TOPIC_TAGS: Record<TopicCategory, TopicTagDef[]> = {
  CATEGORY: CHANNEL_CATEGORIES,
  TOPIC: ALL_TOPICS.map(def),
  CHARACTER: ALL_CHARACTERS.map(def),
  BEHAVIOR: BEHAVIORS.map(def),
  ANGLE: [...STORY_ANGLES, ...OTHER_ANGLES.map(def)],
};

/** Tags are stored in English and shown in Vietnamese (labelsVi.ts); admins may rename them (topic_tag_overrides). */
export function topicTagLabel(tag: string) {
  return TAG_LABELS_VI[tag] ?? tag;
}

export function topicLabel(_category: string, tag: string) {
  return topicTagLabel(tag);
}

export function isTopicCategory(value: unknown): value is TopicCategory {
  return TOPIC_CATEGORIES.some(category => category.key === value);
}

// Tags an admin deleted (topic_tag_overrides): the AI is no longer offered them and never writes them.
// Set by the worker from the database (see tagOverrides.ts); empty means every tag is in use.
const disabledTags = new Set<string>();

export function setDisabledTopicTags(tags: Iterable<string>) {
  disabledTags.clear();
  for (const tag of tags) disabledTags.add(tag);
}

export function isTopicTagEnabled(tag: string) {
  return !disabledTags.has(tag);
}

/** The built-in tags of a dimension the AI may pick right now. */
export function activeTopicTags(category: TopicCategory) {
  return TOPIC_TAGS[category].filter(tag => !disabledTags.has(tag.key));
}
