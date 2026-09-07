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

/** Pulls the reset link back out of the message body, the way a student clicks it. */
export const resetUrlFrom = (mail: Mail): URL => {
  const match = /https?:\/\/\S+/.exec(mail.text);
  if (!match) throw new Error(`No reset link in mail body: ${mail.text}`);
  return new URL(match[0]);
};

/** The token carried by that link. */
export const resetTokenFrom = (mail: Mail): string => {
  const token = resetUrlFrom(mail).searchParams.get('token');
  if (!token) throw new Error(`Reset link carries no token: ${mail.text}`);
  return token;
};
