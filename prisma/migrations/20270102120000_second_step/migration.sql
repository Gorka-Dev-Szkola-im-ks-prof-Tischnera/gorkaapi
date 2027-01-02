-- The optional code from an authenticator app. A row means it is turned on.
CREATE TABLE "second_steps" (
    "studentId" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "lastStep" INTEGER NOT NULL,
    "recoveryCodes" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "second_steps_pkey" PRIMARY KEY ("studentId")
);

ALTER TABLE "second_steps" ADD CONSTRAINT "second_steps_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
