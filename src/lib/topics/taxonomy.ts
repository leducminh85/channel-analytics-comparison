// Fixed tag vocabulary: the model may only pick these keys, so statistics aggregate
// cleanly ("airport" never splits into "the airport" / "airport terminal").
// Add or rename tags here; keys are stored in the database, labels are display-only.

export type TopicCategory = "LOCATION" | "RELATIONSHIP" | "CONFLICT";

export type TopicTagDef = { key: string; label: string; hint: string };

export const TOPIC_CATEGORIES: { key: TopicCategory; label: string; max: number }[] = [
  { key: "LOCATION", label: "Địa điểm", max: 3 },
  { key: "RELATIONSHIP", label: "Nhân vật & Mối quan hệ", max: 3 },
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
  RELATIONSHIP: [
    { key: "husband_wife", label: "Vợ chồng", hint: "husband and wife, married couple, spouse" },
    { key: "boyfriend_girlfriend", label: "Bạn trai / Bạn gái", hint: "boyfriend, girlfriend, dating partners, fiance" },
    { key: "ex_partner", label: "Người yêu cũ / Vợ chồng cũ", hint: "ex-boyfriend, ex-girlfriend, ex-husband, ex-wife" },
    { key: "parent_child", label: "Cha mẹ - Con cái", hint: "mother, father, son, daughter, parent, child" },
    { key: "siblings", label: "Anh chị em", hint: "brother, sister, siblings" },
    { key: "relatives", label: "Họ hàng", hint: "grandparent, uncle, aunt, cousin, in-laws" },
    { key: "roommates", label: "Bạn cùng phòng", hint: "roommate, housemate" },
    { key: "friends", label: "Bạn bè", hint: "friend, best friend, buddies" },
    { key: "neighbors", label: "Hàng xóm", hint: "neighbor, next door" },
    { key: "coworkers_boss", label: "Đồng nghiệp / Sếp", hint: "coworker, boss, employer, employee relationship" },
    { key: "customer_employee", label: "Khách hàng - Nhân viên", hint: "customer vs cashier, manager, store staff, server" },
    { key: "landlord_tenant", label: "Chủ nhà - Người thuê", hint: "landlord, tenant, eviction" },
    { key: "teacher_student", label: "Giáo viên - Học sinh", hint: "teacher, student, principal" },
    { key: "strangers", label: "Người lạ", hint: "strangers, random members of the public" },
    { key: "judge_defendant", label: "Thẩm phán - Bị cáo", hint: "judge, defendant, lawyer, prosecutor" },
    { key: "teen_minor", label: "Thiếu niên / Trẻ vị thành niên", hint: "teenager, minor, kid involved" },
    { key: "elderly", label: "Người cao tuổi", hint: "elderly person, senior citizen" },
    { key: "karen_entitled", label: "\"Karen\" / Người ngang ngược", hint: "entitled person, Karen, demands manager, refuses rules" },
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
    { key: "dine_and_dash", label: "Ăn quỵt / Không trả tiền", hint: "dine and dash, refusing to pay the bill, bar tab, walking out without paying" },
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
  return value === "LOCATION" || value === "RELATIONSHIP" || value === "CONFLICT";
}
