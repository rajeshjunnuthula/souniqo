import type { ReactElement } from 'react';
import { AccountPanel } from '@/components/auth/accountPanel';
import { HomeSwitch } from '@/components/home/homeSwitch';
import { StatusPill, type StatusTone } from '@/components/ui/statusPill';
import { getApiStatus, type ApiStatus } from '@/lib/apiStatus';

// Always ask the API at request time; never serve a stale "up" from a build.
export const dynamic = 'force-dynamic';

const statusDisplay: Record<
  ApiStatus['state'],
  { tone: StatusTone; text: string }
> = {
  up: { tone: 'success', text: 'API connected' },
  degraded: { tone: 'warning', text: 'API running, a dependency is down' },
  unreachable: { tone: 'danger', text: 'API not reachable' },
};

export default async function home(): Promise<ReactElement> {
  const status = await getApiStatus();
  const { tone, text } = statusDisplay[status.state];

  return (
    <HomeSwitch
      landing={
        <main className="home">
          <h1>SOUNIQO</h1>
          <p className="home__lead">Discover and stream music.</p>
          <AccountPanel />
          <StatusPill tone={tone}>{text}</StatusPill>
        </main>
      }
    />
  );
}
