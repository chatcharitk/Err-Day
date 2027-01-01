-- วันหยุดประจำ: weekdays this person is normally off (0 = Sunday … 6 = Saturday).
ALTER TABLE "Staff" ADD COLUMN "weeklyOff" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
