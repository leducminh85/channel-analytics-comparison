import prisma from "../prisma";
import { EMBED_MODEL, embedTexts } from "../ollama";
import { toSql } from "./vectors";

// Titles are mostly English while owners type topics in Vietnamese, so the name itself is rarely in a title.
// The words used in titles are embedded once each; the ones closest to a topic are its same-meaning words.

/** A term this close to the best one counts too ("husband wife" 0.90 and "couple" 0.88 next to "married couple" 0.92). */
const TERM_MARGIN = 0.05;
/** Longer topics accept phrases a bit further off ("vợ chồng cũ": ex husbands 0.87, ex wife 0.80), but not the bare words. */
const PHRASE_MARGIN = 0.08;
/** Below this the closest word is usually only related ("mẹ chồng" -> mother 0.75). */
const TERM_MIN = 0.77;
/** Single words out of an accepted phrase: wife 0.80 and husband 0.78 from "husband wife" are in, "owner" 0.65 is out. */
const PART_MIN = 0.74;
/** When the topic itself is a title word, only spelling variants and close forms are added (neighbour -> neighbor 0.89). */
const TERM_MIN_KNOWN = 0.88;

/**
 * Some names are too far from any title word as a whole ("công dân chủ quyền" -> "sovereign citizens" 0.71,
 * below "entitled citizens" 0.72) but each half translates well (công dân -> citizen 0.85, chủ quyền -> sovereign
 * 0.65, 2nd). Title phrases made of a translation of each half are then taken, the closest few to the whole name.
 */
const PART_TRANSLATIONS = 3;
const PART_TRANSLATION_MIN = 0.6;
const COMPOSED_MIN = 0.68;

const MIN_TITLES = 5;
const BATCH = 64;

const STOP_WORDS = ("a an the this that these those my your his her its our their i you he she it we they me him us them who whom whose which "
  + "what when where why how is are was were be been being am do does did done has have had having will would can could should may might must "
  + "not no nor and or but if then than so as at by for from in into of off on onto out over to up with within without about after before during "
  + "under again all any each more most some such only own same too very just now get gets got vs via here there while ever never because until "
  + "against between through").split(" ");

/** Embeds title words seen in at least MIN_TITLES titles that are not known yet; returns how many were added. */
export async function refreshTitleTerms(stopping: () => boolean) {
  const rows = await prisma.$queryRaw<{ term: string }[]>`
    WITH words AS (
      SELECT v."id", x.w, x.o
      FROM "channel_videos" v JOIN "video_embeddings" e ON e."videoId" = v."id",
        regexp_split_to_table(replace(replace(lower(v."title"), '’', ''''), '''s', ''), '[^[:alnum:]]+') WITH ORDINALITY x(w, o)
      WHERE x.w <> ''
    ), usable AS (
      SELECT * FROM words WHERE w !~ '^[0-9]+$' AND NOT (w = ANY(${STOP_WORDS}))
    ), terms AS (
      SELECT "id", w AS term FROM usable WHERE length(w) BETWEEN 3 AND 40
      UNION
      SELECT a."id", a.w || ' ' || b.w FROM usable a JOIN usable b ON b."id" = a."id" AND b.o = a.o + 1
      WHERE length(a.w) BETWEEN 2 AND 40 AND length(b.w) BETWEEN 2 AND 40
    )
    SELECT term FROM terms t WHERE NOT EXISTS (SELECT 1 FROM "title_terms" k WHERE k."term" = t.term)
    GROUP BY term HAVING COUNT(*) >= ${MIN_TITLES} ORDER BY COUNT(*) DESC`;
  let added = 0;
  for (; added < rows.length && !stopping(); added += BATCH) {
    const batch = rows.slice(added, added + BATCH).map(row => row.term);
    const vectors = await embedTexts(batch);
    await prisma.$executeRaw`
      INSERT INTO "title_terms" ("term", "model", "vec")
      SELECT term, ${EMBED_MODEL}, vec::halfvec FROM unnest(${batch}::text[], ${vectors.map(toSql)}::text[]) AS d(term, vec)
      ON CONFLICT ("term") DO NOTHING`;
  }
  return Math.min(added, rows.length);
}

/** Title words that mean the same as a topic, for a vector of its text. `vectorOf` embeds a part of the name. */
export async function sameMeaningTerms(name: string, vector: Float32Array, vectorOf: (text: string) => Promise<Float32Array>) {
  const nearest = await prisma.$queryRaw<{ term: string; score: number }[]>`
    SELECT "term", -("vec" <#> ${toSql(vector)}::halfvec) AS "score" FROM "title_terms"
    ORDER BY "vec" <#> ${toSql(vector)}::halfvec LIMIT 80`;
  const picked = pickTerms(name, nearest);
  if (!picked.length) return composedTerms(name, vector, vectorOf);
  if (name.trim().split(/\s+/).length > 2) return picked;
  // A word of the name on its own is not the name ("car" out of "car thief").
  const own = name.toLowerCase().split(/[\s-]+/);
  const parts = [...new Set(picked.filter(term => term.includes(" ")).flatMap(term => term.split(" ")))]
    .filter(word => !picked.includes(word) && !own.some(part => sameWord(part, word)));
  if (!parts.length) return picked;
  const close = await prisma.$queryRaw<{ term: string }[]>`
    SELECT "term" FROM "title_terms" WHERE "term" = ANY(${parts}) AND -("vec" <#> ${toSql(vector)}::halfvec) >= ${PART_MIN}`;
  // "wife" and "knife" do not just add an s.
  return [...picked, ...close.flatMap(row => row.term.endsWith("ife") ? [row.term, row.term.replace(/fe$/, "ves")] : [row.term])];
}

