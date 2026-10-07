import { Router } from 'express';
import { z, type ZodError } from 'zod';
import { errorText } from '../lib/error-text.js';
import { HttpError, asyncHandler, unauthorized } from '../lib/http.js';
import type { Translator } from '../lib/i18n.js';
import { wantsHtml } from '../lib/negotiate.js';
import { requireStudent } from '../lib/session.js';
import {
  MAX_REDIRECT_URIS,
  createApp,
  deleteApp,
  getApp,
  listApps,
  rotateSecret,
  updateApp,
} from '../services/apps.js';

/** Textareas post one URI per line; JSON callers send a real array. */
const redirectUris = z
  .union([z.array(z.string()), z.string()])
  .transform((value) =>
    (Array.isArray(value) ? value : value.split(/[\r\n]+/))
      .map((uri) => uri.trim())
      .filter(Boolean),
  );

const createBody = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  logoUrl: z.string().trim().url('logoUrl must be a URL').optional().or(z.literal('')),
  redirectUris,
});

const updateBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  logoUrl: z.string().trim().url('logoUrl must be a URL').optional().or(z.literal('')),
  redirectUris: redirectUris.optional(),
});

/**
 * The panel's words for a register form that did not parse. Zod's messages
 * are English and stay that way for JSON callers, so the page picks its own
 * sentence by field instead of showing `issue.message`.
 */
const formErrorText = (t: Translator, error: ZodError): string => {
  const issue = error.issues[0];
  if (!issue) return t('error.generic');

  switch (issue.path[0]) {
    case 'name':
      return issue.code === 'too_big'
        ? t('dev.nameTooLong', { max: Number(issue.maximum) })
        : t('dev.nameRequired');
    case 'logoUrl':
      return t('dev.logoInvalid');
    case 'redirectUris':
      // Only a post without the field gets here: an empty textarea parses to
      // [] and the service refuses it with this same sentence.
      return t('error.invalid_redirect_uri.none');
    default:
      return t('error.generic');
  }
};

/**
 * The developer panel. Every route is scoped to the signed-in student, and the
 * client secret is returned exactly once: at creation and at rotation. After
 * that only its argon2 hash exists, so a lost secret can only be replaced.
 */
export const devRouter = (): Router => {
  const router = Router();

  router.use('/dev', (req, res, next) => {
    // A browser gets bounced to the login page; a JSON caller gets a 401.
    if (req.student) return next();
    if (req.method === 'GET' && wantsHtml(req)) {
      res.redirect(303, `/login?returnTo=${encodeURIComponent(req.originalUrl)}`);
      return;
    }
    next(unauthorized('Sign in first'));
  });

  router.get(
    '/dev/apps',
    requireStudent(),
    asyncHandler(async (req, res) => {
      const apps = await listApps(req.student!);
      if (wantsHtml(req)) {
        res.render('dev-apps', {
          apps,
          error: null,
          created: null,
          maxRedirectUris: MAX_REDIRECT_URIS,
        });
        return;
      }
      res.json({ apps });
    }),
  );

  router.post(
    '/dev/apps',
    requireStudent(),
    asyncHandler(async (req, res) => {
      const html = wantsHtml(req);
      const body = createBody.safeParse(req.body);

      if (!body.success) {
        if (!html) throw body.error;
        res.status(400).render('dev-apps', {
          apps: await listApps(req.student!),
          error: formErrorText(req.t, body.error),
          created: null,
          maxRedirectUris: MAX_REDIRECT_URIS,
        });
        return;
      }

      try {
        const { app, clientSecret } = await createApp(req.student!, {
          name: body.data.name,
          redirectUris: body.data.redirectUris,
          logoUrl: body.data.logoUrl || undefined,
        });
        req.log.info({ clientId: app.clientId }, 'app registered');

        if (html) {
          res.status(201).render('dev-apps', {
            apps: await listApps(req.student!),
            error: null,
            created: { ...app, clientSecret },
            maxRedirectUris: MAX_REDIRECT_URIS,
          });
          return;
        }
        res.status(201).json({
          ...app,
          client_secret: clientSecret,
          notice: 'This is the only time the client secret is shown. Store it now.',
        });
      } catch (err) {
        if (!html) throw err;
        res.status(400).render('dev-apps', {
          apps: await listApps(req.student!),
          error: errorText(req.t, err),
          created: null,
          maxRedirectUris: MAX_REDIRECT_URIS,
        });
      }
    }),
  );

  router.patch(
    '/dev/apps/:id',
    requireStudent(),
    asyncHandler(async (req, res) => {
      const body = updateBody.parse(req.body);
      const app = await updateApp(req.student!, String(req.params.id), {
        name: body.name,
        logoUrl: body.logoUrl === undefined ? undefined : body.logoUrl || null,
        redirectUris: body.redirectUris,
      });
      req.log.info({ clientId: app.clientId }, 'app updated');
      res.json(app);
    }),
  );

  router.delete(
    '/dev/apps/:id',
    requireStudent(),
    asyncHandler(async (req, res) => {
      await deleteApp(req.student!, String(req.params.id));
      req.log.info({ appId: req.params.id }, 'app deleted');
      res.status(204).end();
    }),
  );

  /**
   * The browser's way to delete, because a form cannot send `DELETE`. The
   * JSON route above stays the API; this one is the panel.
   *
   * Two posts, not one. There is no client-side JavaScript on this site, so
   * `confirm()` is not an option, and this is the only irreversible action in
   * the panel: the first post renders a page naming the app and what dies with
   * it, and only a post carrying `confirm=1` actually deletes. A JSON caller
   * skips that — it already had to pick the method on purpose.
   */
  router.post(
    '/dev/apps/:id/delete',
    requireStudent(),
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const html = wantsHtml(req);

      if (html && String((req.body as Record<string, unknown>)?.confirm ?? '') !== '1') {
        res.render('dev-app-delete', { app: await getApp(req.student!, id) });
        return;
      }

      try {
        await deleteApp(req.student!, id);
      } catch (err) {
        // A first-party app refuses to go, and that is worth explaining on the
        // panel rather than on the generic error page. The status comes from
        // the error itself so a 404 does not go out dressed as a 403.
        if (!html) throw err;
        res.status(err instanceof HttpError ? err.status : 400).render('dev-apps', {
          apps: await listApps(req.student!),
          error: errorText(req.t, err),
          created: null,
          maxRedirectUris: MAX_REDIRECT_URIS,
        });
        return;
      }

      req.log.info({ appId: id }, 'app deleted');
      // Redirect rather than render, so a reload of the panel does not repost
      // a delete for an app that is already gone.
      if (html) {
        res.redirect(303, '/dev/apps');
        return;
      }
      res.status(204).end();
    }),
  );

  router.post(
    '/dev/apps/:id/rotate-secret',
    requireStudent(),
    asyncHandler(async (req, res) => {
      const { app, clientSecret } = await rotateSecret(req.student!, String(req.params.id));
      req.log.info({ clientId: app.clientId }, 'app secret rotated');

      if (wantsHtml(req)) {
        res.status(200).render('dev-apps', {
          apps: await listApps(req.student!),
          error: null,
          created: { ...app, clientSecret },
          maxRedirectUris: MAX_REDIRECT_URIS,
        });
        return;
      }
      res.json({
        ...app,
        client_secret: clientSecret,
        notice: 'The previous secret stopped working. This is the only time the new one is shown.',
      });
    }),
  );

  return router;
};
