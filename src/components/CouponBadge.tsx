/**
 * "🎁 FREEFLOW" — the booking uses a special code (Booking.couponCampaignId):
 * booked online with it, or redeemed at POS. Same look on every booking list.
 */
export interface BookingCoupon { code: string; name: string }

const SIZE = {
  xs: "text-[9px] px-1 leading-[14px]",
  sm: "text-[10px] px-1.5 py-0.5",
  md: "text-xs px-2 py-0.5",
  lg: "text-sm px-2.5 py-1",
} as const;

export default function CouponBadge({ coupon, size = "sm" }: { coupon: BookingCoupon; size?: keyof typeof SIZE }) {
  return (
    <span
      title={`ใช้สิทธิ์พิเศษ ${coupon.code} · ${coupon.name}`}
      className={`inline-flex items-center gap-0.5 rounded-full font-bold whitespace-nowrap flex-shrink-0 align-middle ${SIZE[size]}`}
      style={{ background: "#EDE9FE", color: "#5B21B6", border: "1px solid #C4B5FD" }}
    >
      🎁 {coupon.code}
    </span>
  );
}
