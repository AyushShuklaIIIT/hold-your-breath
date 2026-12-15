import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      external: [
        '@smartspectra/node-sdk',
        /^@smartspectra\/node-sdk(\/.*)?$/,
        'koffi',
      ],
    },
  },
});
