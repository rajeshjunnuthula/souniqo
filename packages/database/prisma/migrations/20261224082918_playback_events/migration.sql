-- CreateEnum
CREATE TYPE "playbackEventType" AS ENUM ('started', 'ended');

-- CreateEnum
CREATE TYPE "playbackOutcome" AS ENUM ('completed', 'skipped', 'stopped');

-- CreateTable
CREATE TABLE "playbackEvents" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "type" "playbackEventType" NOT NULL,
    "outcome" "playbackOutcome",
    "listenedMs" INTEGER,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "playbackEvents_pkey" PRIMARY KEY ("userId","id")
);

-- CreateTable
CREATE TABLE "dailyTrackStats" (
    "trackId" UUID NOT NULL,
    "statDate" DATE NOT NULL,
    "playCount" INTEGER NOT NULL DEFAULT 0,
    "completionCount" INTEGER NOT NULL DEFAULT 0,
    "skipCount" INTEGER NOT NULL DEFAULT 0,
    "listenedMs" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "dailyTrackStats_pkey" PRIMARY KEY ("trackId","statDate")
);

-- CreateIndex
CREATE INDEX "playbackEvents_userId_occurredAt_idx" ON "playbackEvents"("userId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "dailyTrackStats_statDate_playCount_idx" ON "dailyTrackStats"("statDate", "playCount" DESC);

-- AddForeignKey
ALTER TABLE "playbackEvents" ADD CONSTRAINT "playbackEvents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playbackEvents" ADD CONSTRAINT "playbackEvents_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dailyTrackStats" ADD CONSTRAINT "dailyTrackStats_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity rules Prisma cannot model, enforced by Postgres itself.

-- Which fields an event has depends on its type: a "started" event has neither an outcome nor a
-- listened time; an "ended" event has both, and the time is not negative.
ALTER TABLE "playbackEvents" ADD CONSTRAINT "playbackEvents_shape_check"
  CHECK (
    ("type" = 'started' AND "outcome" IS NULL AND "listenedMs" IS NULL)
    OR ("type" = 'ended' AND "outcome" IS NOT NULL AND "listenedMs" IS NOT NULL AND "listenedMs" >= 0)
  );

-- Counters only ever go up from zero.
ALTER TABLE "dailyTrackStats" ADD CONSTRAINT "dailyTrackStats_counts_check"
  CHECK ("playCount" >= 0 AND "completionCount" >= 0 AND "skipCount" >= 0 AND "listenedMs" >= 0);
