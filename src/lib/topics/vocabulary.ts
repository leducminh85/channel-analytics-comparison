// Fixed tag lists for Primary Topic, Main Character, Main Behavior and (non-crime) Story Angle.
// Free text gave 4,000+ topics and 2,300+ characters for 13,000 videos (Dec 2026), most of them used once
// ("Police Incident", "Police Encounter", "Police Interaction"…), so nothing could be compared by views.
// The model now picks from these lists (JSON schema enum); "Other" means none fits and is never stored.
// Lists were built from the tags of that first run; add a value here when a real group is missing.

export type VocabEntry = { key: string; hint: string };

const entries = (list: (string | [string, string])[]): VocabEntry[] =>
  list.map(item => (typeof item === "string" ? { key: item, hint: "" } : { key: item[0], hint: item[1] }));

/** Not stored: the model's way to say no value fits. */
export const NONE_VALUE = "Other";

// Each dimension answers its own question, so two tags never say the same thing:
// TOPIC = what kind of case or subject; CHARACTER = who the person is (never the crime they commit: that is the topic);
// BEHAVIOR = a trait that stands out; ANGLE = how the story plays out (never a restatement of the topic).
// A value exists only when it marks something distinctive; near-synonyms are one value (Dec 2026 merge).

// ---------- Crime family (Police / Bodycam, True Crime Story) ----------

export const CRIME_TOPICS = entries([
  ["Traffic Stop", "routine stop of a driver: speeding, plates, seatbelt, license"],
  ["DUI Stop", "driver drunk or high, sobriety test, DUI crash"],
  ["Police Chase", "vehicle or foot pursuit"],
  ["Car Crash", "traffic accident, hit and run, wrong-way driving"],
  ["Road Rage", ""],
  ["Flight Incident", "airport, airplane, airline, boarding, TSA"],
  ["Store Incident", "dispute in a store, mall, gas station, dealership or shop that is not theft"],
  ["Shoplifting", "theft from a store, self-checkout theft"],
  ["Restaurant Incident", "restaurant, fast food, drive-thru, cafe, dine and dash"],
  ["Hotel Incident", ""],
  ["Bar or Nightclub Incident", ""],
  ["Theme Park Incident", "theme park, amusement park, water park"],
  ["Beach or Pool Incident", ""],
  ["School Incident", "school, school bus, college campus"],
  ["Hospital Incident", ""],
  ["Workplace Incident", "office, warehouse, job site, gym"],
  ["Parking Lot Incident", "parking dispute, towing"],
  ["Public Disturbance", "public meltdown, disorderly conduct, indecency, racist rant in public"],
  ["Neighbor Dispute", ""],
  ["Family Dispute", "custody fight, in-laws, family argument without violence"],
  ["Domestic Violence", "violence by a partner or family member"],
  ["Ex-Partner Harassment", "ex who will not accept the breakup, stalks, shows up, attacks the new partner"],
  ["Child Abuse or Neglect", "child hurt, left alone, in a hot car, abandoned, unsafe home"],
  ["Child Rescue", "endangered or missing child found safe"],
  ["Predator Sting", "child predator caught, online luring"],
  ["Sexual Assault", ""],
  ["Murder Investigation", "murder, body found, killer identified"],
  ["Missing Person", ""],
  ["Kidnapping", "abduction, hostage"],
  ["Mass Shooting", "active shooter, school shooting, shooting at civilians"],
  ["Police Shooting", "officers shoot a suspect"],
  ["Attack on Police", "officers ambushed, shot, rammed or assaulted"],
  ["Assault", "fight, stabbing, beating of a civilian"],
  ["Police Misconduct", "corrupt officer, brutality, wrongful arrest"],
  ["Police Impersonation", "fake cop"],
  ["Sovereign Citizen Stop", "sovereign citizen claims the law does not apply"],
  ["Fraud and Scam", "bank, check, credit card or identity fraud, counterfeit money, scams"],
  ["Employee Theft", "worker, caregiver or employee stealing from the job or client"],
  ["Package Theft", "porch piracy, mail theft"],
  ["Car Theft", ""],
  ["Robbery or Burglary", "break-in, home invasion, armed robbery, mugging"],
  ["Drug Bust", "drugs found, dealing, trafficking, smuggling"],
  ["Trespassing", "trespassers, squatters, eviction, refusing to leave a property"],
  ["Interrogation", ""],
  ["Courtroom", "trial, hearing, sentencing"],
  ["Jail or Prison", "booking, inmates"],
  ["Rescue or Welfare Check", "police or firefighters help someone, welfare check, medical emergency, fire"],
  ["Immigration Enforcement", ""],
  ["Animal Incident", "animal cruelty, dog attack, wildlife"],
  ["Police Encounter", "any other contact with police or arrest"],
]);

