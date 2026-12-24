-- AI apps the owner lets work in the system (/api/mcp). New tables only.
CREATE TABLE "AiGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "appName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "connectedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "AiGrant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AiToken" (
    "hash" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "redirectUri" TEXT,
    "challenge" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiToken_pkey" PRIMARY KEY ("hash")
);

CREATE TABLE "AiAction" (
    "id" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiAction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiGrant_userId_idx" ON "AiGrant"("userId");
CREATE INDEX "AiToken_grantId_idx" ON "AiToken"("grantId");
CREATE INDEX "AiAction_createdAt_idx" ON "AiAction"("createdAt");
CREATE INDEX "AiAction_grantId_idx" ON "AiAction"("grantId");

ALTER TABLE "AiGrant" ADD CONSTRAINT "AiGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiToken" ADD CONSTRAINT "AiToken_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "AiGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiAction" ADD CONSTRAINT "AiAction_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "AiGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
