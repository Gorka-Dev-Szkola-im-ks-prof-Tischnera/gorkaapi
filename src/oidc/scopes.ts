/**
 * The scopes GorkaAPI supports, and what each one means in words a fifteen
 * year old reading the consent screen will actually understand.
 */
export const SUPPORTED_SCOPES = ['openid', 'profile', 'email', 'class', 'offline_access'] as const;

export type SupportedScope = (typeof SUPPORTED_SCOPES)[number];

export const SCOPE_CLAIMS: Record<string, string[]> = {
  openid: ['sub'],
  profile: ['username', 'displayName'],
  email: ['email', 'email_verified'],
  class: ['class', 'role', 'graduated'],
};

const DESCRIPTIONS: Record<string, string> = {
  openid: 'Know that this is you, using an anonymous account number',
  profile: 'See your username and display name',
  email: 'See your school email address and whether it is verified',
  class: 'See your class, your role at school and whether you have graduated',
  offline_access: 'Stay signed in to this app without asking you again',
};

/** Plain-language lines for the consent screen, in a stable order. */
export const describeScopes = (scope: string): { name: string; description: string }[] => {
  const requested = new Set(scope.split(' ').filter(Boolean));
  return SUPPORTED_SCOPES.filter((name) => requested.has(name)).map((name) => ({
    name,
    description: DESCRIPTIONS[name] ?? name,
  }));
};
