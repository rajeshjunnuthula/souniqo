import { Link } from '@heroui/react';
import { LoginForm } from '@/components/auth/loginForm';

export const metadata = { title: 'Log in · SOUNIQO' };

export default function login() {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="auth-card__brand">SOUNIQO</p>
        <h1 className="auth-card__title">Welcome back</h1>
        <p className="auth-card__lead">Log in to pick up where you left off.</p>
        <LoginForm />
        <p className="auth-card__switch">
          New to SOUNIQO? <Link href="/register">Create an account</Link>
        </p>
      </div>
    </main>
  );
}
