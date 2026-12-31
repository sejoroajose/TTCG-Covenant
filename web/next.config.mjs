/**
 * TTCG Covenant web app (Next.js).
 *
 * Single Vercel deployment: the App Router serves both the UI and the
 * /api/* route handlers; the data layer is SQLite through libSQL
 * (local file in development, Turso / any libSQL endpoint in production).
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // libSQL ships native bindings + dynamic requires; keep it out of the bundle.
  serverExternalPackages: ['@libsql/client', 'libsql'],
}

export default nextConfig
