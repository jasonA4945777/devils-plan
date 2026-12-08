import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// onnxruntime-web 是 @huggingface/transformers 的相依套件；直接引用它 dist 內的 WASM 檔
const ortDist = fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/', import.meta.url));

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1000 },
  resolve: { alias: { 'ort-dist/': ortDist } },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
});
