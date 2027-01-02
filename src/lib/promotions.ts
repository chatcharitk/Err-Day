import { memberPriceApplies, type MemberPricing } from "@/lib/member-scope";

/**
 * Short-lived, date-bound salon promotions.
 *
 * Prices are deliberately calculated at checkout/booking time instead of
 * changing the catalogue. This preserves the normal price and makes each
 * promotion stop automatically at the end of its advertised dates.
 *
 * A promotion applies to the APPOINTMENT date (the day the service is
 * performed), so a customer booking today for a date inside the window gets
 * the promo price and one booking today for a date after it does not.
 * To add a campaign: append an entry to PROMOTIONS — every pricing path
 * (customer booking, booking API, customer edit, both POS screens) reads it.
 */
export interface ServicePromotion {
  serviceId: string;
  /** Inclusive Bangkok calendar dates, "YYYY-MM-DD". */
  startsOn: string;
  endsOn: string;
  /** Promo price for non-members, satang. */
  regularPrice: number;
  /** Promo price for active members, satang. */
  memberPrice: number;
  labelTh: string;
  labelEn: string;
}

export const DAVINES_SPA_PROMOTION = {
  serviceId: "svc-davines-spa",
  startsOn: "2026-08-07",
  endsOn: "2026-08-09",
  regularPrice: 78_800,
  memberPrice: 68_800,
  labelTh: "โปร 7–9 ส.ค. 2569",
  labelEn: "Promo 7–9 Aug 2026",
} as const satisfies ServicePromotion;

/** Regular price ฿990 / member ฿890 (launch promo ฿790/฿690 ended 31 Oct 2026) — set per branch in the services admin. */
export const PJOLI_TREATMENT_SERVICE_ID = "svc-pjoli-treatment";

/** 11.11 one-day price for treatments done on the day itself. Customers who
 *  want it later buy the prepaid voucher (svc-voucher-pjoli-1111, packages.ts). */
export const PJOLI_1111_PROMOTION = {
  serviceId: PJOLI_TREATMENT_SERVICE_ID,
  startsOn: "2026-11-11",
  endsOn: "2026-11-11",
  regularPrice: 81_100,
  memberPrice: 71_100,
  labelTh: "โปร 11.11",
  labelEn: "11.11 promo",
} as const satisfies ServicePromotion;

/** 12.12 — PJOLI Treatment for appointments 10–13 Dec 2026 (list ฿990 / member ฿890). */
export const PJOLI_1212_PROMOTION = {
  serviceId: PJOLI_TREATMENT_SERVICE_ID,
  startsOn: "2026-12-10",
  endsOn: "2026-12-13",
  regularPrice: 81_200,
  memberPrice: 71_200,
  labelTh: "โปร 12.12 · 10–13 ธ.ค. 2569",
  labelEn: "12.12 promo · 10–13 Dec 2026",
} as const satisfies ServicePromotion;

/** Energizing shampoo + Let It Go Circle mask + cooling gel eye mask (list ฿1,080 / member ฿900). */
export const ENERGIZING_CIRCLE_SERVICE_ID = "svc-energizing-circle";

/** Winter promo for appointments 10–31 Dec 2026. */
export const ENERGIZING_CIRCLE_PROMOTION = {
  serviceId: ENERGIZING_CIRCLE_SERVICE_ID,
  startsOn: "2026-12-10",
  endsOn: "2026-12-31",
  regularPrice: 90_000,
  memberPrice: 75_000,
  labelTh: "โปรหนาว · 10–31 ธ.ค. 2569",
  labelEn: "Winter promo · 10–31 Dec 2026",
} as const satisfies ServicePromotion;

export const PROMOTIONS: readonly ServicePromotion[] = [
  DAVINES_SPA_PROMOTION,
  PJOLI_1111_PROMOTION,
  PJOLI_1212_PROMOTION,
  ENERGIZING_CIRCLE_PROMOTION,
];

