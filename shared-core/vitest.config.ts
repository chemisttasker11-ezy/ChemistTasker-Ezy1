import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The cross-client contracts load real Next/Expo adapter source from sibling
// packages. Resolve their shared-core dependency to this exact source tree
// even in the shared-core-only CI job, where sibling node_modules are absent.
export default defineConfig({
  resolve: {
    alias: {
      '@chemisttasker/shared-core': fileURLToPath(new URL('./src/index.ts', import.meta.url)),
    },
  },
});
