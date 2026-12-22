'use client';

import { Button, buttonVariants } from '@heroui/react';
import NextLink from 'next/link';
import { useState, type ReactElement } from 'react';
import { routes } from '@/lib/routes';
import { useAuth } from './authProvider';

type LogoutState = 'idle' | 'pending' | 'failed';

/** Shows "Log in / Create account" to visitors and "Signed in as … / Log out" to members. */
export function AccountPanel(): ReactElement {
  const { state, logout } = useAuth();
  const [logoutState, setLogoutState] = useState<LogoutState>('idle');

  async function handleLogout(): Promise<void> {
    setLogoutState('pending');
    try {
      await logout();
      setLogoutState('idle');
    } catch {
      setLogoutState('failed');
    }
  }

  switch (state.status) {
    case 'loading':
      return (
        <p aria-busy="true" className="account-panel__note">
          Checking your session…
        </p>
      );
    case 'anonymous':
      return (
        <nav aria-label="Account" className="account-panel">
          <NextLink
            className={buttonVariants({ variant: 'primary' })}
            href={routes.login}
          >
            Log in
          </NextLink>
          <NextLink
            className={buttonVariants({ variant: 'secondary' })}
            href={routes.register}
          >
            Create account
          </NextLink>
        </nav>
      );
    case 'authenticated':
      return (
        <div className="account-panel">
          <p>
            Signed in as <strong>{state.user.displayName}</strong>
          </p>
          <Button
            isPending={logoutState === 'pending'}
            variant="secondary"
            onPress={() => {
              void handleLogout();
            }}
          >
            Log out
          </Button>
          {logoutState === 'failed' ? (
            <p className="account-panel__note" role="alert">
              Could not log out. Please try again.
            </p>
          ) : null}
        </div>
      );
  }
}
