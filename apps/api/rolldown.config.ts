import { defineConfig } from 'rolldown';
import { esmExternalRequirePlugin } from 'rolldown/plugins';

/** The older-style package to pack, and the newer-style ones it loads with `require()`. */
const packed = '@nestjs/throttler';
const requiredByPacked = ['@nestjs/common', '@nestjs/core', 'reflect-metadata'];

/** Our own files, and the helper modules the plugin makes up. */
const ownModule = /^(\.|\/|builtin:)/;

/**
 * Packs the built API into one file for Vercel. Vercel does not let an older-style (CommonJS)
 * package `require()` a newer-style (ES module) one, and @nestjs/throttler does that with Nest.
 * Packing it with our code turns those calls into imports. Every other package stays outside.
 */
export default defineConfig({
  input: 'dist/main.js',
  platform: 'node',
  external: (id) =>
    !ownModule.test(id) && id !== packed && !requiredByPacked.includes(id),
  plugins: [esmExternalRequirePlugin({ external: requiredByPacked })],
  output: { file: 'dist/vercel/main.js', format: 'esm', sourcemap: true },
});
