import { Resend } from 'resend';
import { env } from '../config.js';
import { logger } from '../logger.js';
import { DEFAULT_LANG, type Lang } from './i18n.js';

export type Mail = {
  to: string;
  subject: string;
  text: string;
  /**
   * A simple HTML version next to the text one. Optional: the text part is
   * always the complete message, because some school mail clients show only
   * that, and the tests read the code and the reset link out of it.
   */
  html?: string;
};

export type Mailer = {
  readonly name: 'console' | 'resend';
  send(mail: Mail): Promise<void>;
};

/**
 * Development sink. It writes straight to stdout instead of going through
 * pino, because the message body contains the verification code and the
 * application logger is configured to redact exactly that.
 */
const consoleMailer: Mailer = {
  name: 'console',
  async send(mail) {
    const line = [
      '',
      '--- mail (console transport) -------------------------------------',
      `to:      ${mail.to}`,
      `from:    ${env().MAIL_FROM}`,
      `subject: ${mail.subject}`,
      ...(mail.html ? ['(also has an HTML part, not shown)'] : []),
      '',
      mail.text,
      '------------------------------------------------------------------',
      '',
    ].join('\n');
    process.stdout.write(`${line}\n`);
  },
};

const resendMailer = (): Mailer => {
  const config = env();

  // You send *as* a domain you own and have verified in Resend, *to* the
  // school's addresses. Setting MAIL_FROM to a school domain looks natural and
  // is always wrong: Resend will refuse to send as a domain you cannot prove
  // you control.
  const fromDomain = config.MAIL_FROM.split('@').pop()?.replace(/>$/, '').trim().toLowerCase();
  if (fromDomain && config.ALLOWED_EMAIL_DOMAINS.includes(fromDomain)) {
    logger.warn(
      { fromDomain },
      'MAIL_FROM is on a domain students receive at, not one you send from. Resend will reject this unless you have verified that domain.',
    );
  }

  const client = new Resend(config.RESEND_API_KEY);
  return {
    name: 'resend',
    async send(mail) {
      const { error } = await client.emails.send({
        from: env().MAIL_FROM,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        ...(mail.html ? { html: mail.html } : {}),
      });
      if (error) throw new Error(`Resend refused the message: ${error.message}`);
    },
  };
};

let cached: Mailer | null = null;

export const mailer = (): Mailer => {
  if (cached) return cached;
  const config = env();
  if (config.mailTransport === 'resend') {
    cached = resendMailer();
  } else {
    if (config.isProduction) {
      logger.warn('MAIL_TRANSPORT=console in production: no email will actually be delivered');
    }
    cached = consoleMailer;
  }
  return cached;
};

