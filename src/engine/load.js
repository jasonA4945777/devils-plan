// 在瀏覽器載入詞向量檔（public/vectors/，約 25 MB，第一次下載後瀏覽器會快取）。
import { WordVectorEngine, parseVectorFiles } from './wordvectors.js';
import { makeConverter } from './convert.js';

const BASE = import.meta.env.BASE_URL;

async function fetchWithProgress(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} 下載失敗（${res.status}）`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.arrayBuffer();
  const reader = res.body.getReader();
  const out = new Uint8Array(total);
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (got + value.length > out.length) {
      // content-length 是壓縮後大小時，改用一般方式讀
      return (await fetch(url)).arrayBuffer();
    }
    out.set(value, got);
    got += value.length;
    onBytes?.(got / total);
  }
  return out.buffer.slice(0, got);
}

export async function loadEngine(onProgress) {
  const dir = `${BASE}vectors/`;
  const [meta, words, vectors] = await Promise.all([
    fetch(`${dir}meta.json`).then((r) => r.json()),
    fetch(`${dir}words.txt`).then((r) => r.text()),
    fetchWithProgress(`${dir}vectors.bin`, onProgress),
  ]);
  return new WordVectorEngine(parseVectorFiles(meta, words, vectors), makeConverter());
}