/**
 * Promotions that get a highlighted card at the top of the online booking page
 * (the card is the one place to pick that service while the campaign runs).
 * Shown until the promotion's last day, in this order. Copy is bilingual;
 * `\n` in a title is a line break. To advertise a new promotion, add its
 * PROMOTIONS entry above and a card here.
 */
export interface PromoCampaignCard {
  promotion: ServicePromotion;
  badgeTh: string;  badgeEn: string;
  titleTh: string;  titleEn: string;
  subTh?: string;   subEn?: string;
  noteTh: string;   noteEn: string;
}

export const PROMO_CAMPAIGNS: readonly PromoCampaignCard[] = [
  {
    promotion: PJOLI_1212_PROMOTION,
    badgeTh: "โปร 12.12 · 10–13 ธันวาคม 2569",
    badgeEn: "12.12 promo · 10–13 December 2026",
    titleTh: "PJOLI Treatment",
    titleEn: "PJOLI Treatment",
    noteTh: "ใช้สิทธิ์ได้เฉพาะคิววันที่ 10–13 ธันวาคม",
    noteEn: "Valid for appointments on 10–13 December only",
  },
  {
    promotion: ENERGIZING_CIRCLE_PROMOTION,
    badgeTh: "โปรหนาว · 10–31 ธันวาคม 2569",
    badgeEn: "Winter promo · 10–31 December 2026",
    titleTh: "Energizing +\nLet It Go Circle",
    titleEn: "Energizing +\nLet It Go Circle",
    subTh: "พร้อมเจลเย็นปิดตา",
    subEn: "with a cooling gel eye mask",
    noteTh: "ใช้สิทธิ์ได้เฉพาะคิววันที่ 10–31 ธันวาคม",
    noteEn: "Valid for appointments on 10–31 December only",
  },
];

function toDateKey(value: Date | string): string {
  if (typeof value === "string") return value.slice(0, 10);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

/** The promotion covering this service on this appointment day, or null. */
export function getServicePromotion(
  serviceId: string,
  appointmentDate: Date | string,
): ServicePromotion | null {
  const day = toDateKey(appointmentDate);
  return PROMOTIONS.find(
    (p) => p.serviceId === serviceId && day >= p.startsOn && day <= p.endsOn,
  ) ?? null;
}

/**
 * The service's promotion that is running now or still to come (null once it
 * has ended) — for advertising it on the service list before a date is chosen.
 */
export function getCurrentOrUpcomingPromotion(
  serviceId: string,
  today: Date | string,
): ServicePromotion | null {
  const day = toDateKey(today);
  return PROMOTIONS.find((p) => p.serviceId === serviceId && day <= p.endsOn) ?? null;
}

/** Returns the special price in satang, or null when this is not a promo day. */
export function getPromotionServicePrice(
  serviceId: string,
  appointmentDate: Date | string,
  isMember: MemberPricing,
): number | null {
  const promo = getServicePromotion(serviceId, appointmentDate);
  if (!promo) return null;
  return memberPriceApplies(isMember, serviceId) ? promo.memberPrice : promo.regularPrice;
}

export function isDavinesSpaPromotionDay(appointmentDate: Date | string): boolean {
  return getPromotionServicePrice(DAVINES_SPA_PROMOTION.serviceId, appointmentDate, false) != null;
}

/**
 * Price (satang) of one service on an appointment day — the single rule every
 * pricing path should use: a running promotion wins, else the member price for
 * members (never above list), else list price. `memberPrice` is the service's
 * resolved member rate (fixed or % discount), or null when it has none.
 */
export function resolveServicePrice(opts: {
  serviceId: string;
  appointmentDate: Date | string;
  listPrice: number;
  memberPrice: number | null;
  isMember: MemberPricing;
}): number {
  const promo = getPromotionServicePrice(opts.serviceId, opts.appointmentDate, opts.isMember);
  if (promo != null) return promo;
  if (memberPriceApplies(opts.isMember, opts.serviceId) && opts.memberPrice != null) return Math.min(opts.listPrice, opts.memberPrice);
  return opts.listPrice;
}