// Who the person is. What they did is the topic, so there is no Thief, Killer, Scammer or Suspect here.
export const CRIME_CHARACTERS = entries([
  ["Karen", "entitled woman demanding a manager or special treatment"],
  ["Driver", "only when the story happens on the road: traffic stop, crash, chase, road rage"], ["Passenger", "airplane, bus, ride-share or car passenger"], ["Customer", "customer or diner"],
  ["Employee", "worker, staff, manager, nurse, caregiver, guard, flight attendant"],
  ["Parent", "mother, father, parents"], ["Partner", "wife, husband, girlfriend, boyfriend, couple"],
  ["Ex-Partner", "ex-girlfriend, ex-boyfriend, ex-wife, ex-husband"], ["Family", "sibling, relatives, whole family"],
  ["Child", "son, daughter, kid, baby under 13"], ["Teenager", "teen, high school or college student"],
  ["Elderly Person", "senior, grandparent"], ["Teacher", ""], ["Neighbor", ""], ["Homeowner", ""], ["Tenant", ""],
  ["Squatter", ""], ["Tourist", "tourist, hotel guest, visitor"], ["Biker", ""],
  ["Police Officer", "only when the officer is the one doing wrong"], ["Lawyer", ""],
  ["Celebrity", "celebrity, influencer, athlete"], ["Rich Person", "rich, CEO, heir"],
  ["Man", "any other man (suspect, killer, stranger) no role above describes"],
]);

// ---------- Shared ----------

// One value per trait family; at most 2 per video.
export const BEHAVIORS = entries([
  ["Aggressive", "hostile, violent, threatening, abusive, armed, chaotic"],
  ["Uncooperative", "defiant, disobedient, refuses, stubborn"],
  ["Entitled", "demanding, arrogant, rude, disrespectful, greedy"],
  ["Deceptive", "lying, manipulative, sneaky, plays innocent, corrupt"],
  ["Racist", "bigoted, prejudiced"],
  ["Intoxicated", "drunk, high, impaired"],
  ["Reckless", "careless, negligent, irresponsible, dangerous"],
  ["Possessive", "jealous, controlling, obsessive"],
  ["Predatory", "preys on children or the vulnerable"],
  ["Delusional", "irrational, paranoid, mentally unstable"],
  ["Emotional", "panicked, scared, crying, shocked, confused, desperate, remorseful"],
  ["Confident", "calm, determined, disciplined, competitive"],
  ["Clever", "strategic, curious, resourceful, cautious"],
  ["Caring", "protective, compassionate, kind, generous"],
  ["Romantic", "flirtatious, loving"],
  ["Playful", "excited, funny, mischievous"],
]);

// ---------- Other niches ----------

export const OTHER_CHARACTERS = entries([
  ["Viewer", "the video speaks to \"you\""],
  ["Child", "son, daughter, kid, baby"], ["Teenager", "teen, student"], ["Parent", "mother, father"],
  ["Partner", "wife, husband, girlfriend, boyfriend, crush"], ["Family", ""], ["Friend", ""], ["Teacher", ""],
  ["Boss", ""], ["Employee", "worker, staff, waiter"], ["Customer", ""], ["Passenger", ""],
  ["Rich Person", "billionaire, CEO, heir"], ["Fighter", "boxer, martial artist, kung fu master, MMA fighter"],
  ["Biker", ""], ["Driver", ""], ["Bully", ""], ["Gamer", "player, streamer"], ["Content Creator", "YouTuber, influencer"],
  ["Expert", "scientist, doctor, former agent, retired cop"], ["Astronaut", ""], ["Planet", "Earth, Moon, Sun, planets, stars"],
  ["Animal", ""], ["Supernatural Being", "demon, vampire, angel, ghost, alien, monster"], ["Royalty", "prince, princess, king"],
  ["Animated Character", "stick figure, cartoon mascot"], ["Historical Figure", ""],
  ["Police Officer", ""], ["Elderly Person", ""], ["Homeowner", ""],
  ["Man", "only when no role above fits"],
]);

