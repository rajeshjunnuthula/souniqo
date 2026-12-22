import { hash } from '@node-rs/argon2';
import { describe, expect, it } from 'vitest';
import {
  argonParameters,
  maxConcurrentHashes,
  PasswordService,
} from './passwordService.js';

const service = new PasswordService();
const password = 'correct horse battery staple';

describe('PasswordService', () => {
  it('uses Argon2id at the agreed settings (19 MiB, 2 passes, 1 thread)', async () => {
    expect(argonParameters).toEqual({
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    expect(await service.hash(password)).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/,
    );
  });

  it('never contains the password in the hash', async () => {
    expect(await service.hash(password)).not.toContain('horse');
  });

  it('salts every hash, so the same password hashes differently each time', async () => {
    expect(await service.hash(password)).not.toBe(await service.hash(password));
  });

  it('verifies the right password and rejects wrong ones', async () => {
    const stored = await service.hash(password);
    expect(await service.verify(stored, password)).toBe(true);
    expect(await service.verify(stored, password + ' ')).toBe(false);
    expect(await service.verify(stored, password.toUpperCase())).toBe(false);
    expect(await service.verify(stored, '')).toBe(false);
  });

  it('handles unicode and the maximum length', async () => {
    const long = 'é'.repeat(128);
    expect(await service.verify(await service.hash(long), long)).toBe(true);
  });

  it('answers false (never throws) for a malformed stored hash', async () => {
    expect(await service.verify('not-a-hash', password)).toBe(false);
    expect(await service.verify('', password)).toBe(false);
    expect(await service.verify('$argon2id$garbage', password)).toBe(false);
  });

  it('can burn time against a dummy hash without throwing', async () => {
    await expect(service.verifyAgainstDummy(password)).resolves.toBeUndefined();
  });

  describe('needsRehash', () => {
    it('is false for a hash made with the current settings', async () => {
      expect(service.needsRehash(await service.hash(password))).toBe(false);
    });

    it('is true for a hash made with weaker settings', async () => {
      const weaker = await hash(password, {
        memoryCost: 8192,
        timeCost: 1,
        parallelism: 1,
      });
      expect(service.needsRehash(weaker)).toBe(true);
    });

    it('is true for anything that is not an Argon2id hash', () => {
      expect(service.needsRehash('plaintext')).toBe(true);
      expect(service.needsRehash('$2b$12$abcdefghijklmnopqrstuv')).toBe(true);
    });
  });

  it('caps parallel hashing to protect small servers', () => {
    expect(maxConcurrentHashes).toBe(2);
  });
});
