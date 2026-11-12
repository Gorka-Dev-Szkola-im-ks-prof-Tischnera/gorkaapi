import { cp } from 'node:fs/promises';

// tsc emits only .ts output, so the EJS views, the stylesheet, the docs
// code samples and the button kit with the agent skills are copied next to
// the compiled code where import.meta.url resolves them.
await cp('src/views', 'dist/views', { recursive: true });
await cp('src/public', 'dist/public', { recursive: true });
await cp('src/docs', 'dist/docs', { recursive: true });
await cp('src/brand', 'dist/brand', { recursive: true });
console.log('copied views, public assets, docs samples and the button kit with the agent skills into dist/');
