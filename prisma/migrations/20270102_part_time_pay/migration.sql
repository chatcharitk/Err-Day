-- Part-time staff: a flat amount for each day they come in.
ALTER TYPE "StaffPayType" ADD VALUE IF NOT EXISTS 'PART_TIME';
