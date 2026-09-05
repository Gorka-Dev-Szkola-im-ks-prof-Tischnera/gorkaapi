import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, unauthorized } from '../lib/http.js';
import { wantsHtml } from '../lib/negotiate.js';
import { requireStudent } from '../lib/session.js';
import {
  MAX_REDIRECT_URIS,
  createApp,
  deleteApp,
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
          title: 'Your apps',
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
          title: 'Your apps',
          apps: await listApps(req.student!),
          error: body.error.issues[0]?.message ?? 'Check the form',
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
            title: 'Your apps',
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
          title: 'Your apps',
          apps: await listApps(req.student!),
          error: (err as Error).message,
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

  router.post(
    '/dev/apps/:id/rotate-secret',
    requireStudent(),
    asyncHandler(async (req, res) => {
      const { app, clientSecret } = await rotateSecret(req.student!, String(req.params.id));
      req.log.info({ clientId: app.clientId }, 'app secret rotated');

      if (wantsHtml(req)) {
        res.status(200).render('dev-apps', {
          title: 'Your apps',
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
