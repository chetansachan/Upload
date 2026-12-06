import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/api.ts', 'src/server.ts', 'src/worker.ts', 'src/migrate-cli.ts', 'src/create-bucket-cli.ts'],
  format: ['esm'],
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  external: ['sharp'],
});
