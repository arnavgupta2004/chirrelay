import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** After build, inject the list of emitted files into dist/sw.js so the shell is precached. */
function injectPrecache(): Plugin {
  let outDir = 'dist';
  return {
    name: 'chirrelay-inject-precache',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const files = walk(outDir)
        .map((f) => relative(outDir, f).split('\\').join('/'))
        .filter((f) => f !== 'sw.js');
      const urls = ['./', ...files.map((f) => `./${f}`)].sort();
      const hash = createHash('sha256');
      for (const f of files.sort()) {
        hash.update(f);
        hash.update(readFileSync(join(outDir, f)));
      }
      const swPath = join(outDir, 'sw.js');
      const sw = readFileSync(swPath, 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify(urls));
      writeFileSync(swPath, sw);
    },
  };
}

export default defineConfig({
  base: '/chirrelay/',
  plugins: [react(), injectPrecache()],
  build: {
    // Emit the microphone AudioWorklet as a real file (precached) instead of a data: URL,
    // which some browsers handle inconsistently in audioWorklet.addModule().
    assetsInlineLimit: (file) => (file.includes('worklet') ? false : undefined),
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
