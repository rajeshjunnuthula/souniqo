import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { requestIdMiddleware } from './requestIdMiddleware.js';

function run(incoming?: string) {
  const headers: Record<string, string> = {};
  const req = {
    get: (name: string) => (name === 'x-request-id' ? incoming : undefined),
  } as unknown as Request;
  const res = {
    setHeader: (name: string, value: string) => (headers[name] = value),
  } as unknown as Response;
  const next = vi.fn();
  requestIdMiddleware(req, res, next);
  return { req, headers, next };
}

describe('requestIdMiddleware', () => {
  it('creates an id when none is sent, and returns it in the header', () => {
    const { req, headers, next } = run();
    expect(req.requestId).toMatch(/^req_[0-9a-f]{16}$/);
    expect(headers['X-Request-Id']).toBe(req.requestId);
    expect(next).toHaveBeenCalledOnce();
  });

  it('keeps a well-formed id from the client (for tracing across services)', () => {
    expect(run('trace-abc_12345').req.requestId).toBe('trace-abc_12345');
  });

  it.each([
    'short',
    'has spaces in it',
    'new\nline-injection',
    'x'.repeat(65),
    '<script>alert(1)</script>',
  ])('replaces an unsafe id %j', (incoming) => {
    expect(run(incoming).req.requestId).toMatch(/^req_[0-9a-f]{16}$/);
  });

  it('gives different requests different ids', () => {
    expect(run().req.requestId).not.toBe(run().req.requestId);
  });
});