export const OTHER_ANGLES = entries([
  ["What If Scenario", "imagines what would happen if…"],
  ["Power Fantasy", "gaining a superpower or huge advantage"],
  ["Survival Challenge", "surviving a disaster, place or time limit"],
  ["Transformation", "before and after, 30-day change, breaking habits"],
  ["Challenge", "competitions, 100-hour or build challenges"],
  ["Showcase", "showing items, builds, outfits, rooms"],
  ["Comparison", "versus, ranking, size or country comparison"],
  ["Hidden Truth Revealed", "secret identity, hidden talent, dark secret exposed"],
  ["Underdog Wins", "comeback, from nothing to success, kindness rewarded"],
  ["Arrogance Backfires", "bully or show-off humbled, karma, revenge served"],
  ["Fights Back", "victim stands up to an aggressor, self-defense"],
  ["Conflict Escalates", "argument turns into a fight"],
  ["Expert vs Amateur", "style clash, master against challenger"],
  ["Knockout Highlights", "compilations of fights or knockouts"],
  ["Forbidden Love", "romance against the rules, love triangle"],
  ["Betrayal", "cheating, a friend or family turns on them"],
  ["Shocking Facts", "surprising facts, myths debunked, mysteries explained"],
  ["How-To Guide", "tutorial, step by step, strategy"],
  ["Warning Signs", "red flags, hidden dangers, common mistakes"],
  ["Emotional Story", "sad or heartwarming life story"],
]);

/** Primary Topic lists per Main Category for the other niches. */
export const OTHER_TOPICS: Record<string, VocabEntry[]> = {
  "Drama / Story": entries([
    "Romance", ["Fantasy Story", "vampire, demon, angel, mermaid, magic"],
    ["Billionaire Story", "CEO, billionaire, heir, hidden rich identity, rags to riches"],
    ["Family Conflict", "in-laws, siblings, golden child, holidays, weddings"], ["Marriage and Cheating", ""],
    ["Customer Conflict", "entitled customer, staff, restaurant, hotel, store"], ["Flight Incident", "airport, airplane, boarding"],
    "Workplace Drama", ["School Drama", "bullying, school romance, school life"],
  ]),
  "Animation / What If": entries([
    ["Superpowers", "speed, strength, teleport, invisibility, mind reading, infinite IQ, time travel"],
    ["Body Transformation", "body swap, aging, size change, turning into an animal"],
    ["Survival", "zombies, nuclear war, last person on Earth, disasters, survival skills"], ["Space", "planets, solar system, black holes"],
    ["Human Body and Health", "body, health, fitness"], ["School Drama", "school life"], "Romance", ["Family Conflict", "family life"],
    ["Social Life", "popularity, awkwardness, social skills"], ["Money", "wealth, career, business"],
    ["Technology and AI", "tech, AI tools, phone tips"], ["Mysteries and Supernatural", "ghosts, monsters, aliens, backrooms, conspiracies, ancient mysteries"],
    ["Video Games", ""], "History", "Animals", ["Life Simulation", "your life as a…"],
  ]),
  "Advice / Self-Help": entries([
    ["Safety Tips", "home security, situational awareness, stranger danger, child safety"],
    ["Baby Care", "newborn, sleep, feeding, milestones"], ["Parenting", "toddler, child and teen behavior, autism signs, parenting tips"],
    ["Relationships", "dating, red flags, crush"], ["Psychology and Mental Health", "ADHD, anxiety, depression, psychology"],
    ["Self-Discipline", "habits, procrastination, dopamine detox, motivation"], ["Human Body and Health", "fitness, health"], ["Money", "career, business"],
    ["Social Life", "social skills"], ["Technology and AI", "tech tips"],
  ]),
  "Education / Explainer": entries([
    ["Space", "planets, solar system, black holes"], ["Science and Nature", "geology, weather, oceans, experiments, discoveries"],
    ["Human Body and Health", "body, health, fitness"], "History",
    ["Mysteries and Supernatural", "ancient mysteries, unsolved cases, conspiracies, aliens"],
    ["Countries and Cultures", "country facts, traditions, travel, bizarre laws"], ["Psychology and Mental Health", ""], "Animals",
    ["YouTube Growth", "analytics, monetization, channel strategy"], ["Technology and AI", "AI tools, software"],
    ["Money", "business, wealth"], ["Survival", ""], ["Puzzles and Brain Games", "riddles, quizzes, personality tests, chess"],
  ]),
  "Fight / Sports": entries([
    ["Biker Confrontation", "motorcycle riders against drivers or attackers"], ["Street Fight", "brawls, bullies fighting, self-defense, fight compilations"], "Road Rage",
    ["Martial Arts", "kung fu, karate, taekwondo, shaolin, style vs style, legends like Bruce Lee"],
    ["Boxing and MMA", "boxing, knockouts, combat sports"], "Sports",
  ]),
  "Other Content": entries([
    "Fortnite", "Minecraft", "GTA", ["Video Games", "Among Us, Free Fire, Roblox, other games, gaming challenges"],
    ["Real-Life Challenge", "money or survival challenges, giveaways"], ["Science and Nature", "experiments, discoveries, fossils"],
    ["Countries and Cultures", "travel and culture"], ["Puzzles and Brain Games", "chess, riddles"],
  ]),
};

