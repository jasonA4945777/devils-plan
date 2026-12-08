import { cosine, cosineToPercent, DEFAULT_CALIBRATION } from './calibration.js';

export const DEFAULT_MODEL = 'Xenova/bge-small-zh-v1.5';

/**
 * 關聯字相似度引擎。
 * embedFn: async (string[]) => number[][]（每個詞一個向量）
 * 引擎本身不依賴任何模型套件，方便測試與日後更換（例如改用付費 API）。
 */
export class SimilarityEngine {
  constructor(embedFn, { calibration = DEFAULT_CALIBRATION } = {}) {
    this.embedFn = embedFn;
    this.calibration = calibration;
    this.cache = new Map();
  }

  static normalize(word) {
    return String(word ?? '').trim().replace(/\s+/g, '');
  }

  async embedMany(words) {
    const keys = words.map(SimilarityEngine.normalize);
    const missing = [...new Set(keys.filter((k) => k && !this.cache.has(k)))];
    const BATCH = 32;
    for (let i = 0; i < missing.length; i += BATCH) {
      const chunk = missing.slice(i, i + BATCH);
      const vecs = await this.embedFn(chunk);
      chunk.forEach((k, j) => this.cache.set(k, vecs[j]));
    }
    return keys.map((k) => this.cache.get(k));
  }

  async embed(word) {
    return (await this.embedMany([word]))[0];
  }

  /** 回傳 { cosine, percent }，percent 為 0～100。 */
  async compare(a, b) {
    const na = SimilarityEngine.normalize(a);
    const nb = SimilarityEngine.normalize(b);
    if (na && na === nb) return { cosine: 1, percent: 100 };
    const [va, vb] = await this.embedMany([na, nb]);
    const c = cosine(va, vb);
    return { cosine: c, percent: cosineToPercent(c, this.calibration) };
  }

  /** 對一個目標詞，計算一串詞的百分比（用於電腦出題／猜題）。 */
  async rank(target, words) {
    const [tv] = await this.embedMany([target]);
    const vecs = await this.embedMany(words);
    return words.map((w, i) => {
      const c = cosine(tv, vecs[i]);
      return { word: w, cosine: c, percent: cosineToPercent(c, this.calibration) };
    });
  }
}

/**
 * 以 transformers.js 在瀏覽器（或 Node）內執行 bge-small-zh 模型，不需要 API 金鑰。
 * transformers: 傳入 import('@huggingface/transformers') 的模組。
 */
export async function createTransformersEmbedder(transformers, {
  model = DEFAULT_MODEL,
  dtype = 'q8',
  onProgress,
} = {}) {
  const extractor = await transformers.pipeline('feature-extraction', model, {
    dtype,
    progress_callback: onProgress,
  });
  return async (words) => {
    // bge 使用 [CLS] 向量並正規化
    const out = await extractor(words, { pooling: 'cls', normalize: true });
    return out.tolist();
  };
}
