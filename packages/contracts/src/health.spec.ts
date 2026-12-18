import { describe, expect, it } from 'vitest';
import { healthLiveSchema, healthReadySchema } from './health.js';

describe('health contracts', () => {
  it('accepts a live response', () => {
    expect(healthLiveSchema.parse({ status: 'ok' })).toEqual({ status: 'ok' });
  });

  it('accepts a ready response', () => {
    const body = {
      status: 'unavailable',
      checks: { postgres: 'up', redis: 'down' },
    };
    expect(healthReadySchema.parse(body)).toEqual(body);
  });

  it('rejects an unknown dependency status', () => {
    const result = healthReadySchema.safeParse({
      status: 'ok',
      checks: { postgres: 'maybe', redis: 'up' },
    });
    expect(result.success).toBe(false);
  });
});
