-- Plans (Free: one by one, Pro: all at once) and teacher onboarding.
ALTER TABLE "user" ADD COLUMN "plan" TEXT NOT NULL DEFAULT 'FREE';
ALTER TABLE "user" ADD COLUMN "subjects" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "user" ADD COLUMN "gradesTaught" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "user" ADD COLUMN "classesTaught" INTEGER;
ALTER TABLE "user" ADD COLUMN "studentsTaught" INTEGER;
ALTER TABLE "user" ADD COLUMN "onboardedAt" TIMESTAMP(3);
-- Existing teachers have already been using the app: they skip onboarding.
UPDATE "user" SET "onboardedAt" = CURRENT_TIMESTAMP WHERE "onboardedAt" IS NULL;
