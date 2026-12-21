import { describe, expect, it } from 'vitest';
import { loadJwks } from '../src/env.js';
import { errorText } from '../src/lib/error-text.js';
import { HttpError } from '../src/lib/http.js';
import type { Translator } from '../src/lib/i18n.js';

describe('loadJwks', () => {
  it('refuses to fall back to a key file in production', () => {
    expect(() => loadJwks({ JWKS: '', JWKS_PATH: './jwks.json', isProduction: true })).toThrow(
      /Production must pass them in JWKS/,
    );
  });

  it('takes the keys from JWKS in production', () => {
    const keys = loadJwks({ JWKS: '[{"kty":"RSA"}]', JWKS_PATH: './nope.json', isProduction: true });
    expect(keys).toHaveLength(1);
  });
});

describe('errorText', () => {
  const t = ((key: string) => key) as unknown as Translator;

  it('never shows an internal error message to a student', () => {
    const leak = new Error("Can't reach database server at internal-db.railway.internal:5432");
    expect(errorText(t, leak)).toBe('error.generic');
  });

  it('still shows the message of an error we threw on purpose', () => {
    expect(errorText(t, new HttpError(400, 'no_such_key_here', 'Pick a shorter name.'))).toBe('Pick a shorter name.');
  });
});
