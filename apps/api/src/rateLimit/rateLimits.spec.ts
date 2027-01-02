import { describe, expect, it } from 'vitest';
import { rateLimits } from './rateLimits.js';
import { sharedLimitKey } from './sharedLimitKey.js';

describe('rateLimits', () => {
  it('shares the limits that protect accounts and allowances between copies of the API', () => {
    const shared = Object.entries(rateLimits)
      .filter(
        ([, rule]) =>
          'generateKey' in rule && rule.generateKey === sharedLimitKey,
      )
      .map(([name]) => name);
    expect(shared).toEqual([
      'login',
      'register',
      'catalogSearch',
      'aiSearch',
      'loginPerEmail',
    ]);
  });
});
