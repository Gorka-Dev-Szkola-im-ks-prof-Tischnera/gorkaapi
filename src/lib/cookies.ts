import type { Request, Response } from 'express';
import { env } from '../config.js';

/**
 * Express 5 does not parse cookies and cookie-parser is not in the dependency
 * list, so we read the header directly. Values are URL encoded on the way out.
 */
export const readCookie = (req: Request, name: string): string | null => {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
};

export type CookieOptions = { maxAgeMs?: number; path?: string };

export const setCookie = (res: Response, name: string, value: string, options: CookieOptions = {}): void => {
  res.cookie(name, value, {
    httpOnly: true,
    secure: env().cookieSecure,
    sameSite: 'lax',
    path: options.path ?? '/',
    ...(options.maxAgeMs === undefined ? {} : { maxAge: options.maxAgeMs }),
  });
};

export const clearCookie = (res: Response, name: string, path = '/'): void => {
  res.clearCookie(name, {
    httpOnly: true,
    secure: env().cookieSecure,
    sameSite: 'lax',
    path,
  });
};
