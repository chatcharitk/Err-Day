-- Coupons that can be booked online with a code, limited per day and to
-- chosen services / branches (first: FREEFLOW partner campaign, Dec 2026).
ALTER TABLE "CouponCampaign" ADD COLUMN "serviceIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "CouponCampaign" ADD COLUMN "branchIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "CouponCampaign" ADD COLUMN "bookable" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CouponCampaign" ADD COLUMN "dailyLimit" INTEGER;

ALTER TABLE "Booking" ADD COLUMN "couponCampaignId" TEXT;
CREATE INDEX "Booking_couponCampaignId_date_idx" ON "Booking"("couponCampaignId", "date");
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_couponCampaignId_fkey" FOREIGN KEY ("couponCampaignId") REFERENCES "CouponCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
