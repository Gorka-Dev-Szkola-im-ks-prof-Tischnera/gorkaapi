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
  class: ['class', 'class_verified', 'role', 'graduated'],
};
/**
 * Scope names in a stable order, for the consent screen. The wording lives in
 * the i18n dictionary under `scope.<name>` so it can be shown in Polish.
 */
export const describeScopes = (scope: string): { name: string; key: string }[] => {
  const requested = new Set(scope.split(' ').filter(Boolean));
  return SUPPORTED_SCOPES.filter((name) => requested.has(name)).map((name) => ({
    name,
    key: `scope.${name}`,
  }));
};
