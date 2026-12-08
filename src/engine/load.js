// 在瀏覽器載入相似度模型。第一次約下載 25 MB，之後瀏覽器會快取。
import * as transformers from '@huggingface/transformers';
import { SimilarityEngine, createTransformersEmbedder, DEFAULT_MODEL } from './similarity.js';
// onnxruntime 的 WASM 由網站自己提供（預設會去 jsdelivr CDN 下載）
import asyncifyMjs from 'ort-dist/ort-wasm-simd-threaded.asyncify.mjs?url';
import asyncifyWasm from 'ort-dist/ort-wasm-simd-threaded.asyncify.wasm?url';
import plainMjs from 'ort-dist/ort-wasm-simd-threaded.mjs?url';
import plainWasm from 'ort-dist/ort-wasm-simd-threaded.wasm?url';

function oldSafariWithoutWebGPU() {
  const ua = navigator.userAgent;
  const m = /Version\/(\d+).*Safari/.exec(ua);
  return !!m && !/Chrome|Chromium|Edg/.test(ua) && Number(m[1]) < 26 && !('gpu' in navigator);
}

const BASE = import.meta.env.BASE_URL;

export async function loadEngine(onProgress) {
  const { env } = transformers;
  const abs = (u) => new URL(u, location.href).href;
  env.backends.onnx.wasm.wasmPaths = oldSafariWithoutWebGPU()
    ? { mjs: abs(plainMjs), wasm: abs(plainWasm) }
    : { mjs: abs(asyncifyMjs), wasm: abs(asyncifyWasm) };
  const params = new URLSearchParams(location.search);
  if (params.has('localModels')) {
    // 自架模型：把模型檔放在 public/models/<模型名稱>/ 底下
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = new URL(`${BASE}models/`, location.href).pathname; // 需用路徑而非完整網址，transformers.js 才會偵測到 tokenizer
  } else {
    env.allowLocalModels = false;
  }
  const files = new Map();
  const embed = await createTransformersEmbedder(transformers, {
    model: params.get('model') || DEFAULT_MODEL,
    onProgress: (p) => {
      if (p.status === 'progress' && p.total) {
        files.set(p.file, [p.loaded, p.total]);
        let loaded = 0, total = 0;
        for (const [l, t] of files.values()) { loaded += l; total += t; }
        onProgress?.(loaded / total);
      }
    },
  });
  return new SimilarityEngine(embed);
}
