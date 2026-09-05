import { Resend } from 'resend';
import { env } from '../config.js';
import { logger } from '../logger.js';

export type Mail = {
  to: string;
  subject: string;
  text: string;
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

export const verificationEmail = (code: string): Pick<Mail, 'subject' | 'text'> => ({
  subject: 'Your GorkaAPI verification code',
  text: [
    `Your verification code is ${code}`,
    '',
    'It is valid for 10 minutes and can be used once.',
    'If you did not ask to register, ignore this message.',
  ].join('\n'),
});

export const passwordResetEmail = (resetUrl: string): Pick<Mail, 'subject' | 'text'> => ({
  subject: 'Reset your GorkaAPI password',
  text: [
    'Open this link to choose a new password:',
    resetUrl,
    '',
    'The link is valid for 30 minutes and can be used once.',
    'If you did not ask for a reset, ignore this message.',
  ].join('\n'),
});
