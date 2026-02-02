const esbuild = require('esbuild');
const path = require('path');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const extensionConfig = {
  entryPoints: ['src/extension-minimal.ts'],
  bundle: true,
  outfile: 'out/extension-minimal.js',
  external: ['vscode', 'snowflake-sdk'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: !production,
  minify: production,
  treeShaking: true,
  define: {
    'process.env.NODE_ENV': production ? '"production"' : '"development"'
  },
  logLevel: 'info'
};

async function build() {
  try {
    if (watch) {
      const ctx = await esbuild.context(extensionConfig);
      await ctx.watch();
      console.log('[watch] Build started...');
    } else {
      await esbuild.build(extensionConfig);
      console.log('[build] Build complete!');
    }
  } catch (err) {
    console.error('Build failed:', err);
    process.exit(1);
  }
}

build();
