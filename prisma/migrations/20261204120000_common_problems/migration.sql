-- A reusable catalog of recurring issues, linked optionally to individual tickets.
-- Additive only: existing tickets and rows remain unchanged.
CREATE TYPE "CommonProblemStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');

CREATE TABLE "CommonProblem" (
    "id" SERIAL NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT NOT NULL,
    "solution" TEXT,
    "status" "CommonProblemStatus" NOT NULL DEFAULT 'OPEN',
    "categoryId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "CommonProblem_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Ticket" ADD COLUMN "commonProblemId" INTEGER;

CREATE INDEX "CommonProblem_status_createdAt_idx" ON "CommonProblem"("status", "createdAt");
CREATE INDEX "CommonProblem_categoryId_idx" ON "CommonProblem"("categoryId");
CREATE INDEX "CommonProblem_createdById_idx" ON "CommonProblem"("createdById");
CREATE INDEX "Ticket_commonProblemId_idx" ON "Ticket"("commonProblemId");

ALTER TABLE "CommonProblem" ADD CONSTRAINT "CommonProblem_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CommonProblem" ADD CONSTRAINT "CommonProblem_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_commonProblemId_fkey"
    FOREIGN KEY ("commonProblemId") REFERENCES "CommonProblem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
