import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['pdfkit'],
  // Allow the hosted preview origin to load Next.js dev resources (HMR).
  allowedDevOrigins: ['pv-fca7793239e6-a37l-227ff853-82d4-424e-af36-eb705e10c862.freebuff.site'],
  experimental: {
    // PDF and DOCX generation can take a few seconds on very large manuscripts.
    proxyTimeout: 300_000,
  },
};

export default nextConfig;
