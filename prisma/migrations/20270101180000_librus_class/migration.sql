-- Accounts made through Librus have no school email address.
ALTER TABLE "students" ALTER COLUMN "email" DROP NOT NULL;

-- Who the Librus account is (a keyed hash, never the login) and how long the
-- class it confirmed is good for.
ALTER TABLE "students" ADD COLUMN "librusKey" TEXT;
ALTER TABLE "students" ADD COLUMN "classVerifiedAt" TIMESTAMP(3);
ALTER TABLE "students" ADD COLUMN "classVerifiedUntil" TIMESTAMP(3);

CREATE UNIQUE INDEX "students_librusKey_key" ON "students"("librusKey");
