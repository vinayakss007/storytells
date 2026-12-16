import type { Metadata, Viewport } from 'next';
import './styles/base.css';
import './styles/dashboard.css';
import './styles/wizard.css';
import './styles/review.css';
import './styles/workspace-shell.css';
import './styles/workspace-left.css';
import './styles/workspace-center.css';
import './styles/workspace-right.css';
import './styles/responsive.css';

export const metadata: Metadata = {
  title: 'Storyloom — AI Novel Studio',
  description:
    'Plan, write, audit, and export full-length novels with a persistent story memory that keeps every character, thread, and clue consistent from Chapter 1 to the finale.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1f3a30',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
