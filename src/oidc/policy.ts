import { interactionPolicy, type Prompt } from 'oidc-provider';
import { prisma } from '../db.js';
import { isLibrusRenewalDue } from '../lib/school-proof.js';
import { endOfSecond, signedInBeforeRevocation } from '../lib/session.js';

const { base, Check, Prompt: PromptClass } = interactionPolicy;

/** The result key the confirmation writes, and the check reads back. */
export const CONFIRM_RESULT = 'confirmLogin';

/**
 * The library's login and consent prompts, plus one of our own after them.
 *
 * Once a student has a session here, every later `/authorize` resolved without
 * showing them anything: the session answered the login prompt, and for an app
 * that had already been approved (or is first party) the grant was there too.
 * So a button on any page could point a window at the provider and be handed
 * that student's identity with nothing on screen and nothing to press. The app
 * asking "are you sure" first does not help: an app vouching for itself proves
 * nothing, and an app that skips the question is not breaking any rule.
 *
 * The confirmation belongs where the account lives. It is the screen Google and
 * Microsoft show: this app, this account, continue or cancel. Nothing leaves
 * GorkaAPI until the student presses a button on a GorkaAPI page.
 *
 * It is skipped whenever the student has just made that same decision on
 * another of our pages, which is what keeps the flow one screen long:
 *
 *   - they typed their password on the login page during this request, or
 *   - they approved the app on the consent screen during this request.
 */
export const buildPolicy = (): Prompt[] => {
  const policy = base();

  // A session signed in before the student's last password reset is no longer
  // proof of anything, so the login prompt fires as if there were none. The
  // reset deletes these sessions too, but a request that loaded one just before
  // saves it back on its way out; this is what stops that copy being used.
  policy.get('login')?.checks.add(
    new Check(
      'revoked_session',
      'the password changed after this session signed in',
      async ({ oidc }) => {
        const accountId = oidc.session?.accountId;
        if (!accountId || oidc.result?.login) return Check.NO_NEED_TO_PROMPT;

        const student = await prisma.student.findUnique({
          where: { id: accountId },
          select: { sessionsRevokedAt: true },
        });
        const loginMs = oidc.session.loginTs === undefined ? undefined : endOfSecond(oidc.session.loginTs);
        return student && !signedInBeforeRevocation(student, loginMs)
          ? Check.NO_NEED_TO_PROMPT
          : Check.REQUEST_PROMPT;
      },
    ),
  );

  // An app's session outlives a school year. For an account only Librus vouches
  // for, that is when the login prompt fires again, and signing in through
  // Librus is what answers it (src/services/librus.ts).
  policy.get('login')?.checks.add(
    new Check(
      'librus_expired',
      'the class has to be confirmed through Librus again',
      async ({ oidc }) => {
        const accountId = oidc.session?.accountId;
        if (!accountId || oidc.result?.login) return Check.NO_NEED_TO_PROMPT;

        const student = await prisma.student.findUnique({ where: { id: accountId } });
        return student && isLibrusRenewalDue(student) ? Check.REQUEST_PROMPT : Check.NO_NEED_TO_PROMPT;
      },
    ),
  );

  policy.add(
    new PromptClass(
      { name: 'confirm_login', requestable: false },

      // What the page renders: who is signing in to what.
      ({ oidc }) => ({
        accountId: oidc.session?.accountId,
        clientId: oidc.client?.clientId,
      }),

      new Check(
        'not_confirmed',
        'the student has not confirmed signing in to this app',
        ({ oidc }) => {
          // Nothing to confirm before we know who they are: the login prompt
          // ahead of this one is still going to fire.
          if (!oidc.session?.accountId) return Check.NO_NEED_TO_PROMPT;

          // Pressing "Zezwól" on the consent screen a moment ago was the same
          // decision, made with more detail on the page.
          if (oidc.result?.consent) return Check.NO_NEED_TO_PROMPT;

          // Everything else has to be confirmed, including a login our own
          // session cookie answered without the student touching anything.
          return oidc.result?.[CONFIRM_RESULT]
            ? Check.NO_NEED_TO_PROMPT
            : Check.REQUEST_PROMPT;
        },
      ),
    ),
  );

  return policy;
};
