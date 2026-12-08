// 把詞向量的餘弦相似度（cosine）換算成遊戲顯示用的百分比。
//
// 騰訊中文詞向量的特性（實測）：隨便兩個常用詞的中位數約 0.24、九成低於 0.42；
// 同類或常一起出現的詞約 0.6～0.8（蘋果／水果 0.77、公車／巴士 0.79）；
// 非常接近的詞 0.8～0.97（鋼琴／小提琴 0.96、照片／相片 0.97）；同一個詞是 1.0。
//
// 換算採「分段直線」，由下面幾個點連起來：
//   cos 0.20 以下 → 0%
//   cos 0.80     → 90%（遊戲門檻）
//   cos 1.00     → 100%（只有同一個詞才會到 100%）

export const DEFAULT_CALIBRATION = Object.freeze({
  points: Object.freeze([
    [0.2, 0],
    [0.8, 90],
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
