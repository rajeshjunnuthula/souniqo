import { routes } from './routes';

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated';

/**
 * What surrounds a page:
 * - `bare`: the page alone (login and register, and the landing page for visitors)
 * - `shell`: sidebar and player around the page (members)
 * - `waiting`: nothing yet, because we do not know who is looking
 * - `toLogin`: a members-only page opened by a visitor, so send them to log in
 */
export type FrameMode = 'bare' | 'shell' | 'waiting' | 'toLogin';

const authPages: readonly string[] = [routes.login, routes.register];

export function frameModeFor(pathname: string, auth: AuthStatus): FrameMode {
  if (authPages.includes(pathname)) {
    return 'bare';
  }
  switch (auth) {
    case 'loading':
      return 'waiting';
    case 'authenticated':
      return 'shell';
    case 'anonymous':
      return pathname === routes.home ? 'bare' : 'toLogin';
  }
}
