import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Router, type Response } from 'express';
import { env } from '../config.js';
import { zip } from '../lib/zip.js';

/**
 * The sign-in button kit at /brand: the stylesheet, the G mark, the logo, and
 * the same three wrapped as a skill for AI coding agents.
 *
 * These are the only files on the site meant to be loaded by other origins, so
 * they are served here rather than from /public: helmet's
 * `Cross-Origin-Resource-Policy: same-site` would stop a student's app from
 * showing the mark straight from us. Text files carry `{{ISSUER}}`, filled in
 * like the docs samples, so an agent reading the skill is told this server.
 */

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export const BRAND_FILES = {
  'gorka-button.css': { source: 'gorka-button.css', type: 'text/css; charset=utf-8', text: true },
  'gorka-mark.png': { source: 'gorka-mark.png', type: 'image/png', text: false },
  'gorka-logo.png': { source: 'gorka-logo.png', type: 'image/png', text: false },
  'gorkaapi-button/SKILL.md': { source: 'gorkaapi-button/SKILL.md', type: 'text/markdown; charset=utf-8', text: true },
} as const;

export type BrandFile = keyof typeof BRAND_FILES;

const cache = new Map<string, Buffer>();

/** One kit file, read once, with the issuer filled into the text ones. */
export const brandFile = (name: BrandFile, issuer: string): Buffer => {
  const key = `${issuer}\n${name}`;
  let data = cache.get(key);
  if (!data) {
    const file = BRAND_FILES[name];
    const raw = readFileSync(here(`../brand/${file.source}`));
    data = file.text ? Buffer.from(raw.toString('utf8').split('{{ISSUER}}').join(issuer), 'utf8') : raw;
    cache.set(key, data);
  }
  return data;
};

const zips = new Map<string, Buffer>();

/** The skill folder as it should land in `.claude/skills/`. */
export const skillZip = (issuer: string): Buffer => {
  const cached = zips.get(issuer);
  if (cached) return cached;
  const data = zip([
    { name: 'gorkaapi-button/SKILL.md', data: brandFile('gorkaapi-button/SKILL.md', issuer) },
    { name: 'gorkaapi-button/assets/gorka-button.css', data: brandFile('gorka-button.css', issuer) },
    { name: 'gorkaapi-button/assets/gorka-mark.png', data: brandFile('gorka-mark.png', issuer) },
    { name: 'gorkaapi-button/assets/gorka-logo.png', data: brandFile('gorka-logo.png', issuer) },
  ]);
  zips.set(issuer, data);
  return data;
};

const send = (res: Response, type: string, data: Buffer, download?: string): void => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', env().isProduction ? 'public, max-age=3600' : 'no-cache');
  res.type(type);
  if (download) res.attachment(download);
  res.send(data);
};

export const brandRouter = (): Router => {
  const router = Router();

  for (const [name, file] of Object.entries(BRAND_FILES)) {
    router.get(`/brand/${name}`, (_req, res) => {
      send(res, file.type, brandFile(name as BrandFile, env().ISSUER_URL));
    });
  }

  router.get('/brand/gorkaapi-button.zip', (_req, res) => {
    send(res, 'application/zip', skillZip(env().ISSUER_URL), 'gorkaapi-button.zip');
  });

  return router;
};
