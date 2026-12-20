import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Router, type Response } from 'express';
import { env } from '../config.js';
import { sampleCode, type SampleName } from '../lib/docs.js';
import { zip } from '../lib/zip.js';

/**
 * The kit for other people's apps at /brand: the button stylesheet, the G mark,
 * the logo, and two skills for AI coding agents.
 *
 * - `gorkaapi-button` only puts the button on a page.
 * - `gorkaapi` builds the whole sign-in: routes, users table and the button.
 *   Its reference code is the docs samples themselves, so the skill and the
 *   docs cannot drift apart.
 *
 * These are the only files on the site meant to be loaded by other origins, so
 * they are served here rather than from /public: helmet's
 * `Cross-Origin-Resource-Policy: same-site` would stop a student's app from
 * showing the mark straight from us. Text files carry `{{ISSUER}}`, filled in
 * like the docs samples, so an agent reading a skill is told this server.
 */

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

const MARKDOWN = 'text/markdown; charset=utf-8';
const PLAIN = 'text/plain; charset=utf-8';

export const BRAND_FILES = {
  'gorka-button.css': { source: 'gorka-button.css', type: 'text/css; charset=utf-8', text: true },
  'gorka-mark.png': { source: 'gorka-mark.png', type: 'image/png', text: false },
  'gorka-logo.png': { source: 'gorka-logo.png', type: 'image/png', text: false },
  'gorkaapi-button/SKILL.md': { source: 'gorkaapi-button/SKILL.md', type: MARKDOWN, text: true },
  'gorkaapi/SKILL.md': { source: 'gorkaapi/SKILL.md', type: MARKDOWN, text: true },
} as const;

export type BrandFile = keyof typeof BRAND_FILES;

/**
 * The code the `gorkaapi` skill points at, by the same names as the docs
 * samples. Served at /brand/gorkaapi/reference/<name> and packed into the zip
 * under reference/.
 */
export const SKILL_REFERENCES = [
  'express.mjs',
  'react-server.mjs',
  'react-app.jsx',
  'react-vite.js',
  'next-lib.ts',
  'next-login.ts',
  'next-callback.ts',
  'next-logout.ts',
  'next-page.tsx',
  'php.php',
  'python.py',
  'refresh.mjs',
  'refresh.php',
  'refresh.py',
  'store-postgres.sql',
  'store-mysql.sql',
  'store-prisma',
  'popup.js',
  'popup-express.mjs',
  'popup-callback.html',
] as const satisfies readonly SampleName[];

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

/**
 * The button skill without its front matter, as reference/button.md of the
 * full skill. A second SKILL.md inside one skill would register twice.
 */
const buttonReference = (issuer: string): Buffer =>
  Buffer.from(brandFile('gorkaapi-button/SKILL.md', issuer).toString('utf8').replace(/^---\n[\s\S]*?\n---\n+/, ''), 'utf8');

/** One file under /brand/gorkaapi/reference/, or null if there is no such file. */
export const skillReference = (name: string, issuer: string): Buffer | null => {
  if (name === 'button.md') return buttonReference(issuer);
  if ((SKILL_REFERENCES as readonly string[]).includes(name)) {
    return Buffer.from(sampleCode(name as SampleName, issuer), 'utf8');
  }
  return null;
};

export type SkillName = 'gorkaapi' | 'gorkaapi-button';

const assets = (skill: SkillName, issuer: string) => [
  { name: `${skill}/assets/gorka-button.css`, data: brandFile('gorka-button.css', issuer) },
  { name: `${skill}/assets/gorka-mark.png`, data: brandFile('gorka-mark.png', issuer) },
  { name: `${skill}/assets/gorka-logo.png`, data: brandFile('gorka-logo.png', issuer) },
];

const zips = new Map<string, Buffer>();

/** A skill folder as it should land in `.claude/skills/`. */
export const skillZip = (skill: SkillName, issuer: string): Buffer => {
  const key = `${issuer}\n${skill}`;
  const cached = zips.get(key);
  if (cached) return cached;
  const references =
    skill === 'gorkaapi'
      ? [...SKILL_REFERENCES, 'button.md'].map((name) => ({
          name: `gorkaapi/reference/${name}`,
          data: skillReference(name, issuer) as Buffer,
        }))
      : [];
  const data = zip([
    { name: `${skill}/SKILL.md`, data: brandFile(`${skill}/SKILL.md`, issuer) },
    ...references,
    ...assets(skill, issuer),
  ]);
  zips.set(key, data);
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

  // Plain text, so an agent that fetches one gets the code and a browser
  // shows it instead of downloading it.
  router.get('/brand/gorkaapi/reference/:name', (req, res, next) => {
    const data = skillReference(req.params.name, env().ISSUER_URL);
    if (!data) return next();
    send(res, req.params.name.endsWith('.md') ? MARKDOWN : PLAIN, data);
  });

  for (const skill of ['gorkaapi', 'gorkaapi-button'] as const) {
    router.get(`/brand/${skill}.zip`, (_req, res) => {
      send(res, 'application/zip', skillZip(skill, env().ISSUER_URL), `${skill}.zip`);
    });
  }

  return router;
};
