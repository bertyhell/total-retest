import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Two bundles, both IIFE so they can be dropped in with a plain <script> tag.
 *
 * Vite's library mode (Rollup underneath) rather than a second bundler: the
 * repo already depends on Vite for the dashboard, and adding esbuild directly
 * would mean maintaining two build tools to produce the same thing.
 *
 * `recorder` is the full bundle. `network-recorder` is a tiny standalone
 * buffer for apps that must decide *whether* to record only after fetching the
 * current user — see src/network-recorder.ts.
 */
export default defineConfig(({ mode }) => {
  const isNetworkOnly = mode === 'network-recorder';

  return {
    define: {
      // rrweb branches on this; without it the bundle carries dev-only warnings.
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      // The two entries are built by separate invocations, so the second must
      // not wipe the first.
      emptyOutDir: !isNetworkOnly,
      target: 'es2018',
      minify: 'esbuild',
      sourcemap: true,
      lib: {
        entry: resolve(
          __dirname,
          isNetworkOnly ? 'src/network-recorder.ts' : 'src/index.ts',
        ),
        name: isNetworkOnly ? 'TotalRetestNetworkRecorder' : 'TotalRetestRecorder',
        formats: ['iife'],
        fileName: () => (isNetworkOnly ? 'network-recorder.js' : 'recorder.js'),
      },
      rollupOptions: {
        // Everything is inlined: the snippet must work on any page with no
        // module loader and no second request.
        external: [],
      },
    },
  };
});
