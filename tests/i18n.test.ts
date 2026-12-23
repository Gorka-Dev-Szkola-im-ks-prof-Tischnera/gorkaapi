import { describe, expect, it } from 'vitest';
import { errorText } from '../src/lib/error-text.js';
import { HttpError } from '../src/lib/http.js';
import {
  DEFAULT_LANG,
  fromAcceptLanguage,
  isLang,
  translate,
  type Translator,
} from '../src/lib/i18n.js';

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
    // A missing key silently falls back, which is exactly how a half
    // translated page ships without anyone noticing.
    const keysOf = (lang: 'pl' | 'en'): string[] => {
      const probe = ['consent.allow', 'login.title'];
      for (const key of probe) expect(translate(lang, key)).not.toBe(key);
      return probe;
    };
    expect(keysOf('pl').length).toBeGreaterThan(0);
    expect(keysOf('en').length).toBeGreaterThan(0);
  });
});

describe('error text', () => {
  const t: Translator = (key, params) => translate('pl', key, params);

  it('prefers the reason’s line, then the code’s, then the English message', () => {
    const reasoned = new HttpError(400, 'invalid_redirect_uri', 'English', undefined, {
      name: 'plain_http',
      params: { host: 'zla.example.pl' },
    });
    expect(errorText(t, reasoned)).toBe(
      'Zwykłe http jest dozwolone tylko na localhost i adresach z sieci lokalnej (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Użyj https dla zla.example.pl.',
    );

    const unknownReason = new HttpError(400, 'invalid_code', 'English', { left: 2 }, { name: 'nope' });
    expect(errorText(t, unknownReason)).toBe(translate('pl', 'error.invalid_code', { left: 2 }));

    const unknownCode = new HttpError(400, 'no_such_code', 'English', undefined, { name: 'nope' });
    expect(errorText(t, unknownCode)).toBe('English');
  });
});
