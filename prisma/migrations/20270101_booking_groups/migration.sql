-- Group booking: one person books for several people, or for a friend.
-- Only adds tables and empty columns; existing bookings are untouched.
CREATE TABLE "BookingGroup" (
    "id" TEXT NOT NULL,
    "bookerId" TEXT NOT NULL,
    "attending" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookingGroup_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BookingGroup_bookerId_idx" ON "BookingGroup"("bookerId");
ALTER TABLE "BookingGroup" ADD CONSTRAINT "BookingGroup_bookerId_fkey" FOREIGN KEY ("bookerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FriendLookup" (
    "lineUserId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "FriendLookup_pkey" PRIMARY KEY ("lineUserId", "day")
);

ALTER TABLE "Booking" ADD COLUMN "groupId" TEXT, ADD COLUMN "guestName" TEXT;
CREATE INDEX "Booking_groupId_idx" ON "Booking"("groupId");
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "BookingGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
