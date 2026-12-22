import type { Metadata } from 'next';
import NextLink from 'next/link';
import type { ReactElement } from 'react';
import { AuthCard } from '@/components/auth/authCard';
import { GuestOnly } from '@/components/auth/guestOnly';
import { RegisterForm } from '@/components/auth/registerForm';
import { routes } from '@/lib/routes';

export const metadata: Metadata = { title: 'Create account · SOUNIQO' };

export default function register(): ReactElement {
  return (
    <GuestOnly>
      <AuthCard
        footer={
          <>
            Already have an account?{' '}
            <NextLink className="auth-card__link" href={routes.login}>
              Log in
            </NextLink>
          </>
        }
        lead="Free. Start listening in a minute."
        title="Create your account"
      >
        <RegisterForm />
      </AuthCard>
    </GuestOnly>
  );
}
