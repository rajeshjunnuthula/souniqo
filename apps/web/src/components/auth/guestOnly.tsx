'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { routes } from '@/lib/routes';
import { useAuth } from './authProvider';

/** For pages that make no sense when logged in (login, register): sends logged-in visitors home. */
export function GuestOnly({ children }: { children: ReactNode }): ReactNode {
  const { state } = useAuth();
  const router = useRouter();
  const isAuthenticated = state.status === 'authenticated';

  useEffect(() => {
    if (isAuthenticated) {
      router.replace(routes.home);
    }
  }, [isAuthenticated, router]);

  return isAuthenticated ? null : children;
}
