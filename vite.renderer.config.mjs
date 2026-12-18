import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Inject environment-appropriate CSP meta tag without relaxing production builds. */
function cspMetaPlugin(isServe) {
  return {
    name: 'hold-your-breath-csp',
    transformIndexHtml(html) {
      const policy = isServe
        ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' mediastream: blob:; worker-src 'self' blob:; connect-src 'self' ws: http://localhost:* https://localhost:*;"
        : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' mediastream: blob:; worker-src 'self' blob:;";

      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: policy,
            },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
  };
}

// https://vitejs.dev/config
export default defineConfig(({ command }) => ({
  base: './',
  plugins: [react(), cspMetaPlugin(command === 'serve')],
}));
