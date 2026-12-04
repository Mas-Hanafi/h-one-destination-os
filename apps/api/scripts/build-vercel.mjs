import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const apiDir = resolve(import.meta.dirname, '..');

// 1. Copy official H ONE PDF letterhead & PNG logo into apps/api/assets/ for serverless packaging
const assetsDir = resolve(apiDir, 'assets');
mkdirSync(assetsDir, { recursive: true });
for (const file of ['hone-invoice-letterhead.pdf', 'hone-logo.png']) {
  const src = resolve(apiDir, '../../packages/integrations/assets', file);
  if (existsSync(src)) {
    copyFileSync(src, resolve(assetsDir, file));
  }
}

// 2. Bundle NestJS tsc output + @hone/* internal TS workspace packages into pure ESM JS
// Third-party npm dependencies stay external so Vercel NFT traces them cleanly.
await build({
  entryPoints: [resolve(apiDir, 'dist/vercel-handler.js')],
  outfile: resolve(apiDir, 'dist/vercel-bundle.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: false,
  keepNames: true,
  plugins: [
    {
      name: 'externalize-non-hone-packages',
      setup(b) {
        b.onResolve({ filter: /.*/ }, (args) => {
          if (
            args.kind === 'entry-point' ||
            args.path.startsWith('.') ||
            args.path.startsWith('/') ||
            /^[A-Za-z]:[\\/]/.test(args.path) ||
            args.path.startsWith('@hone/')
          ) {
            return null; // bundle local files & @hone/* workspace packages into pure JS
          }
          return { path: args.path, external: true };
        });
      },
    },
  ],
});

console.log('[build-vercel] Built apps/api/dist/vercel-bundle.mjs + copied H ONE invoice assets.');
