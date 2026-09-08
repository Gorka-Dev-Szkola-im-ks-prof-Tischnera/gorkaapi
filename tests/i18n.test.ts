import { describe, expect, it } from 'vitest';
import { DEFAULT_LANG, fromAcceptLanguage, isLang, keys, translate } from '../src/lib/i18n.js';

describe('language selection', () => {
  it('defaults to Polish', () => {
    expect(DEFAULT_LANG).toBe('pl');
  });

  it('recognises only the languages we ship', () => {
    expect(isLang('pl')).toBe(true);
    expect(isLang('en')).toBe(true);
    expect(isLang('de')).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });

  it('reads Accept-Language, highest q first', () => {
    expect(fromAcceptLanguage('pl-PL,pl;q=0.9,en;q=0.8')).toBe('pl');
    expect(fromAcceptLanguage('en-GB,en;q=0.9')).toBe('en');
    expect(fromAcceptLanguage('de,en;q=0.7')).toBe('en');
    expect(fromAcceptLanguage('de-DE')).toBeNull();
    expect(fromAcceptLanguage(undefined)).toBeNull();
  });
});

describe('translation', () => {
  it('returns Polish for pl and English for en', () => {
    expect(translate('pl', 'consent.allow')).toBe('Zezwól');
    expect(translate('en', 'consent.allow')).toBe('Allow');
  });

  it('fills placeholders', () => {
    expect(translate('pl', 'register.step', { n: 2 })).toBe('krok 2 z 3');
    expect(translate('en', 'register.step', { n: 2 })).toBe('step 2 of 3');
    expect(translate('pl', 'error.invalid_code', { left: 3 })).toContain('3');
  });

  it('falls back to English, then to the key itself', () => {
    expect(translate('pl', 'no.such.key')).toBe('no.such.key');
  });

  it('has an English entry for every Polish key, and the reverse', () => {
    // translate() masks a missing key twice (DICTS[lang][key] ?? DICTS.en[key]
    // ?? key), so a hole in one dictionary ships English text on the default
    // language without anyone noticing, or is invisible entirely if the hole
    // is on the English side. Comparing the full key sets is the only way to
    // actually catch that.
    const pl = new Set(keys('pl'));
    const en = new Set(keys('en'));
    expect(pl.size).toBeGreaterThan(0);
    expect(en.size).toBeGreaterThan(0);
    expect([...pl].filter((key) => !en.has(key))).toEqual([]);
    expect([...en].filter((key) => !pl.has(key))).toEqual([]);
  });
});
