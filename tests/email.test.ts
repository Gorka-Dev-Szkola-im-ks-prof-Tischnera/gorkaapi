import { describe, expect, it } from 'vitest';
import { checkSchoolEmail, isAllowedDomain, normaliseEmail, parseEmail } from '../src/lib/email.js';

const ALLOWED = ['school.pl', 'gorka.edu.pl'];

describe('domain allowlist', () => {
  it('accepts an exact domain match', () => {
    expect(isAllowedDomain('school.pl', ALLOWED)).toBe(true);
    expect(isAllowedDomain('SCHOOL.PL', ALLOWED)).toBe(true);
    expect(isAllowedDomain('gorka.edu.pl', ALLOWED)).toBe(true);
  });

  // The bypass this whole check exists to stop.
  it('rejects a subdomain of an allowed domain', () => {
    expect(isAllowedDomain('school.pl.attacker.pl', ALLOWED)).toBe(false);
    expect(checkSchoolEmail('student@school.pl.attacker.pl', ALLOWED)).toEqual({
      ok: false,
      reason: 'domain_not_allowed',
    });
  });

  it('rejects the other shapes an endsWith check would let through', () => {
    for (const domain of [
      'notschool.pl',
      'evilschool.pl',
      'school.pl.evil.com',
      'x.school.pl',
      'school.pl.',
      'aschool.pl',
    ]) {
      expect(isAllowedDomain(domain, ALLOWED), domain).toBe(false);
    }
  });

  it('rejects an address whose display part contains an allowed domain', () => {
    expect(checkSchoolEmail('me@school.pl@attacker.pl', ALLOWED).ok).toBe(false);
    expect(checkSchoolEmail('"me@school.pl"@attacker.pl', ALLOWED).ok).toBe(false);
  });
});

describe('parseEmail', () => {
  it('rejects malformed input', () => {
    for (const input of ['', 'nope', '@school.pl', 'a@', 'a b@school.pl', 'a@@school.pl', 'a@school', '.a@school.pl', 'a..b@school.pl']) {
      expect(parseEmail(input), input).toBeNull();
    }
  });

  it('splits on the last @ and lowercases the domain', () => {
    expect(parseEmail('Jan.Kowalski@School.PL')).toEqual({ local: 'Jan.Kowalski', domain: 'school.pl' });
  });
});

describe('normaliseEmail', () => {
  it('lowercases and strips plus aliases', () => {
    expect(normaliseEmail('Jan.Kowalski+spam@School.pl')).toBe('jan.kowalski@school.pl');
  });

  it('keeps dots on a non-gmail domain', () => {
    expect(normaliseEmail('jan.kowalski@school.pl')).toBe('jan.kowalski@school.pl');
  });

  it('strips dots only on gmail', () => {
    expect(normaliseEmail('jan.kowalski@gmail.com')).toBe('jankowalski@gmail.com');
    expect(normaliseEmail('jan.kowalski+x@googlemail.com')).toBe('jankowalski@googlemail.com');
  });

  it('rejects an address that normalises to an empty local part', () => {
    expect(normaliseEmail('+alias@school.pl')).toBeNull();
  });
});
