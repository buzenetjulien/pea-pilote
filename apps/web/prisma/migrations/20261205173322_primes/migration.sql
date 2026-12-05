-- AlterEnum
ALTER TYPE "CashKind" ADD VALUE 'bonus';

-- AlterTable
ALTER TABLE "CashMovement" ADD COLUMN     "bonusId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "bonusId" TEXT;

-- CreateTable
CREATE TABLE "Bonus" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "label" TEXT,
    "dossier" TEXT,
    "answer" TEXT,
    "plan" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bonus_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_bonusId_fkey" FOREIGN KEY ("bonusId") REFERENCES "Bonus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_bonusId_fkey" FOREIGN KEY ("bonusId") REFERENCES "Bonus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
