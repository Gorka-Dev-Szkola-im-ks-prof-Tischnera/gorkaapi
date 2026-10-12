/**
 * Syntax colouring for the docs code samples, done on the server.
 *
 * The site ships no JavaScript (`script-src 'none'`), so Prism or highlight.js
 * in the browser is not an option, and a whole highlighter as a dependency is a
 * lot for twenty known files. This is a single-pass tokenizer per language:
 * comments, strings, keywords, numbers, function names and a few language
 * specifics. It does not parse; it only has to be right on the samples we
 * ship, and tests/highlight.test.ts holds it to that.
 *
 * Every character of the input ends up escaped, inside a span or outside one,
 * so the result is safe to print with <%- %>.
 */

export type CodeLang = 'js' | 'php' | 'py' | 'sql' | 'sh' | 'json' | 'env' | 'prisma' | 'html';

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const words = (list: string): string => `\\b(?:${list.trim().split(/\s+/).join('|')})\\b`;

const JS_KEYWORDS = words(`
  import from export default const let var function async await return if else
  for of in while new try catch throw typeof delete true false null undefined
  this class extends type interface as`);

const PHP_KEYWORDS = words(`
  function return if else elseif foreach as switch case default exit echo
  require const declare global isset unset array fn null true false new
  static void string int bool`);

const PY_KEYWORDS = words(`
  import from def return if elif else not and or in is None True False for
  while with as class try except raise pass lambda`);

const SQL_KEYWORDS = words(`
  CREATE TABLE PRIMARY KEY NOT NULL DEFAULT UNIQUE INSERT INTO VALUES ON
  CONFLICT DO UPDATE SET RETURNING DUPLICATE SERIAL INT INTEGER TEXT VARCHAR
  CHAR BOOLEAN TIMESTAMP TIMESTAMPTZ AUTO_INCREMENT TRUE FALSE SELECT WHERE
  EXCLUDED CURRENT_TIMESTAMP`);

const PRISMA_KEYWORDS = words(`
  model const await new String Int Boolean DateTime`);

/**
 * Each language is one regex of named alternatives, tried left to right at
 * every position. Order matters: comments and strings come first so a keyword
 * or a `#` inside them is never coloured on its own.
 */
