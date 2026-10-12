import { describe, expect, it } from 'vitest';
import { SAMPLE_NAMES, sampleCode } from '../src/lib/docs.js';
import { highlight, langOf } from '../src/lib/highlight.js';

const strip = (html: string): string =>
  html.replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));

describe('syntax colouring', () => {
  it.each(SAMPLE_NAMES)('%s comes back character for character once the colour is removed', (name) => {
    // Colouring must never add, drop or move a character of a sample a
    // student is going to copy.
    const source = sampleCode(name, 'https://gorkaapi.pl');
    const html = highlight(source, langOf(name));
    expect(strip(html)).toBe(source);
    expect(html).toContain('class="tok-');
  });

  it('escapes everything, inside a token and outside one', () => {
    const html = highlight("const x = '<script>'; a < b && c > d", 'js');
    expect(html).not.toMatch(/<(?!\/?span)/);
    expect(html).toContain('<span class="tok-s">&#39;&#60;script&#62;&#39;</span>');
  });

  it('never colours a keyword inside a string or a comment', () => {
    expect(highlight("'return' // const", 'js')).toBe(
      '<span class="tok-s">&#39;return&#39;</span> <span class="tok-c">// const</span>',
    );
    expect(highlight('echo "#not a comment";', 'php')).toContain('<span class="tok-s">&#34;#not a comment&#34;</span>');
  });

  it('knows the languages the samples are written in', () => {
    expect(langOf('express.mjs')).toBe('js');
    expect(langOf('next-page.tsx')).toBe('js');
    expect(langOf('php.php')).toBe('php');
    expect(langOf('python.py')).toBe('py');
    expect(langOf('store-mysql.sql')).toBe('sql');
    expect(langOf('quickstart.sh')).toBe('sh');
    expect(langOf('userinfo.json')).toBe('json');
    expect(langOf('env')).toBe('env');
    expect(langOf('button.html')).toBe('html');
  });
});
