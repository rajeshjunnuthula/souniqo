-- CreateEnum
CREATE TYPE "userStatus" AS ENUM ('active', 'disabled');

-- CreateEnum
CREATE TYPE "musicProvider" AS ENUM ('audius');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "status" "userStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "userSessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "rotatedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),

    CONSTRAINT "userSessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tracks" (
    "id" UUID NOT NULL,
    "provider" "musicProvider" NOT NULL,
    "providerTrackId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "artistName" TEXT NOT NULL,
    "albumName" TEXT,
    "artworkUrl" TEXT,
    "durationMs" INTEGER NOT NULL,
    "genre" TEXT,
    "isStreamable" BOOLEAN NOT NULL,
    "metadataUpdatedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tracks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_emailNormalized_key" ON "users"("emailNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "userSessions_refreshTokenHash_key" ON "userSessions"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "userSessions_userId_idx" ON "userSessions"("userId");

-- CreateIndex
CREATE INDEX "userSessions_familyId_idx" ON "userSessions"("familyId");

-- CreateIndex
CREATE INDEX "userSessions_expiresAt_idx" ON "userSessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "tracks_provider_providerTrackId_key" ON "tracks"("provider", "providerTrackId");

-- AddForeignKey
ALTER TABLE "userSessions" ADD CONSTRAINT "userSessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity rules Prisma cannot model, enforced by Postgres itself.
-- Emails are stored normalized (trimmed, lowercase) so "A@x.com" and "a@x.com" can never be two accounts.
ALTER TABLE "users" ADD CONSTRAINT "users_emailNormalized_normalized_check"
  CHECK ("emailNormalized" <> '' AND "emailNormalized" = lower(btrim("emailNormalized")));

ALTER TABLE "tracks" ADD CONSTRAINT "tracks_durationMs_nonnegative_check"
  CHECK ("durationMs" >= 0);
