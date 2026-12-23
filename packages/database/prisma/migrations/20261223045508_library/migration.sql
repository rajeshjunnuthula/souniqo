-- CreateTable
CREATE TABLE "playlists" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "playlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "playlistTracks" (
    "playlistId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "playlistTracks_pkey" PRIMARY KEY ("playlistId","trackId")
);

-- CreateTable
CREATE TABLE "userTrackLikes" (
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "userTrackLikes_pkey" PRIMARY KEY ("userId","trackId")
);

-- CreateTable
CREATE TABLE "userTrackPlays" (
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "lastPlayedAt" TIMESTAMPTZ(3) NOT NULL,
    "playCount" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "userTrackPlays_pkey" PRIMARY KEY ("userId","trackId")
);

-- CreateIndex
CREATE INDEX "playlists_ownerId_updatedAt_idx" ON "playlists"("ownerId", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "userTrackLikes_userId_createdAt_trackId_idx" ON "userTrackLikes"("userId", "createdAt" DESC, "trackId" DESC);

-- CreateIndex
CREATE INDEX "userTrackPlays_userId_lastPlayedAt_trackId_idx" ON "userTrackPlays"("userId", "lastPlayedAt" DESC, "trackId" DESC);

-- AddForeignKey
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlistTracks" ADD CONSTRAINT "playlistTracks_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "playlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "playlistTracks" ADD CONSTRAINT "playlistTracks_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "userTrackLikes" ADD CONSTRAINT "userTrackLikes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "userTrackLikes" ADD CONSTRAINT "userTrackLikes_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "userTrackPlays" ADD CONSTRAINT "userTrackPlays_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "userTrackPlays" ADD CONSTRAINT "userTrackPlays_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity rules Prisma cannot model, enforced by Postgres itself.

-- A playlist name is 1 to 100 characters with no spaces at either end (the API trims it first).
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_name_check"
  CHECK (char_length("name") BETWEEN 1 AND 100 AND "name" = btrim("name"));

-- Positions start at 0. No two songs in a playlist share one. The rule is checked when the
-- transaction ends (DEFERRABLE INITIALLY DEFERRED), so a single statement can shuffle several
-- rows through a temporary overlap. This also gives the (playlistId, position) index that
-- reading a playlist in order uses.
ALTER TABLE "playlistTracks" ADD CONSTRAINT "playlistTracks_position_check"
  CHECK ("position" >= 0);

ALTER TABLE "playlistTracks" ADD CONSTRAINT "playlistTracks_playlistId_position_key"
  UNIQUE ("playlistId", "position") DEFERRABLE INITIALLY DEFERRED;

-- A song that is in the list has been played at least once.
ALTER TABLE "userTrackPlays" ADD CONSTRAINT "userTrackPlays_playCount_check"
  CHECK ("playCount" >= 1);
