import { loadDotenvFile } from './config.js';

loadDotenvFile();

const { createApp } = await import('./app.js');
const { env } = await import('./config.js');
const { logger } = await import('./logger.js');
const { prisma } = await import('./db.js');

const config = env();
const app = await createApp();

const server = app.listen(config.PORT, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.PORT;
  logger.info({ port, issuer: config.ISSUER_URL, env: config.NODE_ENV }, 'gorkaapi listening');
});

const shutdown = (signal: string): void => {
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
  // Never hang a deploy on a stuck keep-alive connection.
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
