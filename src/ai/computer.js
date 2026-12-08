// 電腦玩家：用相似度引擎出提示、猜秘密詞。
import { normalizeWord } from '../game/rules.js';

function related(a, b) {
  const x = normalizeWord(a), y = normalizeWord(b);
  return x === y || x.includes(y) || y.includes(x);
}

/**
 * 電腦當守方：從詞彙庫挑出一串由遠到近的提示詞。
 * 目標百分比由低到高排列，讓對手越後面越好猜。
 */
export async function makeHints(engine, secret, vocabulary, {
  targets = [12, 28, 42, 54, 64, 74, 84],
  random = Math.random,
} = {}) {
  const pool = vocabulary.filter((w) => !related(w, secret));
  const ranked = await engine.rank(secret, pool);
  const used = new Set();
  const hints = [];
  for (const t of targets) {
    const near = ranked
      .filter((r) => !used.has(r.word))
      .map((r) => ({ ...r, dist: Math.abs(r.percent - t) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 3);
    if (!near.length) break;
    const pick = near[Math.floor(random() * near.length)];
    used.add(pick.word);
    hints.push({ word: pick.word, percent: pick.percent });
  }
  hints.sort((a, b) => a.percent - b.percent);
  return hints;
}

/**
 * 電腦當攻方：在候選詞中找出「與每個提示詞的相似度」最吻合的詞。
 * 對每個候選詞 c，誤差 = Σ (sim(c, hint) − hint.percent)²，誤差越小越可能。
 */
export async function rankCandidates(engine, hints, candidates, exclude = []) {
  const skip = new Set(exclude.map(normalizeWord));
  const pool = candidates.filter(
    (c) => !skip.has(normalizeWord(c)) && !hints.some((h) => related(h.word, c)),
  );
  const errors = new Array(pool.length).fill(0);
  for (const h of hints) {
    const r = await engine.rank(h.word, pool);
    r.forEach((x, i) => {
      const d = x.percent - h.percent;
      // 越接近 100% 的提示越關鍵，給較高權重
      errors[i] += d * d * (1 + h.percent / 50);
    });
  }
  return pool
    .map((word, i) => ({ word, error: errors[i] / Math.max(1, hints.length) }))
    .sort((a, b) => a.error - b.error);
}

// 難度：電腦從前 topK 名候選中隨機挑一個來猜。
export const DIFFICULTY = Object.freeze({
  easy: { label: '簡單', topK: 8 },
  normal: { label: '普通', topK: 5 },
  hard: { label: '困難', topK: 1 },
});

export async function guessSecret(engine, hints, candidates, exclude = [], {
  difficulty = 'normal',
  random = Math.random,
} = {}) {
  const ranked = await rankCandidates(engine, hints, candidates, exclude);
  const { topK } = DIFFICULTY[difficulty] ?? DIFFICULTY.normal;
  const top = ranked.slice(0, topK);
  return top[Math.floor(random() * top.length)]?.word ?? candidates[0];
}
