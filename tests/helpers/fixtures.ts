import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { OAuthClient, Student } from '@prisma/client';
import { prisma } from '../../src/db.js';
import { hashPassword } from '../../src/lib/password.js';

export const TEST_PASSWORD = 'a long enough password';

export const createStudent = async (
  overrides: Partial<Pick<Student, 'email' | 'username' | 'displayName' | 'class'>> = {},
): Promise<Student> =>
  prisma.student.create({
    data: {
      email: overrides.email ?? 'jan.kowalski@school.pl',
      username: overrides.username ?? 'jank',
      displayName: overrides.displayName ?? 'Jan Kowalski',
      class: overrides.class ?? '3b',
      emailVerifiedAt: new Date(),
      passwordHash: await hashPassword(TEST_PASSWORD),
    },
  });

export const createClient = async (
  overrides: {
    clientId?: string;
    redirectUris?: string[];
    name?: string;
    isFirstParty?: boolean;
  } = {},
): Promise<{ client: OAuthClient; secret: string }> => {
  const secret = randomBytes(32).toString('base64url');
  const client = await prisma.oAuthClient.create({
    data: {
      clientId: overrides.clientId ?? 'test-client',
      clientSecretHash: await argon2.hash(secret, { type: argon2.argon2id }),
      name: overrides.name ?? 'Test Client',
      redirectUris: overrides.redirectUris ?? ['http://localhost:3001/callback'],
      isFirstParty: overrides.isFirstParty ?? false,
    },
  });
  return { client, secret };
};

export type Pkce = { verifier: string; challenge: string };

export const pkce = (): Pkce => {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
};

export const basicAuth = (clientId: string, secret: string): string =>
  `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`).toString('base64')}`;
