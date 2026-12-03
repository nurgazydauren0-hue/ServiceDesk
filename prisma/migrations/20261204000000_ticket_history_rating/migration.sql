-- Ticket history (TicketEvent) and the author's rating of the solution (TicketRating).
-- Additive only: existing tables and rows are not changed.
-- CreateEnum
CREATE TYPE "TicketEventType" AS ENUM ('CREATED', 'STATUS_CHANGED', 'PRIORITY_CHANGED', 'CATEGORY_CHANGED', 'ASSIGNEE_CHANGED', 'DETAILS_CHANGED', 'PARTICIPANT_JOINED', 'PARTICIPANT_LEFT', 'SUPPORT_REQUESTED', 'RATED');

-- CreateTable
CREATE TABLE "TicketEvent" (
    "id" SERIAL NOT NULL,
    "ticketId" INTEGER NOT NULL,
    "actorId" TEXT,
    "type" "TicketEventType" NOT NULL,
    "fromValue" VARCHAR(200),
    "toValue" VARCHAR(200),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- One-to-one with Ticket: the primary key is also the foreign key.
CREATE TABLE "TicketRating" (
    "ticketId" INTEGER NOT NULL,
    "score" SMALLINT NOT NULL,
    "comment" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TicketRating_pkey" PRIMARY KEY ("ticketId"),
    CONSTRAINT "TicketRating_score_check" CHECK ("score" BETWEEN 1 AND 5)
);

-- CreateIndex
CREATE INDEX "TicketEvent_ticketId_createdAt_idx" ON "TicketEvent"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "TicketEvent_actorId_idx" ON "TicketEvent"("actorId");

-- AddForeignKey
ALTER TABLE "TicketEvent" ADD CONSTRAINT "TicketEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEvent" ADD CONSTRAINT "TicketEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketRating" ADD CONSTRAINT "TicketRating_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: the history of existing tickets starts with facts already stored in the database.
INSERT INTO "TicketEvent" ("ticketId", "actorId", "type", "createdAt")
SELECT "id", "createdById", 'CREATED', "createdAt" FROM "Ticket";

INSERT INTO "TicketEvent" ("ticketId", "actorId", "type", "createdAt")
SELECT "ticketId", "userId", 'PARTICIPANT_JOINED', "joinedAt" FROM "TicketParticipant";

INSERT INTO "TicketEvent" ("ticketId", "actorId", "type", "toValue", "createdAt")
SELECT "ticketId", "authorId", 'SUPPORT_REQUESTED', "type"::text, "createdAt" FROM "SupportRequest";
