import { describe, expect, it } from 'vitest';
import {
  A11Y_DEFAULTS,
  A11Y_ZOOM_STEPS,
  a11yBodyClass,
  a11yFromForm,
  parseA11y,
  serializeA11y,
  type A11ySettings,
} from '../src/lib/a11y.js';
import { LEGAL_DOCS, LEGAL_PATHS, legalDoc, type LegalSlug } from '../src/lib/legal.js';

const SLUGS = Object.keys(LEGAL_PATHS) as LegalSlug[];

describe('accessibility settings cookie', () => {
  const loud: A11ySettings = {
    reduceMotion: true,
    highContrast: false,
    flatLayout: true,
    zoom: 125,
  };

  it('round-trips through the cookie value', () => {
    expect(parseA11y(serializeA11y(loud))).toEqual(loud);
    expect(serializeA11y(loud)).toBe('m1c0f1z125');
  });

  it('falls back to the defaults for anything it cannot read', () => {
    // A cookie from an older build, a truncated one, or one edited by hand
    // must never take a page down.
    for (const raw of [null, '', 'nonsense', 'm1c0f1', 'm2c0f1z100', 'm1c0f1z12']) {
      expect(parseA11y(raw)).toEqual(A11Y_DEFAULTS);
    }
  });

  it('keeps the switches when only the zoom level is unknown', () => {
    // A zoom step we stopped offering should cost the reader that one setting,
    // not the other three they also chose.
    expect(parseA11y('m1c1f0z999')).toEqual({
      reduceMotion: true,
      highContrast: true,
      flatLayout: false,
      zoom: 100,
    });
  });

  it('reads a posted form, treating an absent checkbox as off', () => {
    expect(a11yFromForm({ motion: 'on', zoom: '150' })).toEqual({
      reduceMotion: true,
      highContrast: false,
      flatLayout: false,
      zoom: 150,
    });
    expect(a11yFromForm({})).toEqual(A11Y_DEFAULTS);
  });

  it('ignores a zoom level that is not one of the offered steps', () => {
    expect(a11yFromForm({ zoom: '400' }).zoom).toBe(100);
    expect(A11Y_ZOOM_STEPS).toContain(100);
  });

  it('emits one body class per active setting, and none at the defaults', () => {
    expect(a11yBodyClass(A11Y_DEFAULTS)).toBe('');
    expect(a11yBodyClass(loud)).toBe('a11y-motion a11y-flat a11y-zoom-125');
  });
});

describe('legal documents', () => {
  it('has every document in both languages', () => {
    for (const lang of ['pl', 'en'] as const) {
      for (const slug of SLUGS) {
        const doc = legalDoc(lang, slug);
        expect(doc.slug).toBe(slug);
        expect(doc.title.length).toBeGreaterThan(0);
        expect(doc.sections.length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the two languages structurally in step', () => {
    // Not a translation check: it catches a section added to one language and
    // forgotten in the other, which is how a page ends up half translated.
    for (const slug of SLUGS) {
      expect(LEGAL_DOCS.en[slug].sections).toHaveLength(LEGAL_DOCS.pl[slug].sections.length);
    }
  });

  it('gives every section an id unique within its document', () => {
    // The ids are the table-of-contents anchors: a duplicate silently sends
    // two entries to the same place.
    for (const lang of ['pl', 'en'] as const) {
      for (const slug of SLUGS) {
        const ids = legalDoc(lang, slug).sections.map((section) => section.id);
        expect(new Set(ids).size).toBe(ids.length);
      }
    }
  });

  it('puts the settings form on the accessibility page and nowhere else', () => {
    for (const lang of ['pl', 'en'] as const) {
      for (const slug of SLUGS) {
        const hasForm = legalDoc(lang, slug).sections.some((section) =>
          section.blocks.some((block) => block.kind === 'settings'),
        );
        expect(hasForm).toBe(slug === 'accessibility');
      }
    }
  });
});
