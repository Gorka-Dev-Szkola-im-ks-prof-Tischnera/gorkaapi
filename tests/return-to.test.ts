import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RETURN_TO,
  loginHref,
  registerHref,
  returnPath,
  safeReturnTo,
} from '../src/lib/return-to.js';

describe('reading a return path', () => {
  it('accepts a path on this site', () => {
    expect(returnPath('/account')).toBe('/account');
    expect(returnPath('/interaction/AbC-123')).toBe('/interaction/AbC-123');
    expect(returnPath('/dev/apps?new=1')).toBe('/dev/apps?new=1');
  });

  it('refuses anything a browser would resolve somewhere else', () => {
    // The first two are the ones worth having a test for: both start with a
    // slash, and both leave the site.
    for (const value of [
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      'account',
      '',
    ]) {
      expect(returnPath(value), value).toBeNull();
    }
  });

  it('refuses a control character, which is a header split and not a path', () => {
    expect(returnPath('/account\nLocation: https://evil.example')).toBeNull();
  });

  it('refuses a value that is not a string, or is longer than ours ever are', () => {
    expect(returnPath(undefined)).toBeNull();
    expect(returnPath(['/account'])).toBeNull();
    expect(returnPath(`/${'x'.repeat(512)}`)).toBeNull();
  });

  it('falls back to the account page where there has to be an answer', () => {
    expect(safeReturnTo('/dev/apps')).toBe('/dev/apps');
    expect(safeReturnTo('//evil.example')).toBe(DEFAULT_RETURN_TO);
    expect(safeReturnTo(undefined)).toBe(DEFAULT_RETURN_TO);
  });
});

describe('the links between signing in and registering', () => {
  it('carries a real destination and leaves the default one implicit', () => {
    expect(registerHref('/interaction/abc')).toBe('/register?returnTo=%2Finteraction%2Fabc');
    expect(loginHref('/interaction/abc')).toBe('/login?returnTo=%2Finteraction%2Fabc');
    expect(registerHref(DEFAULT_RETURN_TO)).toBe('/register');
    expect(loginHref(null)).toBe('/login');
  });

  it('never carries a destination it would refuse to follow', () => {
    expect(registerHref('//evil.example')).toBe('/register');
    expect(loginHref('https://evil.example')).toBe('/login');
  });
});
