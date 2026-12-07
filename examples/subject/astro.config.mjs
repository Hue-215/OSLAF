import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import oslaf from 'oslaf';

export default defineConfig({
  adapter: node({ mode: 'standalone' }),
  integrations: [oslaf({ subject: 'math', progress: 'server' })],
});
