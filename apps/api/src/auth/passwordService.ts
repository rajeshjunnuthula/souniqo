import { hash, verify } from '@node-rs/argon2';
import { Injectable } from '@nestjs/common';
import { ConcurrencyLimiter } from '../common/concurrencyLimiter.js';

/**
 * Argon2id at the OWASP minimum (19 MiB, 2 passes, 1 thread). The library's default
 * algorithm is Argon2id; the numbers are repeated here so they never change silently.
 */
export const argonParameters = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * At most two hashes at once. Node's thread pool already allows only four, so memory is
 * bounded either way (measured: 103 MiB peak with this cap, 141 MiB without, on a 0.25 CPU
 * container). The cap mainly keeps a login burst from hogging the threads other work needs.
 */
export const maxConcurrentHashes = 2;

const phcPattern = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/;

@Injectable()
export class PasswordService {
  private readonly limiter = new ConcurrencyLimiter(maxConcurrentHashes);
  private dummyHash: Promise<string> | undefined;

  hash(password: string): Promise<string> {
    return this.limiter.run(() => hash(password, argonParameters));
  }

  /** False for a wrong password and also for a malformed stored hash. */
  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await this.limiter.run(() => verify(passwordHash, password));
    } catch {
      return false;
    }
  }

  /**
   * Burns the same time as a real check. Used when the email is unknown, so response
   * time does not reveal which emails have accounts.
   */
  async verifyAgainstDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash('souniqo-dummy-password-for-timing');
    await this.verify(await this.dummyHash, password);
  }

  /** True when the stored hash was made with weaker settings than the current ones. */
  needsRehash(passwordHash: string): boolean {
    const match = phcPattern.exec(passwordHash);
    if (!match) {
      return true;
    }
    return (
      Number(match[1]) !== argonParameters.memoryCost ||
      Number(match[2]) !== argonParameters.timeCost ||
      Number(match[3]) !== argonParameters.parallelism
    );
  }
}
