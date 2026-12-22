import type { ReactElement, ReactNode } from 'react';

export interface AuthCardProps {
  title: string;
  lead: string;
  children: ReactNode;
  /** The line under the form, usually a link to the other auth page. */
  footer: ReactNode;
}

/** The shared frame of the login and register pages. */
export function AuthCard({
  title,
  lead,
  children,
  footer,
}: AuthCardProps): ReactElement {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="auth-card__brand">SOUNIQO</p>
        <h1 className="auth-card__title">{title}</h1>
        <p className="auth-card__lead">{lead}</p>
        {children}
        <p className="auth-card__switch">{footer}</p>
      </div>
    </main>
  );
}
