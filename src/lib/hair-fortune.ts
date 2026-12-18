/**
 * "ดวงผม": the daily hair fortune in the customer hub. One card a day, read by
 * หมอแมว (the cat on the err.day tarot art), ending in a service we really sell.
 *
 * Separate from src/lib/flex/tarot-cards.ts, the longer monthly readings sent
 * when a printed QR card is scanned. These texts are not tied to a month.
 * Recommend only what customers can book online: Service.isPublic and not past
 * its endsOn, or an active add-on.
 */

type Text = { th: string; en: string };
type Meter = Text & { value: number };

export interface HairFortune {
  id: string;
  name: string;
  image: string; // file in public/tarot/
  title: Text;
  reading: Text;
  look: Text;
  ban: Text;
  service: Text;
  meters: [Meter, Meter];
}

const BLOW_DRY: Text = { th: "สระไดร์", en: "Wash & blow-dry" };
const CURLS: Text = { th: "สระไดร์ + ม้วนลอน", en: "Wash & blow-dry + curls" };
const COLOUR: Text = { th: "ย้อมสี Milbon", en: "Milbon hair colour" };
const PJOLI: Text = { th: "PJOLI Treatment", en: "PJOLI Treatment" };

export const HAIR_FORTUNES: HairFortune[] = [
  {
    id: "fool", name: "The Fool", image: "The-Fool.png",
    title: { th: "วันที่แผนพัง แต่ผมต้องรอด", en: "Plans may fall apart. Hair must not." },
    reading: { th: "วันนี้มีคนชวนไปไหนกะทันหันแน่ ปากจะตอบว่า “ขอดูก่อน” แต่ใจเลือกชุดเสร็จแล้ว", en: "A last-minute invite is coming. You'll say “let me check” while already picking the outfit." },
    look: { th: "ไดร์ตรงมาทั้งชีวิต วันนี้ลองลอนสักครั้ง", en: "Straight hair all your life? Try curls for a day." },
    ban: { th: "ห้ามพูดว่า “ห้านาทีถึง” ตอนผมยังเปียก", en: "Don't text “5 minutes away” with wet hair." },
    service: CURLS,
    meters: [{ th: "ความพร้อมลุย", en: "Ready for anything", value: 96 }, { th: "ความรู้ว่าจะไปไหน", en: "Knows where we're going", value: 7 }],
  },
  {
    id: "magician", name: "The Magician", image: "The-Magician.png",
    title: { th: "วันที่เสกได้ทุกอย่าง ยกเว้นเงินเดือน", en: "You can conjure anything but payday" },
    reading: { th: "เรื่องที่คิดไว้นานเริ่มเป็นรูปเป็นร่าง เหลือแต่รูปสีผม 47 รูปที่เซฟไว้ ยังรอคุณตัดสินใจอยู่", en: "Long-held ideas are finally taking shape. The 47 hair colours in your saved folder are still waiting." },
    look: { th: "เลือกโทนธรรมชาติที่ชอบมาหนึ่งรูป แล้วให้ช่างช่วยดู", en: "Pick one natural shade you love and show your stylist." },
    ban: { th: "ห้ามเซฟรูปที่ 48", en: "Don't save photo number 48." },
    service: COLOUR,
    meters: [{ th: "พลังเปลี่ยนลุค", en: "Makeover power", value: 93 }, { th: "โอกาสเซฟรูปเพิ่มอยู่ดี", en: "Will save more photos anyway", value: 99 }],
  },
  {
    id: "high-priestess", name: "The High Priestess", image: "The-High-Priestess.png",
    title: { th: "วันที่รู้ทุกเรื่อง แต่ไม่พูด", en: "You know everything. You say nothing." },
    reading: { th: "เซนส์วันนี้แม่นมาก ใครแอบทำอะไรคุณรู้หมด แต่คุณเลือกยิ้มแล้วจิบน้ำ สวยและน่ากลัว", en: "Your intuition is razor sharp. You know who did what, and you just smile and sip." },
    look: { th: "หลับตา ปิดจอ ปล่อยให้คนอื่นสระให้", en: "Eyes closed, phone off, someone else does the washing." },
    ban: { th: "ห้ามตอบว่า “ไม่มีอะไร” ถ้ามันมีอะไร", en: "Don't say “it's nothing” if it's something." },
    service: { th: "Energizing + Let It Go Circle พร้อมเจลเย็นปิดตา", en: "Energizing + Let It Go Circle with a cooling gel eye mask" },
    meters: [{ th: "ความแม่นของเซนส์", en: "Intuition accuracy", value: 91 }, { th: "ความลับที่เก็บอยู่", en: "Secrets in storage", value: 88 }],
  },
  {
    id: "hierophant", name: "The Hierophant", image: "The-Hierophan.png",
    title: { th: "วันที่ต้องดูเป็นผู้ใหญ่ (ให้ได้)", en: "A day to look like an adult (try)" },
    reading: { th: "มีเรื่องต้องคุยกับคนสำคัญ พูดน้อย พยักหน้าเยอะ ผมเรียบเข้าไว้ ทุกคนจะคิดว่าคุณเตรียมตัวมา", en: "An important talk is coming. Speak less, nod more, keep the hair sleek. They'll think you prepared." },
    look: { th: "ผมตรงเรียบ เนี้ยบกว่าแผนชีวิต", en: "Sleek and straight, neater than your life plan." },
    ban: { th: "ห้ามส่งสติกเกอร์แมวเข้ากลุ่มงาน (ยกเว้นสติกเกอร์หมอแมว)", en: "No cat stickers in the work chat (Dr. Meow excepted)." },
    service: { th: "สระไดร์ + หนีบผมตรง", en: "Wash & blow-dry + flat-iron styling" },
    meters: [{ th: "ความน่าเชื่อถือ", en: "Credibility", value: 89 }, { th: "ความพร้อมจริง", en: "Actual preparation", value: 23 }],
  },
  {
    id: "lovers", name: "The Lovers", image: "The-Lovers.png",
    title: { th: "วันที่เสน่ห์แรงจนแมวยังหันมอง", en: "Even the cats are staring" },
    reading: { th: "มีคนแอบส่องสตอรี่คุณอยู่ หมอไม่บอกว่าใคร บอกได้แค่ว่าเขาดูสามรอบ", en: "Someone keeps checking your stories. I won't say who, only that they watched three times." },
    look: { th: "ลอนหลวม ๆ แบบบังเอิญสวย (ทำมาชั่วโมงกว่า)", en: "Loose, accidentally perfect curls (they took over an hour)." },
    ban: { th: "ห้ามทักไปก่อนแล้วบอกว่าเผลอกด", en: "Don't text first and claim it was an accident." },
    service: CURLS,
    meters: [{ th: "ระดับเสน่ห์", en: "Charm level", value: 98 }, { th: "โอกาสเผลอกดไลก์รูปเก่า", en: "Risk of liking an old photo", value: 64 }],
  },
  {
    id: "chariot", name: "The Chariot", image: "The-Chariot.png",
    title: { th: "วันที่ต้องพุ่ง แม้รถจะติด", en: "Full speed ahead, traffic permitting" },
    reading: { th: "งานเข้ารัว ๆ แต่วันนี้คุณเอาอยู่ ทำทีละเรื่อง เรื่องไหนไม่อยากทำ ให้ทำหน้ายุ่งไว้ก่อน", en: "Work is piling up and you've got this. One thing at a time. For the rest, look busy." },
    look: { th: "ไดร์ให้พร้อมตั้งแต่เช้า จะได้เหลือเรื่องให้กังวลแค่ 99 เรื่อง", en: "Get your hair done early. That leaves only 99 worries." },
    ban: { th: "ห้ามรวบผมด้วยปากกา ถ้ายังต้องใช้ปากกา", en: "Don't pin your hair up with a pen you still need." },
    service: BLOW_DRY,
    meters: [{ th: "แรงพุ่ง", en: "Momentum", value: 94 }, { th: "แรงลุกจากเตียง", en: "Getting out of bed", value: 18 }],
  },
  {
    id: "strength", name: "Strength", image: "The-Strength.png",
    title: { th: "วันที่ใจเย็นชนะ (นับหนึ่งถึงสิบ)", en: "Patience wins. Count to ten." },
    reading: { th: "วันนี้จะมีคนมาทดสอบความใจเย็น หายใจลึก ๆ คุณแข็งแกร่งมาก ส่วนปลายผมขอกำลังใจเพิ่มหน่อย", en: "Someone will test your patience today. Breathe. You are strong. Your ends could use some support." },
    look: { th: "ให้รางวัลผมที่ผ่านมาทุกสมรภูมิ ด้วยทรีทเม้นท์สักครั้ง", en: "A treatment for hair that has seen battles." },
    ban: { th: "ห้ามระบายอารมณ์กับหวี หวีไม่ผิด", en: "Don't take it out on the hairbrush. It's innocent." },
    service: PJOLI,
    meters: [{ th: "ความอดทน", en: "Patience", value: 72 }, { th: "ความอดทนตอนหิว", en: "Patience when hungry", value: 3 }],
  },
  {
    id: "hermit", name: "The Hermit", image: "The-Hermit.png",
    title: { th: "วันโหมดเครื่องบิน", en: "Airplane mode day" },
    reading: { th: "วันนี้แบตเข้าสังคมเหลือ 2% ไม่ต้องตอบทุกแชตก็ได้ โลกหมุนต่อได้ หมอเช็กให้แล้ว", en: "Social battery at 2%. You don't have to answer every chat. The world keeps turning, I checked." },
    look: { th: "สปาผมเงียบ ๆ อยากหลับก็หลับได้เลย", en: "A quiet hair spa. Napping allowed." },
    ban: { th: "ห้ามเปิดแชตกลุ่มที่มี 99+ ข้อความ", en: "Don't open the group chat with 99+ messages." },
    service: { th: "เดอะ ดาวิเนส อัลติเมท สปา", en: "The Davines Ultimate Spa" },
    meters: [{ th: "ความอยากอยู่คนเดียว", en: "Wants to be alone", value: 97 }, { th: "ความอยากให้คนซื้อชานมมาให้", en: "Wants bubble tea delivered", value: 95 }],
  },
  {
    id: "wheel-of-fortune", name: "Wheel of Fortune", image: "Wheel of Fortune.png",
    title: { th: "วันดวงหมุน ระวังเวียนหัว", en: "Fortune is spinning. Mind the dizziness." },
    reading: { th: "เรื่องดีอาจมาตอนไม่ทันตั้งตัว ซึ่งปกติก็คือวันที่ไม่ได้สระผม หมอขอเตือนไว้ตรงนี้", en: "Good things come when you least expect them, which is usually the day you skipped washing your hair." },
    look: { th: "ผมพร้อมไว้ก่อน โอกาสมาจะได้ไม่ต้องหาหมวก", en: "Keep your hair ready so you won't need a hat." },
    ban: { th: "ห้ามคิดว่า “วันนี้คงไม่เจอใครหรอก”", en: "Don't think “I won't run into anyone today”." },
    service: BLOW_DRY,
    meters: [{ th: "ดวงเปลี่ยน", en: "Luck turning", value: 85 }, { th: "โอกาสเจอคนรู้จักวันผมมัน", en: "Meeting someone on an oily-hair day", value: 100 }],
  },
  {
    id: "justice", name: "Justice", image: "Justice.png",
    title: { th: "วันทวงความยุติธรรมให้หนังศีรษะ", en: "Justice for your scalp" },
    reading: { th: "ดูแลทุกคนมาทั้งสัปดาห์ ศาลแมวตัดสินแล้วว่าถึงตาคุณบ้าง คำตัดสินถือเป็นที่สุด", en: "You looked after everyone all week. The cat court rules it's your turn. The verdict is final." },
    look: { th: "ดูแลหนังศีรษะให้เท่าเทียมกับปลายผม", en: "Equal rights for scalp and ends." },
    ban: { th: "ห้ามใช้ดรายแชมพูวันที่สามติดต่อกัน ศาลเห็น", en: "No third straight day of dry shampoo. The court sees." },
    service: { th: "สระไดร์ + สครับศีรษะ Davines", en: "Wash & blow-dry + Davines scalp scrub" },
    meters: [{ th: "ความแฟร์", en: "Fairness", value: 90 }, { th: "ความแฟร์ตอนแบ่งของหวาน", en: "Fairness when sharing dessert", value: 11 }],
  },
  {
    id: "star", name: "The Star", image: "The-Star.png",
    title: { th: "วันที่ออร่ามาแบบไม่ต้องใส่ฟิลเตอร์", en: "Glowing, no filter needed" },
    reading: { th: "เรื่องหนัก ๆ เริ่มเบาลงแล้ว วันนี้ยิ้มง่ายเป็นพิเศษ คนจะถามว่าไปทำอะไรมา ตอบว่า “นอน” ก็พอ", en: "Heavy things feel lighter. People will ask what you've done. Just say “slept”." },
    look: { th: "ผมเงานุ่ม ให้เข้าคู่กับออร่า", en: "Soft, shiny hair to match the glow." },
    ban: { th: "ห้ามตอบคำชมว่า “ไม่หรอก” ให้ตอบว่า “รู้”", en: "Don't answer compliments with “oh no”. Say “I know”." },
    service: PJOLI,
    meters: [{ th: "ความเปล่งประกาย", en: "Sparkle", value: 99 }, { th: "นอนพอจริงไหม", en: "Actually slept enough", value: 41 }],
  },
  {
    id: "moon", name: "The Moon", image: "The-Moon.png",
    title: { th: "วันที่สมองเปิด 38 แท็บ", en: "38 tabs open in your brain" },
    reading: { th: "เขาตอบแค่ “อืม” ก็คือ “อืม” ไม่มีความหมายแฝง หมอส่องลูกแก้วแล้ว เลิกแคปให้เพื่อนวิเคราะห์ได้", en: "They replied “ok”. It means ok. I checked the crystal ball, so stop sending screenshots to friends." },
    look: { th: "สระผมให้หัวโล่ง ปิดไปสัก 37 แท็บ", en: "A good wash to close 37 of those tabs." },
    ban: { th: "ห้ามคิดเรื่องปี 2560 ตอนตีสอง", en: "No replaying 2017 at 2 am." },
    service: BLOW_DRY,
    meters: [{ th: "ความคิดมาก", en: "Overthinking", value: 97 }, { th: "เรื่องที่เกิดขึ้นจริง", en: "Things that really happened", value: 4 }],
  },
  {
    id: "sun", name: "The Sun", image: "The-Sun.png",
    title: { th: "วันที่คุณคือแดด คนอื่นคือครีมกันแดด", en: "You're the sun. Everyone needs SPF." },
    reading: { th: "พลังบวกล้นจนแจกได้ เหมาะกับนัดเพื่อนและถ่ายรูป คาดว่าวันนี้ถ่าย 200 รูป ได้ใช้ 1 รูป", en: "So much good energy you can share it. Great for photos: expect to take 200 and keep one." },
    look: { th: "สีผมโทนอุ่น ออกแดดแล้วสวยเหมือนมีทีมไฟ", en: "A warm tone that looks professionally lit in daylight." },
    ban: { th: "ห้ามลงรูปกลุ่มที่ตัวเองสวยอยู่คนเดียว", en: "Don't post the group photo where only you look good." },
    service: COLOUR,
    meters: [{ th: "ความเด่น", en: "Main-character energy", value: 100 }, { th: "ความถ่อมตัว", en: "Modesty", value: 9 }],
  },
  {
    id: "world", name: "The World", image: "The-World.png",
    title: { th: "วันที่ควรได้มงกุฎ แต่ได้ประชุม", en: "You deserve a crown. You got a meeting." },
    reading: { th: "คุณมาไกลมากแล้วจริง ๆ ถ้าไม่มีใครชม หมอชมเอง เก่งมาก เก่งแบบแมวเปิดประตูเองได้", en: "You've come so far. If nobody says it, I will: well done. As impressive as a cat opening a door." },
    look: { th: "ให้รางวัลใหญ่กับตัวเอง พาผมไปทำเคราตินสักครั้ง", en: "Give yourself a big reward: a keratin day." },
    ban: { th: "ห้ามพูดว่า “แค่โชคดี” โชคไม่ได้ทำงานแทนคุณ", en: "Don't say “just lucky”. Luck didn't do the work." },
    service: { th: "Davines เคราติน ทรีทเม้นท์", en: "Davines Keratin Treatment" },
    meters: [{ th: "ความสำเร็จ", en: "Achievement", value: 95 }, { th: "ความอยากลาพักร้อน", en: "Wants a holiday", value: 100 }],
  },
];

