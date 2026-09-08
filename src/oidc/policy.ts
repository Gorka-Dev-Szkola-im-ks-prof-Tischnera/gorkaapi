import { interactionPolicy, type Prompt } from 'oidc-provider';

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
 *
 * Because this prompt is `requestable: false`, the provider cannot show it
 * under `prompt=none`, so that request errors instead: `prompt=none` now
 * always returns `interaction_required`, for every client, permanently.
 * There is no silent SSO and no silent renewal any more. An app that wants
 * to stay signed in without a screen should request `offline_access` and use
 * the refresh token it gets back instead.
 */
export const buildPolicy = (): Prompt[] => {
  const policy = base();

  policy.add(
    new PromptClass(
      { name: 'confirm_login', requestable: false },

      // No details callback: interaction.ts already reads accountId and
      // clientId the same way for every prompt (details.session.accountId,
      // details.params.client_id), so a second, confirm_login-only channel
      // for the same two values here would be one more thing to keep in
      // sync rather than plumbing the route can drop.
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
