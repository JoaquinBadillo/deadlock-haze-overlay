import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  output: 'server',
  adapter: node({
    mode: 'standalone',
  }),
  security: {
    checkOrigin: false,
  },
  server: {
    host: '0.0.0.0',
    port: 4321,
  },
});
