import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['pdfkit'],
  // Allow the hosted preview origin to load Next.js dev resources (HMR).
  allowedDevOrigins: [
    'pv-fca7793239e6-a37l-227ff853-82d4-424e-af36-eb705e10c862.freebuff.site',
    'pv-fca7793239e6-a37l-e32849a9-d6cc-4101-a45c-54ee5355699a.freebuff.site',
    '4fmljged4g-3002.agent37.app',
  ],
  experimental: {
    // Large exports and slow reasoning models can run for many minutes.
    proxyTimeout: 1_800_000,
  },
};

export default nextConfig;
