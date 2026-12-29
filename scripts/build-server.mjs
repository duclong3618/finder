// Đóng gói máy chủ (TypeScript + shared) thành server/dist/index.mjs bằng esbuild.
// Các gói npm (express, colyseus, ...) để ngoài, cài bằng npm khi chạy.
import { build } from 'esbuild';

await build({
  entryPoints: ['server/src/index.ts'],
  outfile: 'server/dist/index.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  logLevel: 'info',
});
