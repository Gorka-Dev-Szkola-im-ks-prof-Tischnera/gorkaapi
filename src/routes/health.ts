import { Router } from 'express';
import { pingDatabase } from '../db.js';
import { asyncHandler } from '../lib/http.js';

/**
 * Railway health check. 200 only when the database answers, so a rolling
 * deploy with a broken DATABASE_URL never takes traffic.
 */
export const healthRouter = (): Router => {
  const router = Router();
  const startedAt = Date.now();

  router.get(
    '/healthz',
    asyncHandler(async (req, res) => {
      const began = Date.now();
      try {
        await pingDatabase();
      } catch (err) {
        req.log.error({ err }, 'health check failed: database unreachable');
        res.status(503).json({ status: 'error', database: 'down' });
        return;
      }
      res.status(200).json({
        status: 'ok',
        database: 'up',
        databaseLatencyMs: Date.now() - began,
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      });
    }),
  );

  return router;
};