export const fortuneById = (id: string | undefined) => HAIR_FORTUNES.find((f) => f.id === id) ?? null;

/** Every card this customer has opened, by Bangkok day: { "2026-12-18": "sun" }. */
export type FortuneDraws = Record<string, string>;

/** Bangkok calendar day, "YYYY-MM-DD" (fixed UTC+7, no locale data involved). */
export const fortuneDay = (now = new Date()) => new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

export function previousDay(day: string) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/** Days in a row up to today; still alive today if yesterday's card was opened. */
export function fortuneStreak(draws: FortuneDraws, today: string) {
  let day = draws[today] ? today : previousDay(today);
  let n = 0;
  while (draws[day]) { n++; day = previousDay(day); }
  return n;
}

export const collectedIds = (draws: FortuneDraws) => new Set(Object.values(draws).filter((id) => fortuneById(id)));

/** Small seeded generator, so the same person sees the same deal all day. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rand: () => number) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const DEAL_SIZE = 5;

/**
 * Today's five face-down cards. Never yesterday's card, and up to three are ones
 * the customer hasn't collected, so finishing the album doesn't take forever.
 */
export function dealFortunes(userId: string, day: string, draws: FortuneDraws): HairFortune[] {
  const rand = seeded(`${userId}|${day}`);
  const past = Object.fromEntries(Object.entries(draws).filter(([d]) => d < day));
  const owned = collectedIds(past);
  const pool = shuffle(HAIR_FORTUNES.filter((f) => f.id !== past[previousDay(day)]), rand);
  const fresh = pool.filter((f) => !owned.has(f.id)).slice(0, 3);
  const rest = pool.filter((f) => !fresh.includes(f));
  return shuffle([...fresh, ...rest.slice(0, DEAL_SIZE - fresh.length)], rand);
}

/** Two digits for fun, the same all day. */
export function luckyNumber(userId: string, day: string) {
  return String(Math.floor(seeded(`lucky|${userId}|${day}`)() * 100)).padStart(2, "0");
}