/** Two-word title phrases made of a translation of each half of the name, in either order. */
async function composedTerms(name: string, vector: Float32Array, vectorOf: (text: string) => Promise<Float32Array>) {
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  const translate = async (text: string) => {
    const part = toSql(await vectorOf(text));
    const rows = await prisma.$queryRaw<{ term: string; score: number }[]>`
      SELECT "term", -("vec" <#> ${part}::halfvec) AS "score" FROM "title_terms" WHERE "term" !~ ' '
      ORDER BY "vec" <#> ${part}::halfvec LIMIT ${PART_TRANSLATIONS}`;
    return rows.filter(row => row.score >= PART_TRANSLATION_MIN).map(row => row.term);
  };
  const phrases: string[] = [];
  // Vietnamese words are mostly one or two syllables: each half is one or two words.
  for (let cut = Math.max(1, words.length - 2); cut <= Math.min(2, words.length - 1); cut++) {
    const [first, second] = await Promise.all([translate(words.slice(0, cut).join(" ")), translate(words.slice(cut).join(" "))]);
    for (const a of first) for (const b of second) if (a !== b) phrases.push(`${a} ${b}`, `${b} ${a}`);
  }
  if (!phrases.length) return [];
  const found = await prisma.$queryRaw<{ term: string; score: number }[]>`
    SELECT "term", -("vec" <#> ${toSql(vector)}::halfvec) AS "score" FROM "title_terms" WHERE "term" = ANY(${phrases})`;
  const best = Math.max(0, ...found.map(row => row.score));
  return found.filter(row => row.score >= Math.max(COMPOSED_MIN, best - TERM_MARGIN)).map(row => row.term);
}

/** Same word in another form or spelling: wife/wives, thief/thieves, neighbour/neighbor; not cop/stop. */
function sameWord(a: string, b: string) {
  const stem = (word: string) => word.replace(/(ves|fe)$/, "f").replace(/ies$/, "y").replace(/(es|s)$/, "");
  if (stem(a) === stem(b)) return true;
  if (Math.min(a.length, b.length) < 5) return false;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]++;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = row[j];
      row[j] = next;
    }
  }
  return row[b.length] <= 1;
}

/**
 * For a name in English (or typed without accents) a phrase that keeps one of its words and changes another
 * is something else: "ex husband" for "ex wife", "san francisco" for "san bay". In a Vietnamese name an
 * English word stays as it is while the others are translated ("luật sư tiktok" -> "tiktok lawyer").
 */
function swapsAWord(own: string[], term: string) {
  if (/[^\x00-\x7f]/.test(own.join(""))) return false;
  const words = term.split(" ");
  const mine = (word: string) => own.some(part => sameWord(part, word));
  return words.length > 1 && words.some(mine) && !words.every(mine);
}

export function pickTerms(name: string, nearest: { term: string; score: number }[]) {
  const own = name.toLowerCase().split(/[\s-]+/).filter(Boolean);
  const ownText = own.join(" ");
  const singular = (term: string) => /[^s]s$/.test(term) && term.length > 4 ? term.slice(0, -1) : term;
  const known = nearest.some(row => row.term === ownText);
  const others = nearest.filter(row => {
    // Phrases around the name add nothing; one word of a longer name can be another language's word ("say rượu" -> say).
    if (` ${row.term} `.includes(` ${singular(ownText)}`) || swapsAWord(own, row.term)) return false;
    return own.length < 2 || !own.includes(row.term);
  });
  const best = others[0]?.score ?? 0;
  const bar = (term: string) => known ? TERM_MIN_KNOWN
    : Math.max(TERM_MIN, best - (own.length > 2 && term.includes(" ") ? PHRASE_MARGIN : TERM_MARGIN));
  const all = new Set(nearest.map(row => row.term));
  // "ex husbands" stands for "ex husband" too, but only when that is a close word itself ("news" is not "new").
  const picked = others.filter(row => row.score >= bar(row.term)).map(row => row.term);
  // Other forms of a picked word that are close as well: stealing brings steal and steals.
  const stems = picked.filter(term => !term.includes(" ")).map(term => term.replace(/(ing|ed|s)$/, "")).filter(stem => stem.length >= 4);
  const forms = others.filter(row => row.score >= TERM_MIN && !row.term.includes(" ") && stems.some(stem => row.term.startsWith(stem))).map(row => row.term);
  return [...new Set([...picked, ...forms].map(term => all.has(singular(term)) ? singular(term) : term))];
}
