import type { NextConfig } from 'next';

const vercel = process.env.VERCEL === '1' || process.env.CREWLOCAL_VERCEL === '1';
const configuredUpstream = process.env.CREWLOCAL_UPSTREAM_URL?.trim();

function vercelUpstream() {
  if (!vercel || !configuredUpstream) return;
  let url: URL;
  try {
    url = new URL(configuredUpstream);
  } catch {
    throw new Error('CREWLOCAL_UPSTREAM_URL must be the HTTPS origin of the persistent CrewLocal server.');
  }
  if (url.protocol !== 'https:' || (configuredUpstream !== url.origin && configuredUpstream !== url.origin + '/')) {
    throw new Error('CREWLOCAL_UPSTREAM_URL must be an HTTPS origin without credentials, a path, a query, or a fragment.');
  }
  const vercelHosts = [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL];
  if (vercelHosts.some(host => host?.toLowerCase() === url.host)) {
    throw new Error('CREWLOCAL_UPSTREAM_URL must point to a separate server, so the Vercel rewrite does not loop.');
  }
  return url.origin;
}

const upstream = vercelUpstream();
const config: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ['libsql'],
  env: { CREWLOCAL_VERCEL_MODE: vercel ? '1' : '0' },
  ...(upstream && {
    async rewrites() {
      return { beforeFiles: [{ source: '/:path*', destination: upstream + '/:path*' }], afterFiles: [], fallback: [] };
    },
  }),
};

export default config;
