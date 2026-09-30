import { cp } from 'node:fs/promises';

// tsc emits only .ts output, so the EJS views, the stylesheet and the docs
// code samples are copied next to the compiled code where import.meta.url
// resolves them.
await cp('src/views', 'dist/views', { recursive: true });
await cp('src/public', 'dist/public', { recursive: true });
await cp('src/docs', 'dist/docs', { recursive: true });
console.log('copied views, public assets and docs samples into dist/');
