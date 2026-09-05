// Fails when a variable in .env.example has no row in the README's
// "Environment variables" table, or the table documents one that no longer
// exists. Part of the Railway readiness checklist.
import { readFileSync } from 'node:fs';

const example = readFileSync('.env.example', 'utf8');
const readme = readFileSync('README.md', 'utf8');

const declared = [...example.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]);

const section = readme.split('## Environment variables')[1]?.split('\n## ')[0] ?? '';
const documented = new Set([...section.matchAll(/^\|\s*`([A-Z][A-Z0-9_]*)`/gm)].map((m) => m[1]));

const missing = declared.filter((name) => !documented.has(name));
const extra = [...documented].filter((name) => !declared.includes(name));

for (const name of declared) {
  console.log(`${documented.has(name) ? 'documented' : 'MISSING   '}  ${name}`);
}

if (missing.length || extra.length) {
  if (missing.length) console.error(`\nNot documented in README.md: ${missing.join(', ')}`);
  if (extra.length) console.error(`\nDocumented but not in .env.example: ${extra.join(', ')}`);
  process.exit(1);
}

console.log(`\nAll ${declared.length} variables in .env.example are documented in README.md.`);
