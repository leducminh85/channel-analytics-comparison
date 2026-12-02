// Fixed tag vocabulary: the model may only pick these keys, so statistics aggregate
// cleanly ("airport" never splits into "the airport" / "airport terminal").
// Add or rename tags here; keys are stored in the database, labels are display-only.

export type TopicCategory = "LOCATION" | "SUBJECT" | "CONFLICT";

export type TopicTagDef = { key: string; label: string; hint: string };

export const TOPIC_CATEGORIES: { key: TopicCategory; label: string; max: number }[] = [
  { key: "LOCATION", label: "Địa điểm", max: 3 },
  { key: "SUBJECT", label: "Đối tượng", max: 2 },
  { key: "CONFLICT", label: "Xung đột", max: 3 },
];

export const TOPIC_TAGS: Record<TopicCategory, TopicTagDef[]> = {
  LOCATION: [
    { key: "airport", label: "Sân bay", hint: "airport, terminal, airplane, flight, TSA" },
    { key: "road_traffic_stop", label: "Đường phố / Chặn xe", hint: "street, highway, traffic stop, pulled over, roadside" },
    { key: "gas_station", label: "Trạm xăng", hint: "gas station, fuel pump, convenience store at a gas station" },
    { key: "store_mall", label: "Cửa hàng / Siêu thị", hint: "store, shop, supermarket, Walmart, Target, mall, retail, salon" },
    { key: "restaurant", label: "Nhà hàng / Quán ăn", hint: "restaurant, fast food, McDonald's, diner, cafe, drive-thru" },
    { key: "bar_club", label: "Quán bar / Club", hint: "bar, nightclub, pub, party venue" },
    { key: "home", label: "Nhà riêng", hint: "house, home, front yard, driveway, residence" },
    { key: "apartment", label: "Chung cư / Căn hộ", hint: "apartment, complex, condo, building hallway" },
    { key: "hotel_motel", label: "Khách sạn / Nhà nghỉ", hint: "hotel, motel, inn, Airbnb, room rental" },
    { key: "parking_lot", label: "Bãi đỗ xe", hint: "parking lot, parking garage" },
    { key: "school", label: "Trường học", hint: "school, college, campus, classroom" },
    { key: "hospital", label: "Bệnh viện", hint: "hospital, ER, clinic, ambulance" },
    { key: "courtroom", label: "Phòng xử án", hint: "court, courtroom, judge, hearing, trial" },
    { key: "jail_prison", label: "Nhà tù / Trại giam", hint: "jail, prison, booking, inmate, cell" },
    { key: "police_station", label: "Đồn cảnh sát", hint: "police station, interrogation room, precinct" },
    { key: "workplace", label: "Nơi làm việc", hint: "office, workplace, warehouse, job site" },
    { key: "bank", label: "Ngân hàng", hint: "bank, ATM, credit union" },
    { key: "park_beach", label: "Công viên / Bãi biển", hint: "public park, beach, lake, theme park, waterpark, playground" },
    { key: "public_transport", label: "Phương tiện công cộng", hint: "bus, train, subway, plane cabin, cruise ship, station" },
    { key: "neighborhood", label: "Khu dân cư", hint: "neighborhood, street outside homes, HOA, community" },
    { key: "rural_woods", label: "Nông thôn / Rừng", hint: "rural, farm, woods, desert, remote area" },
    { key: "casino", label: "Sòng bạc", hint: "casino, gambling floor, slot machines" },
    { key: "cinema", label: "Rạp chiếu phim", hint: "movie theater, cinema" },
    { key: "gym", label: "Phòng gym", hint: "gym, fitness center" },
  ],
  SUBJECT: [
    { key: "karen_entitled", label: "\"Karen\" / Người ngang ngược", hint: "entitled person, Karen, demands the manager, thinks rules do not apply to them" },
    { key: "customer", label: "Khách hàng", hint: "customer or guest of a restaurant, store, salon, hotel, bar, club, casino, cinema or theme park (alone, couple, family or group)" },
    { key: "passenger", label: "Hành khách", hint: "passenger of a plane, airport, bus, train, taxi, rideshare or cruise" },
    { key: "employee", label: "Nhân viên", hint: "current employee or worker who causes the trouble" },
    { key: "former_employee", label: "Nhân viên cũ", hint: "fired or former employee who comes back or retaliates" },
    { key: "driver", label: "Tài xế", hint: "driver pulled over, road rage driver, reckless driver" },
    { key: "drunk_person", label: "Người say xỉn", hint: "drunk or intoxicated person causing the trouble" },
    { key: "wife", label: "Vợ", hint: "wife" },
    { key: "husband", label: "Chồng", hint: "husband" },
    { key: "girlfriend", label: "Bạn gái", hint: "girlfriend, fiancee" },
    { key: "boyfriend", label: "Bạn trai", hint: "boyfriend, fiance" },
    { key: "ex_partner", label: "Người yêu cũ / Vợ chồng cũ", hint: "ex-girlfriend, ex-boyfriend, ex-wife, ex-husband" },
    { key: "parent", label: "Cha mẹ", hint: "mother or father, parent (e.g. leaves a child alone, fights at a school)" },
    { key: "teen_minor", label: "Thiếu niên / Trẻ vị thành niên", hint: "teenager, minor, kid causing the trouble" },
    { key: "elderly", label: "Người cao tuổi", hint: "elderly person, senior citizen causing the trouble" },
    { key: "neighbor", label: "Hàng xóm", hint: "neighbor" },
    { key: "tenant", label: "Người thuê nhà", hint: "tenant, renter, squatter" },
    { key: "student", label: "Học sinh / Sinh viên", hint: "student" },
    { key: "homeless", label: "Người vô gia cư", hint: "homeless person, transient" },
    { key: "thief", label: "Kẻ trộm / Shoplifter", hint: "thief, shoplifter, robber, burglar" },
    { key: "scammer", label: "Kẻ lừa đảo", hint: "scammer, con artist, fraudster" },
    { key: "killer", label: "Hung thủ / Kẻ giết người", hint: "killer, murderer, the person who killed someone" },
    { key: "drug_dealer", label: "Kẻ buôn ma tuý / buôn lậu", hint: "drug dealer, trafficker, smuggler" },
    { key: "child", label: "Con cái", hint: "son or daughter who attacks or wrongs their own parent" },
    { key: "relative", label: "Họ hàng", hint: "in-law, uncle, aunt, cousin, grandchild, sibling" },
  ],
  CONFLICT: [
    { key: "theft_shoplifting", label: "Trộm cắp / Ăn cắp vặt", hint: "stealing, shoplifting, theft" },
    { key: "robbery", label: "Cướp", hint: "robbery, armed robbery, mugging, carjacking" },
    { key: "burglary", label: "Đột nhập", hint: "break-in, burglary, home invasion" },
    { key: "murder", label: "Giết người", hint: "murder, homicide, killing, killer" },
    { key: "assault_fight", label: "Hành hung / Đánh nhau", hint: "assault, fight, punching, battery, attack" },
    { key: "domestic_violence", label: "Bạo lực gia đình", hint: "domestic violence, domestic dispute between partners or family" },
    { key: "shooting_weapon", label: "Súng / Vũ khí", hint: "shooting, gun, knife, armed suspect, weapon" },
    { key: "dui", label: "Lái xe say xỉn", hint: "DUI, drunk driving, sobriety test" },
    { key: "traffic_violation", label: "Vi phạm giao thông", hint: "speeding, reckless driving, no license, traffic ticket" },
    { key: "police_chase", label: "Rượt đuổi / Bỏ trốn", hint: "pursuit, fleeing police, chase, running away" },
    { key: "resisting_arrest", label: "Chống người thi hành", hint: "resisting arrest, refusing to comply, taser" },
    { key: "drugs", label: "Ma tuý", hint: "drugs found, drug possession, dealing, high on drugs, overdose" },
    { key: "dine_and_dash", label: "Ăn quỵt / Không trả tiền", hint: "dine and dash, refusing to pay for food, a service (nails, hair, tattoo), a taxi fare, a hotel room or any bill" },
    { key: "flight_disruption", label: "Gây rối chuyến bay", hint: "missed flight, denied boarding, removed from plane, unruly passenger, emergency landing" },
    { key: "fraud_scam", label: "Lừa đảo", hint: "scam, fraud, fake check, identity theft, lying to cheat someone out of money" },
    { key: "trespassing", label: "Xâm phạm / Không chịu rời đi", hint: "trespassing, refusing to leave, banned from property" },
    { key: "vandalism", label: "Phá hoại tài sản", hint: "vandalism, property damage, destroying car" },
    { key: "public_disturbance", label: "Gây rối nơi công cộng", hint: "disorderly conduct, tantrum, yelling, public meltdown" },
    { key: "harassment_threats", label: "Quấy rối / Đe doạ", hint: "harassment, threats, stalking, intimidation" },
    { key: "road_rage", label: "Cãi vã giao thông (road rage)", hint: "road rage between drivers" },
    { key: "child_abuse_neglect", label: "Bạo hành / Bỏ bê trẻ em", hint: "child abuse, neglect, endangerment" },
    { key: "kidnapping", label: "Bắt cóc", hint: "kidnapping, abduction, missing person" },
    { key: "sexual_offense", label: "Tội phạm tình dục", hint: "sexual assault, indecent exposure, predator" },
    { key: "animal_cruelty", label: "Ngược đãi động vật", hint: "animal abuse, dog attack, pet cruelty" },
    { key: "arson", label: "Phóng hoả", hint: "arson, setting fire" },
    { key: "sovereign_citizen", label: "Sovereign citizen", hint: "sovereign citizen, refuses ID, 'I'm traveling not driving'" },
    { key: "mental_health_crisis", label: "Khủng hoảng tâm lý", hint: "mental health crisis, suicidal, erratic behavior" },
    { key: "court_sentencing", label: "Xét xử / Tuyên án", hint: "trial, sentencing, verdict, court hearing" },
    { key: "cheating_infidelity", label: "Ngoại tình / Phản bội", hint: "cheating, affair, infidelity, jealousy" },
    { key: "custody_dispute", label: "Tranh chấp quyền nuôi con", hint: "custody dispute, child exchange" },
    { key: "warrant_arrest", label: "Bắt theo lệnh truy nã", hint: "outstanding warrant, wanted person arrested" },
    { key: "fatal_crash", label: "Tai nạn chết người", hint: "fatal crash, killed a pedestrian, deadly accident, hit and run" },
    { key: "hate_racism", label: "Phân biệt chủng tộc / thù ghét", hint: "racist rant, racial slurs, hate crime" },
  ],
};

const LABELS = new Map<string, string>(
  Object.entries(TOPIC_TAGS).flatMap(([category, tags]) => tags.map(tag => [`${category}:${tag.key}`, tag.label] as const)),
);

export function topicLabel(category: string, tag: string) {
  return LABELS.get(`${category}:${tag}`) ?? tag;
}

const TAG_LABELS = new Map<string, string>(Object.values(TOPIC_TAGS).flat().map(tag => [tag.key, tag.label] as const));

/** Tags are ranked together regardless of kind, so a key alone identifies a tag. */
export function topicTagLabel(tag: string) {
  return TAG_LABELS.get(tag) ?? tag;
}

export function isTopicCategory(value: unknown): value is TopicCategory {
  return value === "LOCATION" || value === "SUBJECT" || value === "CONFLICT";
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

/** The tags the AI may pick in a category right now. */
export function activeTopicTags(category: TopicCategory) {
  return TOPIC_TAGS[category].filter(tag => !disabledTags.has(tag.key));
}
