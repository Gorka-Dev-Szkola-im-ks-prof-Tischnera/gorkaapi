import { describe, expect, it } from 'vitest';
import { pingDatabase } from '../src/db.js';

describe('database', () => {
  it('answers a ping', async () => {
    await expect(pingDatabase()).resolves.toBeUndefined();
  });
});