const RULES: Record<CodeLang, RegExp> = {
  js: new RegExp(
    [
      '(?<c>\\/\\/.*|\\/\\*[\\s\\S]*?\\*\\/)',
      "(?<s>'(?:\\\\.|[^'\\\\\\n])*'|\"(?:\\\\.|[^\"\\\\\\n])*\"|`(?:\\\\.|[^`\\\\])*`)",
      `(?<k>${JS_KEYWORDS})`,
      '(?<n>\\b\\d+(?:\\.\\d+)?\\b)',
      '(?<f>\\b[A-Za-z_$][\\w$]*(?=\\())',
      '(?<t></?[A-Za-z][\\w.]*)',
    ].join('|'),
    'g',
  ),
  php: new RegExp(
    [
      '(?<c>\\/\\/.*|#.*|\\/\\*[\\s\\S]*?\\*\\/)',
      "(?<s>'(?:\\\\.|[^'\\\\\\n])*'|\"(?:\\\\.|[^\"\\\\\\n])*\")",
      '(?<k><\\?php\\b)',
      '(?<v>\\$[A-Za-z_]\\w*)',
      `(?<k2>${PHP_KEYWORDS})`,
      '(?<n>\\b\\d+\\b)',
      '(?<f>\\b[A-Za-z_]\\w*(?=\\())',
      '(?<p>\\b[A-Z][A-Z0-9_]{2,}\\b)',
    ].join('|'),
    'g',
  ),
  py: new RegExp(
    [
      '(?<c>#.*)',
      "(?<s>[fb]?'(?:\\\\.|[^'\\\\\\n])*'|[fb]?\"(?:\\\\.|[^\"\\\\\\n])*\")",
      '(?<d>@[\\w.]+)',
      `(?<k>${PY_KEYWORDS})`,
      '(?<n>\\b\\d+\\b)',
      '(?<f>\\b[A-Za-z_]\\w*(?=\\())',
    ].join('|'),
    'g',
  ),
  sql: new RegExp(
    [
      '(?<c>--.*)',
      "(?<s>'(?:''|[^'\\n])*')",
      '(?<v>\\$\\d+|\\?)',
      `(?<k>${SQL_KEYWORDS})`,
      '(?<n>\\b\\d+\\b)',
      '(?<f>\\b[A-Za-z_]\\w*(?=\\())',
    ].join('|'),
    'gi',
  ),
  sh: new RegExp(
    [
      '(?<c>(?:^|(?<=\\s))#.*)',
      "(?<s>'[^'\\n]*'|\"(?:\\\\.|[^\"\\\\\\n])*\")",
      '(?<k>\\b(?:curl|unzip)\\b)',
      '(?<p>(?:^|(?<=\\s))--?[A-Za-z][\\w-]*)',
      '(?<v>&[\\w]+=|\\?[\\w]+=)',
    ].join('|'),
    'gm',
  ),
  json: new RegExp(
    [
      '(?<p>"(?:\\\\.|[^"\\\\\\n])*"(?=\\s*:))',
      '(?<s>"(?:\\\\.|[^"\\\\\\n])*")',
      '(?<k>\\b(?:true|false|null)\\b)',
      '(?<n>-?\\b\\d+(?:\\.\\d+)?\\b)',
    ].join('|'),
    'g',
  ),
  html: new RegExp(
    [
      '(?<c><!--[\\s\\S]*?-->)',
      '(?<s>"[^"\\n]*")',
      '(?<t></?[A-Za-z][\\w-]*|/?>)',
      '(?<p>\\b[a-z][\\w-]*(?==))',
    ].join('|'),
    'g',
  ),
  env: new RegExp(['(?<c>^#.*)', '(?<p>^[A-Z][A-Z0-9_]*(?==))'].join('|'), 'gm'),
  prisma: new RegExp(
    [
      '(?<c>\\/\\/.*)',
      "(?<s>'(?:\\\\.|[^'\\\\\\n])*'|\"(?:\\\\.|[^\"\\\\\\n])*\")",
      '(?<d>@@?[\\w.]+)',
      `(?<k>${PRISMA_KEYWORDS})`,
      '(?<n>\\b\\d+\\b)',
      '(?<f>\\b[A-Za-z_]\\w*(?=\\())',
    ].join('|'),
    'g',
  ),
};

/** Named groups to the one class each colour is drawn with. */
const CLASS: Record<string, string> = {
  c: 'tok-c', // comment
  s: 'tok-s', // string
  k: 'tok-k', // keyword
  k2: 'tok-k',
  n: 'tok-n', // number
  f: 'tok-f', // function name
  v: 'tok-v', // variable, placeholder
  p: 'tok-p', // property, key, flag, constant
  d: 'tok-f', // decorator
  t: 'tok-k', // JSX or HTML tag
};

/** The language a sample file is written in, from its name. */
export const langOf = (fileName: string): CodeLang => {
  const ext = fileName.split('.').pop() ?? '';
  if (['mjs', 'js', 'jsx', 'ts', 'tsx'].includes(ext)) return 'js';
  if (ext === 'php') return 'php';
  if (ext === 'py') return 'py';
  if (ext === 'sql') return 'sql';
  if (ext === 'sh') return 'sh';
  if (ext === 'json') return 'json';
  if (ext === 'html') return 'html';
  if (fileName === 'env') return 'env';
  return 'prisma';
};

/** Escaped HTML with `<span class="tok-*">` around each coloured token. */
export const highlight = (code: string, lang: CodeLang): string => {
  const rule = new RegExp(RULES[lang].source, RULES[lang].flags);
  let out = '';
  let last = 0;
  for (const match of code.matchAll(rule)) {
    const index = match.index ?? 0;
    const text = match[0];
    if (!text) continue;
    const group = Object.entries(match.groups ?? {}).find(([, value]) => value !== undefined)?.[0];
    out += escapeHtml(code.slice(last, index));
    out += group ? `<span class="${CLASS[group]}">${escapeHtml(text)}</span>` : escapeHtml(text);
    last = index + text.length;
  }
  return out + escapeHtml(code.slice(last));
};
