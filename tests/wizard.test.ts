import { describe, expect, it } from 'vitest';
import { CODE_TTL_MS } from '../src/lib/codes.js';
import { errorText, waitText } from '../src/lib/error-text.js';
import { tooManyRequests } from '../src/lib/http.js';
import { translate } from '../src/lib/i18n.js';
import { passwordResetEmail, verificationEmail } from '../src/lib/mailer.js';
import {
  WIZARD_TOTAL_STEPS,
  cleanName,
  finished,
  foldName,
  foldTypedAddress,
  hasNonAsciiLetter,
  prefillEmail,
  progress,
  readWizardContext,
  suggestLocalPart,
  ticketUrl,
  wizardDisplayName,
  wizardHref,
} from '../src/lib/wizard.js';
import { RESET_TTL_MS } from '../src/services/auth.js';

/** The two domains the test environment allows (tests/setup.ts). */
const TWO_DOMAINS = ['school.pl', 'gorka.edu.pl'] as const;
/** The school's real shape: one domain, so a bare local part is enough. */
const ONE_DOMAIN = ['lo2rabka.nowotarski.edu.pl'] as const;

describe('the nazwisko.imie suggestion', () => {
  it('builds lowercase nazwisko.imie', () => {
    expect(suggestLocalPart('Jan', 'Nowak')).toBe('nowak.jan');
  });

  it('folds every Polish letter to plain ASCII, ł included', () => {
    expect(suggestLocalPart('Łukasz', 'Żółć')).toBe('zolc.lukasz');
    expect(foldName('ĄąĆćĘęŁłŃńÓóŚśŹźŻż')).toBe('aaccee' + 'llnnoossz' + 'zzz');
    expect(suggestLocalPart('Zuzanna', 'Świątek')).toBe('swiatek.zuzanna');
    expect(suggestLocalPart('Michał', 'Kołodziej')).toBe('kolodziej.michal');
  });

  it('keeps the hyphen in a double-barrelled surname', () => {
    expect(suggestLocalPart('Łukasz', 'Żółć-Wiśniewski')).toBe('zolc-wisniewski.lukasz');
    // An en dash or a spaced hyphen, the way a phone keyboard types it, is
    // still the one hyphen.
    expect(suggestLocalPart('Anna', 'Nowak – Kowalska')).toBe('nowak-kowalska.anna');
    expect(suggestLocalPart('Anna', 'Nowak--Kowalska')).toBe('nowak-kowalska.anna');
  });

  it('removes spaces rather than turning them into anything', () => {
    expect(suggestLocalPart('  Jan  ', ' van der Berg ')).toBe('vanderberg.jan');
    expect(suggestLocalPart('Anna Maria', 'Nowak')).toBe('nowak.annamaria');
  });

  it('drops anything that cannot be part of an address', () => {
    expect(foldName("O'Brien")).toBe('obrien');
    expect(foldName('Zoë')).toBe('zoe');
    expect(foldName('Jan2 :)')).toBe('jan');
    expect(foldName('-Nowak-')).toBe('nowak');
  });

  it('gives up when a half is empty or the result could not be an address', () => {
    expect(suggestLocalPart('', 'Nowak')).toBeNull();
    expect(suggestLocalPart('Jan', '')).toBeNull();
    expect(suggestLocalPart('123', 'Nowak')).toBeNull();
    expect(suggestLocalPart('Jan', '---')).toBeNull();
    expect(suggestLocalPart('a'.repeat(40), 'b'.repeat(40))).toBeNull();
  });
});

describe('names read back from the query string', () => {
  it('keeps letters, spaces, hyphens and apostrophes', () => {
    expect(cleanName('Żółć-Wiśniewski')).toBe('Żółć-Wiśniewski');
    expect(cleanName("O'Brien")).toBe("O'Brien");
    expect(cleanName('  Anna   Maria ')).toBe('Anna Maria');
  });

  it('strips markup and other junk instead of rejecting the name', () => {
    expect(cleanName('<script>Jan</script>')).toBe('scriptJanscript');
    expect(cleanName('Jan"><img src=x>')).toBe('Janimg srcx');
    expect(cleanName('Jan;DROP TABLE')).toBe('JanDROP TABLE');
  });

  it('takes the first of a repeated parameter and caps the length', () => {
    expect(cleanName(['Jan', 'Piotr'])).toBe('Jan');
    expect(cleanName('x'.repeat(100))).toHaveLength(40);
    expect(cleanName(undefined)).toBe('');
    expect(cleanName({ a: 1 })).toBe('');
  });
});

