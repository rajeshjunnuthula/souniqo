import type { Metadata } from 'next';
import NextLink from 'next/link';
import type { ReactElement } from 'react';
import { AuthCard } from '@/components/auth/authCard';
import { GuestOnly } from '@/components/auth/guestOnly';
import { LoginForm } from '@/components/auth/loginForm';
import { routes } from '@/lib/routes';

export const metadata: Metadata = { title: 'Log in · SOUNIQO' };

export default function login(): ReactElement {
  return (
    <GuestOnly>
      <AuthCard
        footer={
          <>
            New to SOUNIQO?{' '}
            <NextLink className="auth-card__link" href={routes.register}>
              Create an account
            </NextLink>
          </>
        }
        lead="Log in to pick up where you left off."
        title="Welcome back"
      >
        <LoginForm />
      </AuthCard>
    </GuestOnly>
  );
}
