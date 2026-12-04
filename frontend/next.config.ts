import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || undefined;

const nextConfig: NextConfig = {
  // Static export: `npm run build` writes a fully static site to `out/`
  // (replays /trace.json without any backend, e.g. on Vercel).
  output: "export",
  basePath,
  images: { unoptimized: true },
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
