import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@hone/domain', '@hone/ui'],
};

export default nextConfig;
