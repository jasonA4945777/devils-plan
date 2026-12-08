// 把模型的餘弦相似度（cosine）換算成遊戲顯示用的百分比。
//
// bge-small-zh 的特性：毫不相關的兩個詞通常落在 0.25～0.35，
// 強烈相關的詞約 0.7～0.8，好的近義詞（醫生／醫師、汽車／轎車、颱風／颶風）約 0.78～0.9，同一個詞是 1.0。
// HIGH 定在 0.83，讓「好的近義詞」能達到 90% 門檻（cos 0.777 ≈ 90%）。
// 因此採線性拉伸：cos <= LOW 視為 0%，cos >= HIGH 視為 100%。
// 這兩個值可以在 config 調整，以後換模型時也要重新校正。

export const DEFAULT_CALIBRATION = Object.freeze({ low: 0.3, high: 0.83 });

export function cosineToPercent(cosine, { low, high } = DEFAULT_CALIBRATION) {
  if (!Number.isFinite(cosine)) return 0;
  const t = (cosine - low) / (high - low);
  const clamped = Math.min(1, Math.max(0, t));
  return Math.round(clamped * 1000) / 10; // 一位小數
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}
