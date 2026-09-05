import { describe, expect, it } from 'vitest';
import {
  checkSchoolEmail,
  isAllowedDomain,
  maskEmail,
  normaliseEmail,
  parseEmail,
} from '../src/lib/email.js';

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

// The school's real domain is itself a subdomain of nowotarski.edu.pl, which
// makes a sloppy suffix check unusually dangerous here: it would hand an
// account to anyone at the parent domain, or at any lookalike below it.
describe('the real school domain', () => {
  const SCHOOL = ['lo2rabka.nowotarski.edu.pl'];

  it('accepts a real school address', () => {
    expect(checkSchoolEmail('jan.kowalski@lo2rabka.nowotarski.edu.pl', SCHOOL)).toEqual({
      ok: true,
      email: 'jan.kowalski@lo2rabka.nowotarski.edu.pl',
      domain: 'lo2rabka.nowotarski.edu.pl',
    });
  });

  it('keeps dots in the local part, because this is not gmail', () => {
    // Microsoft 365 treats jan.kowalski and jankowalski as different mailboxes.
    expect(normaliseEmail('Jan.Kowalski@LO2Rabka.Nowotarski.Edu.PL')).toBe(
      'jan.kowalski@lo2rabka.nowotarski.edu.pl',
    );
  });

  it('still strips a plus alias, so one mailbox cannot become many accounts', () => {
    expect(normaliseEmail('jan.kowalski+alt@lo2rabka.nowotarski.edu.pl')).toBe(
      'jan.kowalski@lo2rabka.nowotarski.edu.pl',
    );
  });

  it('rejects the parent domain and every lookalike', () => {
    for (const email of [
      'someone@nowotarski.edu.pl',
      'someone@edu.pl',
      'someone@lo2rabka.nowotarski.edu.pl.attacker.pl',
      'someone@x.lo2rabka.nowotarski.edu.pl',
      'someone@lo2rabka-nowotarski.edu.pl',
      'someone@lo2rabka.nowotarski.edu.pl.',
      'someone@notlo2rabka.nowotarski.edu.pl',
    ]) {
      expect(checkSchoolEmail(email, SCHOOL).ok, email).toBe(false);
    }
  });
});

describe('maskEmail', () => {
  it('shows the first three characters and hides the rest', () => {
    expect(maskEmail('kukula.konrad@lo2rabka.nowotarski.edu.pl')).toBe(
      'kuk•••@lo2rabka.nowotarski.edu.pl',
    );
    expect(maskEmail('jan.kowalski@school.pl')).toBe('jan•••@school.pl');
  });

  it('keeps the domain readable so people can tell it went to school mail', () => {
    expect(maskEmail('jan.kowalski@school.pl')).toContain('@school.pl');
  });

  it('never reveals a whole short local part', () => {
    expect(maskEmail('ab@school.pl')).toBe('a•••@school.pl');
  });

  it('uses a fixed mask, so the local part length does not leak', () => {
    const short = maskEmail('abcd@school.pl');
    const long = maskEmail('abcdefghijklmnop@school.pl');
    expect(short.split('@')[0]).toHaveLength(long.split('@')[0]!.length);
  });

  it('does not fall apart on something that is not an address', () => {
    expect(maskEmail('notanemail')).toBe('•••');
    expect(maskEmail('')).toBe('•••');
  });
});
