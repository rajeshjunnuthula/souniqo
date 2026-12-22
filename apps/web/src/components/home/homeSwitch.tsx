'use client';

import type { ReactElement, ReactNode } from 'react';
import { useAuth } from '../auth/authProvider';
import { Discover } from './discover';

/** The home address shows the landing page to visitors and the music to members. */
export function HomeSwitch({ landing }: { landing: ReactNode }): ReactElement {
  const { state } = useAuth();
  return state.status === 'authenticated' ? <Discover /> : <>{landing}</>;
}