/** Test seam: swap the transport, or pass null to fall back to the env. */
export const setMailer = (next: Mailer | null): void => {
  cached = next;
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * The HTML part. Inline styles and one table-free column, because mail
 * clients strip <style> blocks and Outlook's renderer is older than this
 * school. Brand ink, paper and lime only, so it reads the same as the site.
 */
const htmlMail = (lang: Lang, title: string, body: string): string =>
  [
    '<!doctype html>',
    `<html lang="${lang}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>`,
    '<body style="margin:0;padding:24px 12px;background:#f7f7f4;color:#111111;',
    "font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5\">",
    '<div style="max-width:480px;margin:0 auto;background:#ffffff;border:3px solid #111111;',
    'border-radius:14px;padding:24px">',
    body,
    '<p style="margin:24px 0 0;font-size:12px;color:#444444">GorkaAPI &middot; ',
    lang === 'pl' ? 'jedno konto do szkolnych apek' : 'one account for every school app',
    '</p></div></body></html>',
  ].join('');

const minutesOf = (ms: number): number => Math.round(ms / 60_000);

/**
 * The six digit code. The code goes in the subject as well as the body, so a
 * student can read it straight off the inbox list without opening anything:
 * the code page is waiting in another tab, and every extra click is one more
 * chance to give up. It names the mailbox it was sent to, because students
 * with a private address on the same phone look in the wrong one.
 */
export const verificationEmail = (
  code: string,
  options: { to: string; ttlMs: number; lang?: Lang; existingAccount?: boolean | undefined },
): Pick<Mail, 'subject' | 'text' | 'html'> => {
  const lang = options.lang ?? DEFAULT_LANG;
  const minutes = minutesOf(options.ttlMs);
  const to = options.to;

  if (lang === 'en') {
    const words = options.existingAccount
      ? {
          page: 'the page that is waiting for it',
          why: 'is adding that address to a GorkaAPI account',
          safe: 'Nobody can add your address to their account without this code.',
        }
      : {
          page: 'the sign-up page',
          why: 'is creating a GorkaAPI account with that address',
          safe: 'Nobody can create an account on your address without this code.',
        };
    const subject = `Your GorkaAPI code: ${code}`;
    return {
      subject,
      text: [
        'Hi!',
        '',
        `Your GorkaAPI code: ${code}`,
        '',
        `Type it on ${words.page}. It is valid for ${minutes} minutes and works once.`,
        '',
        `We sent it to your school mailbox, ${to}, because someone (probably you) ${words.why}.`,
        `Not you? Ignore this message. ${words.safe}`,
      ].join('\n'),
      html: htmlMail(
        lang,
        subject,
        [
          '<p style="margin:0 0 8px;font-weight:700">Your GorkaAPI code:</p>',
          `<p style="margin:0 0 16px;font-family:'Courier New',monospace;font-size:34px;font-weight:700;letter-spacing:6px;background:#c6ff3d;border:3px solid #111111;border-radius:12px;padding:10px 14px;text-align:center">${escapeHtml(code)}</p>`,
          `<p style="margin:0 0 12px">Type it on ${words.page}. It is valid for <strong>${minutes} minutes</strong> and works once.</p>`,
          `<p style="margin:0 0 12px">We sent it to your school mailbox, <strong>${escapeHtml(to)}</strong>, because someone (probably you) ${words.why}.</p>`,
          `<p style="margin:0">Not you? Ignore this message. ${words.safe}</p>`,
        ].join(''),
      ),
    };
  }

  const words = options.existingAccount
    ? {
        page: 'stronie, która na niego czeka',
        why: 'dodaje ten adres do konta GorkaAPI',
        safe: 'Bez tego kodu nikt nie doda Twojego adresu do swojego konta.',
      }
    : {
        page: 'stronie rejestracji',
        why: 'zakłada na ten adres konto GorkaAPI',
        safe: 'Bez tego kodu nikt nie założy konta na Twój adres.',
      };
  const subject = `Twój kod do GorkaAPI: ${code}`;
  return {
    subject,
    text: [
      'Cześć!',
      '',
      `Twój kod do GorkaAPI: ${code}`,
      '',
      `Wpisz go na ${words.page}. Kod jest ważny ${minutes} minut i działa tylko raz.`,
      '',
      `Wysłaliśmy go na Twoją szkolną skrzynkę, ${to}, bo ktoś (pewnie Ty) ${words.why}.`,
      `To nie Ty? Zignoruj tę wiadomość. ${words.safe}`,
    ].join('\n'),
    html: htmlMail(
      lang,
      subject,
      [
        '<p style="margin:0 0 8px;font-weight:700">Twój kod do GorkaAPI:</p>',
        `<p style="margin:0 0 16px;font-family:'Courier New',monospace;font-size:34px;font-weight:700;letter-spacing:6px;background:#c6ff3d;border:3px solid #111111;border-radius:12px;padding:10px 14px;text-align:center">${escapeHtml(code)}</p>`,
        `<p style="margin:0 0 12px">Wpisz go na ${words.page}. Kod jest ważny <strong>${minutes} minut</strong> i działa tylko raz.</p>`,
        `<p style="margin:0 0 12px">Wysłaliśmy go na Twoją szkolną skrzynkę, <strong>${escapeHtml(to)}</strong>, bo ktoś (pewnie Ty) ${words.why}.</p>`,
        `<p style="margin:0">To nie Ty? Zignoruj tę wiadomość. ${words.safe}</p>`,
      ].join(''),
    ),
  };
};

/** The one big link of a message, as an HTML button. */
const buttonHtml = (url: string, label: string): string =>
  `<p style="margin:0 0 16px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#c6ff3d;color:#111111;border:3px solid #111111;border-radius:14px;padding:12px 18px;font-weight:700;text-decoration:none">${label}</a></p>`;

/**
 * The reset link. The link is the first URL in the text part on purpose: it
 * is the one a plain-text client turns into something clickable.
 */
export const passwordResetEmail = (
  resetUrl: string,
  options: { to: string; ttlMs: number; lang?: Lang },
): Pick<Mail, 'subject' | 'text' | 'html'> => {
  const lang = options.lang ?? DEFAULT_LANG;
  const minutes = minutesOf(options.ttlMs);
  const to = options.to;
  const url = escapeHtml(resetUrl);
  const button = (label: string): string => buttonHtml(resetUrl, label);

  if (lang === 'en') {
    const subject = 'Set a new GorkaAPI password';
    return {
      subject,
      text: [
        'Open this link to choose a new password:',
        resetUrl,
        '',
        `It is valid for ${minutes} minutes and works once.`,
        `Someone (probably you) asked for a new password for the GorkaAPI account on ${to}.`,
        'Not you? Ignore this message and your password stays as it is.',
      ].join('\n'),
      html: htmlMail(
        lang,
        subject,
        [
          `<p style="margin:0 0 12px">Someone (probably you) asked for a new password for the GorkaAPI account on <strong>${escapeHtml(to)}</strong>.</p>`,
          button('Choose a new password'),
          `<p style="margin:0 0 12px">The link is valid for <strong>${minutes} minutes</strong> and works once. If the button does nothing, copy this address into your browser:</p>`,
          `<p style="margin:0 0 12px;font-family:'Courier New',monospace;font-size:13px;word-break:break-all">${url}</p>`,
          '<p style="margin:0">Not you? Ignore this message and your password stays as it is.</p>',
        ].join(''),
      ),
    };
  }

  const subject = 'Ustaw nowe hasło do GorkaAPI';
  return {
    subject,
    text: [
      'Otwórz ten link, żeby ustawić nowe hasło:',
      resetUrl,
      '',
      `Link jest ważny ${minutes} minut i działa tylko raz.`,
      `Ktoś (pewnie Ty) poprosił o nowe hasło do konta GorkaAPI na adres ${to}.`,
      'To nie Ty? Zignoruj tę wiadomość, a Twoje hasło się nie zmieni.',
    ].join('\n'),
    html: htmlMail(
      lang,
      subject,
      [
        `<p style="margin:0 0 12px">Ktoś (pewnie Ty) poprosił o nowe hasło do konta GorkaAPI na adres <strong>${escapeHtml(to)}</strong>.</p>`,
        button('Ustaw nowe hasło'),
        `<p style="margin:0 0 12px">Link jest ważny <strong>${minutes} minut</strong> i działa tylko raz. Jeśli przycisk nie działa, skopiuj ten adres do przeglądarki:</p>`,
        `<p style="margin:0 0 12px;font-family:'Courier New',monospace;font-size:13px;word-break:break-all">${url}</p>`,
        '<p style="margin:0">To nie Ty? Zignoruj tę wiadomość, a Twoje hasło się nie zmieni.</p>',
      ].join(''),
    ),
  };
};

/**
 * The team's answer to a ticket, whole, so reading it needs no click. A
 * guest's link opens the thread without a sign-in, which is why the message
 * says to keep it to yourself.
 */
export const ticketReplyEmail = (options: {
  number: number;
  subject: string;
  body: string;
  url: string;
  lang: Lang;
}): Pick<Mail, 'subject' | 'text' | 'html'> => {
  const { lang, url } = options;
  const words =
    lang === 'en'
      ? {
          subject: `Re: ticket ${options.number}: ${options.subject}`,
          lead: `The GorkaAPI team answered your ticket "${options.subject}":`,
          button: 'Open the ticket',
          more: 'Want to add something? Write on the ticket page. Nobody reads replies to this email.',
          secret: 'The link leads to your conversation with us, so do not pass it on.',
        }
      : {
          subject: `Odpowiedź na zgłoszenie ${options.number}: ${options.subject}`,
          lead: `Zespół GorkaAPI odpowiedział na Twoje zgłoszenie „${options.subject}”:`,
          button: 'Otwórz zgłoszenie',
          more: 'Chcesz coś dodać? Napisz na stronie zgłoszenia. Odpowiedzi na tego maila nikt nie czyta.',
          secret: 'Link prowadzi do Twojej rozmowy z nami, więc nie podawaj go dalej.',
        };
  return {
    subject: words.subject,
    text: [words.lead, '', options.body, '', `${words.button}:`, url, '', words.more, words.secret].join('\n'),
    html: htmlMail(
      lang,
      words.subject,
      [
        `<p style="margin:0 0 12px">${escapeHtml(words.lead)}</p>`,
        `<p style="margin:0 0 16px;background:#f7f7f4;border:3px solid #111111;border-radius:12px;padding:12px 14px;word-break:break-word">${escapeHtml(options.body).replaceAll('\n', '<br>')}</p>`,
        buttonHtml(url, words.button),
        `<p style="margin:0">${words.more} ${words.secret}</p>`,
      ].join(''),
    ),
  };
};

/**
 * To the admins: something is waiting. Carries a number and a link, never what
 * anyone wrote, so a student's problem does not sit in a second mailbox.
 */
export const staffNoticeEmail = (
  kind: 'tickets' | 'teachers',
  options: { waiting: number; url: string },
): Pick<Mail, 'subject' | 'text' | 'html'> => {
  const subject =
    kind === 'tickets'
      ? `GorkaAPI: zgłoszenia do odpowiedzi: ${options.waiting}`
      : `GorkaAPI: prośby o rolę nauczyciela: ${options.waiting}`;
  const lead =
    kind === 'tickets'
      ? 'Ktoś napisał zgłoszenie albo odpisał w jednym z otwartych.'
      : 'Ktoś poprosił o rolę nauczyciela. Zatwierdź tylko osobę, o której wiesz, że uczy w szkole.';
  return {
    subject,
    text: [lead, `Czeka: ${options.waiting}.`, '', options.url].join('\n'),
    html: htmlMail(
      DEFAULT_LANG,
      subject,
      [
        `<p style="margin:0 0 12px">${lead}</p>`,
        `<p style="margin:0 0 16px">Czeka: <strong>${options.waiting}</strong>.</p>`,
        buttonHtml(options.url, 'Otwórz panel'),
      ].join(''),
    ),
  };
};

export const teacherApprovedEmail = (options: {
  url: string;
  lang: Lang;
}): Pick<Mail, 'subject' | 'text' | 'html'> => {
  const words =
    options.lang === 'en'
      ? {
          subject: 'You are a teacher on GorkaAPI now',
          lead: 'An administrator confirmed that you are a teacher. You can now answer tickets and see the apps built by students.',
          button: 'Open the panel',
        }
      : {
          subject: 'Masz już rolę nauczyciela w GorkaAPI',
          lead: 'Administrator potwierdził, że uczysz w szkole. Możesz teraz odpowiadać na zgłoszenia i przeglądać aplikacje uczniów.',
          button: 'Otwórz panel',
        };
  return {
    subject: words.subject,
    text: [words.lead, '', `${words.button}:`, options.url].join('\n'),
    html: htmlMail(
      options.lang,
      words.subject,
      `<p style="margin:0 0 16px">${words.lead}</p>${buttonHtml(options.url, words.button)}`,
    ),
  };
};
