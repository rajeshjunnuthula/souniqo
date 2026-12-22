import { describe, expect, it } from 'vitest';
import { frameModeFor, type AuthStatus, type FrameMode } from './appFrame';

const cases: [string, AuthStatus, FrameMode][] = [
  ['/login', 'anonymous', 'bare'],
  ['/login', 'loading', 'bare'],
  ['/login', 'authenticated', 'bare'],
  ['/register', 'anonymous', 'bare'],
  ['/register', 'authenticated', 'bare'],
  ['/', 'loading', 'waiting'],
  ['/', 'anonymous', 'bare'],
  ['/', 'authenticated', 'shell'],
  ['/search', 'loading', 'waiting'],
  ['/search', 'anonymous', 'toLogin'],
  ['/search', 'authenticated', 'shell'],
  ['/anything-else', 'anonymous', 'toLogin'],
  ['/anything-else', 'authenticated', 'shell'],
];

describe('frameModeFor', () => {
  it.each(cases)('%s while %s is %s', (pathname, auth, mode) => {
    expect(frameModeFor(pathname, auth)).toBe(mode);
  });
});
