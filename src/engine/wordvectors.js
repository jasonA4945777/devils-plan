// 詞向量相似度引擎（騰訊 AI Lab 中文詞向量）。
//
// 做法：每個「詞」對應一組事先訓練好的向量，兩個詞的關聯度 = 兩個向量的餘弦相似度。
// 詞向量是從大量文章裡「哪些詞常出現在相似的上下文」學來的，
// 所以 公車／巴士、貓／狗 這類詞會很接近。
//
// 騰訊詞向量以簡體為主，所以查詢前會先用 OpenCC 把繁體（台灣用字）轉成簡體。
// 查不到的詞（例如 珍珠奶茶）會切成查得到的較短詞（珍珠＋奶茶）再取平均；
// 連單字都查不到，就視為「不認識的詞」。
import { cosineToPercent, DEFAULT_CALIBRATION } from './calibration.js';

export class WordVectorEngine {
  /**
   * words: string[]（簡體），vectors: Int8Array（words.length × dim），dim: number
   * convert: (繁體) => [候選簡體寫法...]
   */
  constructor({ words, vectors, dim }, convert, { calibration = DEFAULT_CALIBRATION } = {}) {
    this.words = words;
    this.vectors = vectors;
    this.dim = dim;
    this.convert = convert;
    this.calibration = calibration;
    this.index = new Map();
    words.forEach((w, i) => { if (!this.index.has(w)) this.index.set(w, i); });
    this.cache = new Map();
    this.maxWordLength = 8;
  }

  static normalize(word) {
    return String(word ?? '').trim().replace(/\s+/g, '');
  }

  #row(i) {
    const v = new Float32Array(this.dim);
    const off = i * this.dim;
    let n = 0;
    for (let k = 0; k < this.dim; k++) { v[k] = this.vectors[off + k]; n += v[k] * v[k]; }
    n = Math.sqrt(n) || 1;
    for (let k = 0; k < this.dim; k++) v[k] /= n;
    return v;
  }

  /** 把一串簡體字切成詞表裡有的詞（由左到右、取最長）。切不完回傳 null。 */
  #segment(s) {
    const parts = [];
    let i = 0;
    const chars = [...s];
    while (i < chars.length) {
      let found = null;
      for (let len = Math.min(this.maxWordLength, chars.length - i); len >= 1; len--) {
        const piece = chars.slice(i, i + len).join('');
        if (this.index.has(piece)) { found = piece; break; }
      }
      if (!found) return null;
      parts.push(found);
      i += [...found].length;
    }
    return parts;
  }

  /**
   * 查一個詞：回傳 { key, vector, parts } 或 null（不認識）。
   * key 是實際查到的簡體詞；parts 是被拆開時的組成詞。
   */
  lookup(word) {
    const w = WordVectorEngine.normalize(word);
    if (!w) return null;
    if (this.cache.has(w)) return this.cache.get(w);
    let result = null;
    const candidates = [...new Set([...this.convert(w), w])];
    for (const c of candidates) {
      if (this.index.has(c)) {
        result = { key: c, vector: this.#row(this.index.get(c)), parts: [c] };
        break;
      }
    }
    if (!result) {
      for (const c of candidates) {
        const parts = this.#segment(c);
        if (!parts) continue;
        const v = new Float32Array(this.dim);
        for (const p of parts) {
          const r = this.#row(this.index.get(p));
          for (let k = 0; k < this.dim; k++) v[k] += r[k];
        }
        let n = 0;
        for (let k = 0; k < this.dim; k++) n += v[k] * v[k];
        n = Math.sqrt(n) || 1;
        for (let k = 0; k < this.dim; k++) v[k] /= n;
        result = { key: parts.join('+'), vector: v, parts };
        break;
      }
    }
    this.cache.set(w, result);
    return result;
  }

  knows(word) {
    return this.lookup(word) !== null;
  }

  #cos(a, b) {
    let d = 0;
    for (let k = 0; k < this.dim; k++) d += a[k] * b[k];
    return d;
  }

  /** 回傳 { cosine, percent, unknown }；unknown 為不認識的詞（陣列），此時 percent 為 null。 */
  async compare(a, b) {
    const na = WordVectorEngine.normalize(a);
    const nb = WordVectorEngine.normalize(b);
    if (na && na === nb) return { cosine: 1, percent: 100, unknown: [] };
    const la = this.lookup(na);
    const lb = this.lookup(nb);
    const unknown = [!la && na, !lb && nb].filter(Boolean);
    if (unknown.length) return { cosine: null, percent: null, unknown };
    if (la.key === lb.key) return { cosine: 1, percent: 100, unknown: [] }; // 只是繁簡／異體字不同
    const c = this.#cos(la.vector, lb.vector);
    return { cosine: c, percent: cosineToPercent(c, this.calibration), unknown: [] };
  }

  /** 對目標詞，計算一串詞的百分比；不認識的詞會被略過。 */
  async rank(target, words) {
    const t = this.lookup(target);
    if (!t) return [];
    const out = [];
    for (const w of words) {
      const l = this.lookup(w);
      if (!l) continue;
      const c = l.key === t.key ? 1 : this.#cos(t.vector, l.vector);
      out.push({ word: w, cosine: c, percent: cosineToPercent(c, this.calibration) });
    }
    return out;
  }

  /** 相容舊介面：預先查詢（建立快取）。 */
  async embedMany(words) {
    for (const w of words) this.lookup(w);
  }
}

/** 解析 public/vectors/ 底下的三個檔案。 */
export function parseVectorFiles(metaJson, wordsText, vectorBuffer) {
  const meta = typeof metaJson === 'string' ? JSON.parse(metaJson) : metaJson;
  const words = wordsText.split('\n');
  const vectors = new Int8Array(vectorBuffer);
  if (vectors.length !== words.length * meta.dim) {
    throw new Error(`詞向量檔大小不符：${vectors.length} ≠ ${words.length} × ${meta.dim}`);
  }
  return { words, vectors, dim: meta.dim, meta };
}
