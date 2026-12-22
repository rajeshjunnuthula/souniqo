'use client';

import type {
  LoginRequest,
  PublicUser,
  RegisterRequest,
} from '@souniqo/contracts';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { ApiClient } from '@/lib/api/apiClient';
import { defaultApiClient } from '@/lib/api/defaultClient';

/** Who is looking at the page. `loading` lasts only until the first answer from the API. */
export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; user: PublicUser };

export interface AuthContextValue {
  state: AuthState;
  login: (input: LoginRequest) => Promise<void>;
  register: (input: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export interface AuthProviderProps {
  /** The API client to use; tests pass a fake. */
  client?: ApiClient;
  children: ReactNode;
}

export function AuthProvider({
  client = defaultApiClient,
  children,
}: AuthProviderProps): ReactElement {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    void client.currentUser().then(
      (user) => {
        if (!cancelled) {
          setState({ status: 'authenticated', user });
        }
      },
      () => {
        // Not logged in, or the API cannot be reached: either way, show the logged-out page.
        if (!cancelled) {
          setState({ status: 'anonymous' });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client]);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      login: async (input) => {
        setState({ status: 'authenticated', user: await client.login(input) });
      },
      register: async (input) => {
        setState({
          status: 'authenticated',
          user: await client.register(input),
        });
      },
      logout: async () => {
        await client.logout();
        setState({ status: 'anonymous' });
      },
    }),
    [client, state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === undefined) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}
