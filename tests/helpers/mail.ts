import { setMailer, type Mail } from '../../src/lib/mailer.js';

export type Outbox = Mail[];

/** Swaps the transport for an array, and hands back the array. */
export const captureMail = (): Outbox => {
  const outbox: Outbox = [];
  setMailer({
    name: 'console',
    async send(mail) {
      outbox.push(mail);
    },
  });
  return outbox;
};

export const restoreMail = (): void => setMailer(null);

/** Pulls the six digit code back out of the message body. */
export const codeFrom = (mail: Mail): string => {
  const match = /\b(\d{6})\b/.exec(mail.text);
  if (!match) throw new Error(`No verification code in mail body: ${mail.text}`);
  return match[1] as string;
};
