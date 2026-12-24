import type { Metadata } from 'next';
import { Geist, Geist_Mono as GeistMono } from 'next/font/google';
import type { ReactElement, ReactNode } from 'react';
import { Toast } from '@heroui/react';
import { AuthProvider } from '@/components/auth/authProvider';
import { LibraryProvider } from '@/components/library/libraryProvider';
import { AppFrame } from '@/components/shell/appFrame';
import { PlayerProvider } from '@/components/player/playerProvider';
import '@/styles/globals.css';
import '@/styles/components.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = GeistMono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'SOUNIQO',
  description: 'Discover and stream music.',
};

export default function rootLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <AuthProvider>
          <LibraryProvider>
            <PlayerProvider>
              <AppFrame>{children}</AppFrame>
            </PlayerProvider>
          </LibraryProvider>
          <Toast.Provider placement="bottom" />
        </AuthProvider>
      </body>
    </html>
  );
}
