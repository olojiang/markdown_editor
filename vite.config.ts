import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import packageJson from './package.json';

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  plugins: [vue()],
  build: {
    // Monaco 与 Mermaid 均通过动态 import 按需加载；阈值仅用于忽略其懒加载大块提示。
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/monaco-editor/esm/vs/editor/contrib/')) return 'vendor-monaco-contrib';
          if (id.includes('/monaco-editor/esm/vs/editor/standalone/')) return 'vendor-monaco-standalone';
          if (id.includes('/monaco-editor/esm/vs/platform/')) return 'vendor-monaco-platform';
          if (id.includes('/monaco-editor/esm/vs/base/')) return 'vendor-monaco-base';
          if (id.includes('/monaco-editor/esm/vs/')) return 'vendor-monaco-editor';
          if (id.includes('/monaco-vim/')) return 'vendor-monaco-vim';
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 26543,
    strictPort: true,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
