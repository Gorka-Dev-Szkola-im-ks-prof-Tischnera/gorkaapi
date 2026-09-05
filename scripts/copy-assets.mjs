import { cp } from 'node:fs/promises';

// tsc emits only .ts output, so the EJS views and the stylesheet are copied
// next to the compiled code where import.meta.url resolves them.
await cp('src/views', 'dist/views', { recursive: true });
await cp('src/public', 'dist/public', { recursive: true });
console.log('copied views and public assets into dist/');
