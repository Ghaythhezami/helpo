-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "GameKind" ADD VALUE 'FILL_BLANK';
ALTER TYPE "GameKind" ADD VALUE 'SENTENCE_BUILDER';
ALTER TYPE "GameKind" ADD VALUE 'STORY_TRAIL';
ALTER TYPE "GameKind" ADD VALUE 'LETTERS';
ALTER TYPE "GameKind" ADD VALUE 'LISTEN';
ALTER TYPE "GameKind" ADD VALUE 'REVEAL';
ALTER TYPE "GameKind" ADD VALUE 'RUSH';
ALTER TYPE "GameKind" ADD VALUE 'QUIZ_BLOOM';

-- AlterEnum
ALTER TYPE "SessionType" ADD VALUE 'CHALLENGE';

-- AlterTable
ALTER TABLE "activity_session" ADD COLUMN     "challengeMode" TEXT NOT NULL DEFAULT 'TEAMS',
ADD COLUMN     "challengeStatus" TEXT NOT NULL DEFAULT 'LOBBY',
ADD COLUMN     "currentRound" INTEGER NOT NULL DEFAULT -1,
ADD COLUMN     "roundEndsAt" TIMESTAMP(3),
ADD COLUMN     "roundSeconds" INTEGER NOT NULL DEFAULT 120,
ADD COLUMN     "rounds" JSONB,
ADD COLUMN     "teamCount" INTEGER NOT NULL DEFAULT 4;

-- AlterTable
ALTER TABLE "participant" ADD COLUMN     "points" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "team" INTEGER;

-- CreateTable
CREATE TABLE "challenge_round_result" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "secondsLeft" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "challenge_round_result_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "challenge_round_result_sessionId_round_idx" ON "challenge_round_result"("sessionId", "round");

-- CreateIndex
CREATE UNIQUE INDEX "challenge_round_result_participantId_round_key" ON "challenge_round_result"("participantId", "round");

-- AddForeignKey
ALTER TABLE "challenge_round_result" ADD CONSTRAINT "challenge_round_result_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "activity_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challenge_round_result" ADD CONSTRAINT "challenge_round_result_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "participant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
