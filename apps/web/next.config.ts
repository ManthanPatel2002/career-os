import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // /api/v1/* is proxied to the API at request time by src/app/api/v1/[...path]/route.ts.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
  poweredByHeader: false,
  output: 'standalone',
  outputFileTracingRoot: require('node:path').join(__dirname, '../../'),
};

export default nextConfig;
