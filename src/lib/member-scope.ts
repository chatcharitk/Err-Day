/**
 * Who pays the member price for what. Client-safe (no Prisma).
 *
 * true          → every service (the 30-day membership, buffet, 5-visit pack)
 * "except-wash" → every service but สระไดร์ (the MEMBER_EXCEPT_WASH_SKU package)
 * false         → list price
 */
export type MemberPricing = boolean | "except-wash";

export const WASH_SERVICE_ID = "svc-walkin";

/** Package row that gives member prices on everything except สระไดร์ until it
 *  expires. Set up per customer by the owner; not sold at the till. */
export const MEMBER_EXCEPT_WASH_SKU = "svc-member-except-wash";

/** Does this customer pay the member price for this service? */
export function memberPriceApplies(member: MemberPricing, serviceId: string | null | undefined): boolean {
  return member === "except-wash" ? serviceId !== WASH_SERVICE_ID : member;
}

/** Read the value back from an API response; anything unknown is no discount. */
export function readMemberPricing(v: unknown): MemberPricing {
  return v === true || v === "except-wash" ? v : false;
}
