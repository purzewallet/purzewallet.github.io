import { defineConfig, type PluginOption } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';

// Single source of truth for the version shown in the app: package.json.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string };
const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1];
const base = repositoryName && !repositoryName.endsWith('.github.io') ? `/${repositoryName}/` : '/';

export default defineConfig(async ({ mode }) => {
  // `npm run build:analyze` writes dist/stats.html: a treemap of what is in each chunk.
  const analyze: PluginOption[] = [];
  if (mode === 'analyze') {
    const { visualizer } = await import('rollup-plugin-visualizer');
    analyze.push(visualizer({ filename: 'dist/stats.html', gzipSize: true, brotliSize: true, template: 'treemap' }));
  }

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [vue(), ...analyze],
    optimizeDeps: {
      esbuildOptions: {
        target: 'esnext',
      },
    },
    build: {
      target: 'esnext',
      rollupOptions: {
        output: {
          // Stable vendor chunks: the big wallet libraries keep their cache entry across app-only deploys.
          // Only packages the app always needs (or only loads on demand) are named, so nothing lazy turns eager.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/mainnet-js/') || id.includes('/@bitauth/libauth/')) return 'vendor-bch';
            if (id.includes('/lightweight-charts/')) return 'vendor-charts';
            return undefined;
          },
        },
      },
    },
  };
});
