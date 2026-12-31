-- ค่าคอมแยกตามบริการ: one row per paid piece of work on a bill, and how it is shared between stylists.
CREATE TABLE "CommissionLine" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "serviceId" TEXT,
    "addonId" TEXT,
    "priceSatang" INTEGER NOT NULL DEFAULT 0,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "amountSatang" INTEGER NOT NULL,
    "basis" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CommissionLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CommissionLine_bookingId_idx" ON "CommissionLine"("bookingId");
ALTER TABLE "CommissionLine" ADD CONSTRAINT "CommissionLine_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CommissionShare" (
    "id" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "amountSatang" INTEGER NOT NULL,
    CONSTRAINT "CommissionShare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CommissionShare_lineId_staffId_key" ON "CommissionShare"("lineId", "staffId");
CREATE INDEX "CommissionShare_staffId_idx" ON "CommissionShare"("staffId");
ALTER TABLE "CommissionShare" ADD CONSTRAINT "CommissionShare_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "CommissionLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommissionShare" ADD CONSTRAINT "CommissionShare_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
