CREATE TABLE "oauth_states" (
    "id" TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "metadata" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_states_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "oauth_states_stateHash_key"
ON "oauth_states"("stateHash");

CREATE INDEX "oauth_states_userId_platform_idx"
ON "oauth_states"("userId", "platform");

CREATE INDEX "oauth_states_expiresAt_idx"
ON "oauth_states"("expiresAt");