describe('prefilling an address from a link', () => {
  it('accepts an allowed address and normalises it', () => {
    expect(prefillEmail('Jan.Kowalski@School.pl', TWO_DOMAINS)).toBe('jan.kowalski@school.pl');
    expect(prefillEmail('jan.kowalski+test@gorka.edu.pl', TWO_DOMAINS)).toBe('jan.kowalski@gorka.edu.pl');
  });

  it('rejects every other domain, look-alikes included', () => {
    for (const email of [
      'jan@gmail.com',
      'jan@school.pl.attacker.pl',
      'jan@sub.school.pl',
      'jan@schoolXpl',
      'jan@school.pl@evil.pl',
      'not an address',
    ]) {
      expect(prefillEmail(email, TWO_DOMAINS), email).toBeNull();
    }
  });

  it('strips the junk a link picks up on the way', () => {
    for (const raw of [
      'mailto:jan.kowalski@school.pl',
      'MAILTO:jan.kowalski@school.pl',
      '  jan.kowalski@school.pl\n',
      '<jan.kowalski@school.pl>',
      '"jan.kowalski@school.pl"',
      'jan.kowalski@school.pl.',
      'jan.kowalski@school.pl,',
      'jan. kowalski@school.pl',
    ]) {
      expect(prefillEmail(raw, TWO_DOMAINS), JSON.stringify(raw)).toBe('jan.kowalski@school.pl');
    }
  });

  it('refuses anything that is not a string, and absurd lengths', () => {
    expect(prefillEmail(undefined, TWO_DOMAINS)).toBeNull();
    expect(prefillEmail({ email: 'jan@school.pl' }, TWO_DOMAINS)).toBeNull();
    expect(prefillEmail(`${'a'.repeat(400)}@school.pl`, TWO_DOMAINS)).toBeNull();
    expect(prefillEmail(['jan.kowalski@school.pl', 'x@gmail.com'], TWO_DOMAINS)).toBe('jan.kowalski@school.pl');
  });

  it('completes a bare local part only when there is one domain to complete it with', () => {
    expect(prefillEmail('nowak.jan', TWO_DOMAINS)).toBeNull();
    expect(prefillEmail('Nowak.Jan', ONE_DOMAIN)).toBe('nowak.jan@lo2rabka.nowotarski.edu.pl');
    expect(prefillEmail('nowak.jan@gmail.com', ONE_DOMAIN)).toBeNull();
  });
});

describe('the wizard context', () => {
  it('reads every value back cleaned, and drops what does not pass', () => {
    const ctx = readWizardContext(
      {
        imie: 'Jan<b>',
        nazwisko: 'Nowak',
        email: 'jan@gmail.com',
        returnTo: 'https://evil.example/steal',
      },
      TWO_DOMAINS,
    );
    expect(ctx).toEqual({ imie: 'Janb', nazwisko: 'Nowak', email: null, returnTo: null });
  });

  it('keeps an interaction to return to', () => {
    const ctx = readWizardContext({ returnTo: '/interaction/abc', email: 'jan@school.pl' }, TWO_DOMAINS);
    expect(ctx.returnTo).toBe('/interaction/abc');
    expect(ctx.email).toBe('jan@school.pl');
  });

  it('puts the context back into links, encoded', () => {
    const href = wizardHref(
      '/pomoc/adres',
      { imie: 'Łukasz', nazwisko: 'Żółć', email: 'zolc.lukasz@school.pl', returnTo: '/interaction/x' },
      { skad: 'start' },
    );
    const url = new URL(href, 'http://x');
    expect(url.pathname).toBe('/pomoc/adres');
    expect(url.searchParams.get('imie')).toBe('Łukasz');
    expect(url.searchParams.get('nazwisko')).toBe('Żółć');
    expect(url.searchParams.get('email')).toBe('zolc.lukasz@school.pl');
    expect(url.searchParams.get('returnTo')).toBe('/interaction/x');
    expect(url.searchParams.get('skad')).toBe('start');
    expect(wizardHref('/pomoc', {})).toBe('/pomoc');
  });

  it('numbers the steps once', () => {
    expect(progress(1)).toEqual({ step: 1, total: WIZARD_TOTAL_STEPS, label: 'help.step.start' });
    expect(progress(7).label).toBe('help.step.profile');
  });

  it('builds the account ticket link on Górka Guesser', () => {
    expect(ticketUrl('https://gorkaguesser.pl', 'jan.kowalski@school.pl')).toBe(
      'https://gorkaguesser.pl/contact?kategoria=konto&email=jan.kowalski%40school.pl',
    );
    expect(ticketUrl('https://gorkaguesser.pl', null)).toBe('https://gorkaguesser.pl/contact?kategoria=konto');
  });
});

describe('fixing an address typed with Polish letters', () => {
  it('spots a letter outside ASCII before the "@" only', () => {
    expect(hasNonAsciiLetter('łęcka.żaneta')).toBe(true);
    expect(hasNonAsciiLetter('lecka.zaneta@school.pl')).toBe(false);
    expect(hasNonAsciiLetter('kowalski.jan2@szkoła.pl')).toBe(false);
    // Punctuation that is not a letter is a typo, not a Polish letter.
    expect(hasNonAsciiLetter('kowalski\u2013jan')).toBe(false);
  });

  it('folds the local part the way the school spells it, and keeps the rest', () => {
    expect(foldTypedAddress('Łęcka.Żaneta')).toBe('lecka.zaneta');
    expect(foldTypedAddress('łęcka-ćwik.żaneta@school.pl')).toBe('lecka-cwik.zaneta@school.pl');
    // Digits and dots survive, unlike foldName, which builds a name.
    expect(foldTypedAddress('zółć.jan2')).toBe('zolc.jan2');
    // The domain is left for the allowlist to judge, not rewritten.
    expect(foldTypedAddress('jan@SZKOŁA.pl')).toBe('jan@SZKOŁA.pl');
  });
});

