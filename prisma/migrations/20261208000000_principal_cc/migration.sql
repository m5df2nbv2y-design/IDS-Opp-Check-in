-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "principalCcEmail" TEXT,
ADD COLUMN     "principalCcName" TEXT;

-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "ccEmail" TEXT,
ADD COLUMN     "ccName" TEXT;
