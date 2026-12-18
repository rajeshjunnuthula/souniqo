import { describe, expect, it, vi } from 'vitest';
import { WorkerService } from './workerService.js';

describe('WorkerService', () => {
  it('checks Redis when the application boots', async () => {
    const redis = {
      ping: vi.fn().mockResolvedValue('PONG'),
      quit: vi.fn().mockResolvedValue('OK'),
    };
    await new WorkerService(redis).onApplicationBootstrap();
    expect(redis.ping).toHaveBeenCalledOnce();
  });

  it('fails startup when Redis is unreachable', async () => {
    const redis = {
      ping: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      quit: vi.fn(),
    };
    await expect(
      new WorkerService(redis).onApplicationBootstrap(),
    ).rejects.toThrow('ECONNREFUSED');
  });

  it('closes the Redis connection on shutdown', async () => {
    const redis = {
      ping: vi.fn(),
      quit: vi.fn().mockResolvedValue('OK'),
    };
    await new WorkerService(redis).onApplicationShutdown('SIGTERM');
    expect(redis.quit).toHaveBeenCalledOnce();
  });
});
