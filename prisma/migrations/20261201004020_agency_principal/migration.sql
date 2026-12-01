-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "principalContactId" TEXT;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_principalContactId_fkey" FOREIGN KEY ("principalContactId") REFERENCES "ExternalContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
