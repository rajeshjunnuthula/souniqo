import { describe, expect, it, vi } from 'vitest';
import { HealthService } from './healthService.js';

const healthy = { $queryRaw: vi.fn().mockResolvedValue([{}]) };
const pingOk = { ping: vi.fn().mockResolvedValue('PONG') };

describe('HealthService.ready', () => {
  it('reports ok when both dependencies answer', async () => {
    const service = new HealthService(healthy, pingOk);
    expect(await service.ready()).toEqual({
      status: 'ok',
      checks: { postgres: 'up', redis: 'up' },
    });
  });

  it('reports unavailable when Postgres fails', async () => {
    const service = new HealthService(
      { $queryRaw: vi.fn().mockRejectedValue(new Error('down')) },
      pingOk,
    );
    expect(await service.ready()).toEqual({
      status: 'unavailable',
      checks: { postgres: 'down', redis: 'up' },
    });
  });

  it('reports unavailable when Redis fails', async () => {
    const service = new HealthService(healthy, {
      ping: vi.fn().mockRejectedValue(new Error('down')),
    });
    expect(await service.ready()).toEqual({
      status: 'unavailable',
      checks: { postgres: 'up', redis: 'down' },
    });
  });

  it('treats a hanging dependency as down instead of hanging', async () => {
    vi.useFakeTimers();
    try {
      const service = new HealthService(
        { $queryRaw: () => new Promise(() => undefined) },
        pingOk,
      );
      const pending = service.ready();
      await vi.advanceTimersByTimeAsync(2500);
      expect(await pending).toEqual({
        status: 'unavailable',
        checks: { postgres: 'down', redis: 'up' },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
