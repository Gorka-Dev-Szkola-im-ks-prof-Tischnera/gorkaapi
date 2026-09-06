/**
 * Accessibility settings, kept in a cookie because there is no JavaScript.
 *
 * `script-src 'none'` is a deliberate choice for an identity provider, and it
 * stays that way: the one page where a student types a password should not be
 * able to run a script at all. That rules out the usual localStorage toggle,
 * so the switches post a form, the answer lands in a cookie, and the head
 * partial turns it into classes on <body>. Everything after that is CSS.
 *
 * The value is a compact string rather than JSON so it stays inside a single
 * short cookie and survives being read by eye in devtools: `m1c0f1z125`.
 */

export const A11Y_COOKIE = 'gorka_a11y';
export const A11Y_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

export const A11Y_ZOOM_STEPS = [100, 110, 125, 150] as const;
export type A11yZoom = (typeof A11Y_ZOOM_STEPS)[number];

export interface A11ySettings {
  /** Stop the marquee, the letter entrance and the floating objects. */
  reduceMotion: boolean;
  /** Drop the paper grid, harden the borders, black ink on white. */
  highContrast: boolean;
  /** Straighten every rotated card, sticker and chip. */
  flatLayout: boolean;
  /** Whole-page scale, the same idea as browser zoom. */
  zoom: A11yZoom;
}

export const A11Y_DEFAULTS: A11ySettings = {
  reduceMotion: false,
  highContrast: false,
  flatLayout: false,
  zoom: 100,
};

const isZoom = (value: number): value is A11yZoom =>
  (A11Y_ZOOM_STEPS as readonly number[]).includes(value);

/**
 * Anything unparseable answers with the defaults. A cookie written by an older
 * build, or by hand, must never take a page down.
 */
export const parseA11y = (raw: string | null): A11ySettings => {
  if (!raw) return A11Y_DEFAULTS;
  const match = /^m([01])c([01])f([01])z(\d{3})$/.exec(raw.trim());
  if (!match) return A11Y_DEFAULTS;
  const zoom = Number(match[4]);
  return {
    reduceMotion: match[1] === '1',
    highContrast: match[2] === '1',
    flatLayout: match[3] === '1',
    zoom: isZoom(zoom) ? zoom : A11Y_DEFAULTS.zoom,
  };
};

export const serializeA11y = (settings: A11ySettings): string =>
  `m${settings.reduceMotion ? 1 : 0}c${settings.highContrast ? 1 : 0}f${
    settings.flatLayout ? 1 : 0
  }z${settings.zoom}`;

/**
 * Reads one settings form body. Absent checkboxes mean off, which is what a
 * browser sends for an unticked box, so the form always posts the full state.
 */
export const a11yFromForm = (body: Record<string, unknown>): A11ySettings => {
  const on = (name: string): boolean => {
    const value = body[name];
    return value === 'on' || value === '1' || value === 'true';
  };
  const zoom = Number(body.zoom);
  return {
    reduceMotion: on('motion'),
    highContrast: on('contrast'),
    flatLayout: on('flat'),
    zoom: isZoom(zoom) ? zoom : A11Y_DEFAULTS.zoom,
  };
};

/** The class list the head partial puts on <body>. */
export const a11yBodyClass = (settings: A11ySettings): string => {
  const classes: string[] = [];
  if (settings.reduceMotion) classes.push('a11y-motion');
  if (settings.highContrast) classes.push('a11y-contrast');
  if (settings.flatLayout) classes.push('a11y-flat');
  if (settings.zoom !== 100) classes.push(`a11y-zoom-${settings.zoom}`);
  return classes.join(' ');
};