describe('the profile prefill and the finish page', () => {
  it('joins the names into the display name, or gives nothing', () => {
    expect(wizardDisplayName({ imie: 'Żaneta', nazwisko: 'Łęcka-Ćwik' })).toBe('Żaneta Łęcka-Ćwik');
    expect(wizardDisplayName({ imie: '', nazwisko: '' })).toBe('');
  });

  it('marks the page after the last step as all done', () => {
    const done = finished();
    expect(done.step).toBeGreaterThan(done.total);
    expect(done.total).toBe(WIZARD_TOTAL_STEPS);
    expect(translate('pl', done.label)).not.toBe(done.label);
  });
});

describe('the rate limit messages', () => {
  const pl = (key: string, params?: Record<string, string | number>): string => translate('pl', key, params);

  it('says which limit ran out, in Polish, with a human wait', () => {
    const perEmail = errorText(pl, tooManyRequests('x', 2400, 'email'));
    expect(perEmail).toContain('Ten adres był użyty przed chwilą');
    expect(perEmail).toContain('40 min');
    // Neutral: the refusal can follow a send that never went out (an address
    // that already has an account, a reset for one that has none), so it
    // must not claim a message was sent.
    expect(perEmail).not.toMatch(/wysłaliśmy/);
    expect(errorText((key, params) => translate('en', key, params), tooManyRequests('x', 30, 'email'))).not.toMatch(
      /we (already )?sent/i,
    );

    const perIp = errorText(pl, tooManyRequests('x', 45, 'ip'));
    expect(perIp).toContain('Z tej sieci');
    expect(perIp).toContain('45 s');
  });

  it('falls back to the generic line without a reason', () => {
    expect(errorText(pl, tooManyRequests('x', 30))).toBe(translate('pl', 'error.too_many_requests'));
    expect(errorText(pl, tooManyRequests('x', 30, 'nonsense'))).toBe(translate('pl', 'error.too_many_requests'));
  });

  it('rounds waits to something a person can read', () => {
    expect(waitText(0)).toBe('1 s');
    expect(waitText(59)).toBe('59 s');
    expect(waitText(60)).toBe('1 min');
    expect(waitText(61)).toBe('2 min');
    expect(waitText(3417)).toBe('57 min');
  });
});

describe('the verification email', () => {
  const TO = 'nowak.jan@school.pl';

  it('is Polish by default, with the code in the subject', () => {
    const mail = verificationEmail('123456', { to: TO, ttlMs: CODE_TTL_MS });
    expect(mail.subject).toBe('Twój kod do GorkaAPI: 123456');
    expect(mail.text).toContain('Twój kod do GorkaAPI: 123456');
    // Which mailbox, and that it runs out.
    expect(mail.text).toContain(TO);
    expect(mail.text).toContain('ważny 10 minut');
    expect(mail.html).toContain('123456');
    expect(mail.html).toContain(TO);
    expect(mail.html).toContain('lang="pl"');
    // The code is the first six digits a person or a test finds in it.
    expect(/\b(\d{6})\b/.exec(mail.text)?.[1]).toBe('123456');
  });

  it('has an English version', () => {
    const mail = verificationEmail('654321', { to: TO, ttlMs: CODE_TTL_MS, lang: 'en' });
    expect(mail.subject).toBe('Your GorkaAPI code: 654321');
    expect(mail.text).toContain('10 minutes');
    expect(mail.html).toContain('lang="en"');
  });

  it('escapes what it prints into the HTML part', () => {
    const mail = verificationEmail('123456', { to: '<b>@school.pl', ttlMs: CODE_TTL_MS });
    expect(mail.html).not.toContain('<b>@');
    expect(mail.html).toContain('&#60;b&#62;@school.pl');
  });
});

describe('the password reset email', () => {
  const URL_ = 'http://localhost:4310/reset-password?token=abc';

  it('is Polish by default and leads with the link', () => {
    const mail = passwordResetEmail(URL_, { to: 'jan@school.pl', ttlMs: RESET_TTL_MS });
    expect(mail.subject).toBe('Ustaw nowe hasło do GorkaAPI');
    expect(/https?:\/\/\S+/.exec(mail.text)?.[0]).toBe(URL_);
    expect(mail.text).toContain('30 minut');
    expect(mail.html).toContain('href="http://localhost:4310/reset-password?token=abc"');
  });

  it('has an English version', () => {
    const mail = passwordResetEmail(URL_, { to: 'jan@school.pl', ttlMs: RESET_TTL_MS, lang: 'en' });
    expect(mail.subject).toBe('Set a new GorkaAPI password');
    expect(mail.text).toContain(URL_);
  });
});
