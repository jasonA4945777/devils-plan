// 把模型的餘弦相似度（cosine）換算成遊戲顯示用的百分比。
//
// bge-small-zh 的特性：毫不相關的兩個詞通常落在 0.25～0.35，
// 強烈相關的詞約 0.7～0.8，好的近義詞（醫生／醫師、朋友／好友）約 0.78～0.95，同一個詞是 1.0。
//
// 換算採「分段直線」，由下面幾個點連起來：
//   cos 0.30 以下 → 0%
//   cos 0.777    → 90%（遊戲門檻：好的近義詞剛好能過）
//   cos 1.00     → 100%（只有幾乎一模一樣的詞才會到 100%）
// 90% 以上的區間被壓縮，所以近義詞通常落在 90～97%，不會直接顯示 100%。

export const DEFAULT_CALIBRATION = Object.freeze({
  points: Object.freeze([
    [0.3, 0],
    [0.777, 90],
    [1.0, 100],
  ]),
});

export function cosineToPercent(cosine, { points } = DEFAULT_CALIBRATION) {
  if (!Number.isFinite(cosine)) return 0;
  if (cosine <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (cosine >= last[0]) return last[1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (cosine <= x1) {
      const [x0, y0] = points[i - 1];
      const y = y0 + ((cosine - x0) / (x1 - x0)) * (y1 - y0);
      // 只有真的到達最高點才顯示 100，避免 99.96 四捨五入成 100
      return Math.min(Math.floor(y * 10) / 10, last[1] - 0.1);
    }
  }
  return last[1];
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
