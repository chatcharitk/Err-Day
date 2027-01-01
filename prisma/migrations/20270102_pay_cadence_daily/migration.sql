-- Pay round: staff can also be paid their base every day.
ALTER TYPE "PayCadence" ADD VALUE IF NOT EXISTS 'DAILY';