const CRIME = new Set(["Police / Bodycam", "True Crime Story"]);

/** The lists the model chooses from for one video, by its Main Category. */
export function vocabularyFor(category: string) {
  if (CRIME.has(category)) return { crime: true, topics: CRIME_TOPICS, characters: CRIME_CHARACTERS };
  const topics = OTHER_TOPICS[category] ?? Object.values(OTHER_TOPICS).flat();
  return { crime: false, topics, characters: OTHER_CHARACTERS };
}

/** Every value of a dimension (for the tag manager page). */
export const ALL_TOPICS = uniqueEntries([...CRIME_TOPICS, ...Object.values(OTHER_TOPICS).flat()]);
export const ALL_CHARACTERS = uniqueEntries([...CRIME_CHARACTERS, ...OTHER_CHARACTERS]);

function uniqueEntries(list: VocabEntry[]) {
  const seen = new Set<string>();
  return list.filter(item => (seen.has(item.key) ? false : (seen.add(item.key), true)));
}

/** A tag is dropped when another tag of the same video already says it (both would count the same videos). */
export const IMPLIED_BY: Record<string, string[]> = {
  Deceptive: ["Lies to Police", "Hides a Crime", "Makes False Accusations", "Fraud and Scam"],
  Entitled: ["Karen", "Acts Above the Law"],
  Intoxicated: ["DUI Stop"],
  Possessive: ["Ex-Partner Harassment"],
  Predatory: ["Predator Sting"],
  Uncooperative: ["Refuses Police Orders", "Resists Arrest", "Refuses to Leave"],
  Aggressive: ["Attacks Police", "Attacks or Threatens Someone", "Assault", "Domestic Violence", "Attack on Police"],
  Romantic: ["Romance", "Forbidden Love", "Fantasy Story"],
  "Attacks Police": ["Attack on Police"],
  "Attacks or Threatens Someone": ["Assault"],
  "Flees From Police": ["Police Chase"],
  "Acts Above the Law": ["Sovereign Citizen Stop"],
  "Gets Caught in a Trap": ["Predator Sting"],
  "Survival Challenge": ["Survival"],
  Fighter: ["Martial Arts", "Boxing and MMA", "Street Fight"],
  Gamer: ["Fortnite", "Minecraft", "GTA", "Video Games"],
  Biker: ["Biker Confrontation"],
  "Rich Person": ["Billionaire Story"],
  Planet: ["Space"],
  Animal: ["Animals", "Animal Incident"],
  "Supernatural Being": ["Mysteries and Supernatural"],
};
/** Gender alone says nothing once the video names a role. There is no "Woman" tag: it covered half the crime videos (Dec 2026). */
export const FALLBACK_CHARACTERS = new Set(["Man"]);

/** Drops tags another tag of the video already implies, and Woman/Man next to a named role. */
export function dropImplied<T extends { category: string; tag: string }>(tags: T[]): T[] {
  const present = new Set(tags.map(item => item.tag));
  const named = tags.some(item => item.category === "CHARACTER" && !FALLBACK_CHARACTERS.has(item.tag));
  return tags.filter(item => !(IMPLIED_BY[item.tag] ?? []).some(other => present.has(other))
    && !(named && item.category === "CHARACTER" && FALLBACK_CHARACTERS.has(item.tag)));
}
