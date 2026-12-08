// 「關聯字」（Hidden Word）遊戲規則，純邏輯、不依賴介面或模型，方便測試。
//
// 流程（每回合）：
//   1. 兩位玩家各自從信封選一個秘密詞，並一個一個給提示詞；
//      每個提示詞會顯示與秘密詞的相似度百分比。
//      某個提示詞達到門檻（預設 90%）才停止給提示，沒有提示數上限。
//      真的想不出來可以「放棄出題」，對手直接拿第 1 階段的分數。
//   2. 對手分三個階段看提示並猜：第 1 階段看到前 1/3 的提示，
//      第 2 階段看到前 2/3，第 3 階段看到全部。每階段猜一次。
//   3. 第 1／2／3 階段猜中，攻方得 6／3／1 分；
//      每猜錯一次，守方依序得 1／2／3 分。
//   4. 共兩回合，第 2 回合分數加倍。

export const DEFAULT_CONFIG = Object.freeze({
  threshold: 90,
  maxHints: Infinity, // 不限制提示數，避免守方故意給一堆模糊提示拿分
  maxHintLength: 12,
  attackPoints: [6, 3, 1],
  defensePoints: [1, 2, 3],
  roundMultipliers: [1, 2],
  stages: 3,
});

export function normalizeWord(w) {
  return String(w ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/臺/g, '台')
    .toLowerCase();
}

/** 第 stage 階段（1 起算）可以看到幾個提示。 */
export function visibleHintCount(totalHints, stage, stages = 3) {
  if (totalHints <= 0) return 0;
  return Math.min(totalHints, Math.ceil((totalHints * stage) / stages));
}

/** 檢查提示詞是否合法；合法回傳 null，否則回傳原因（繁中）。 */
export function validateHint(secret, hints, hint, config = DEFAULT_CONFIG) {
  const h = normalizeWord(hint);
  const s = normalizeWord(secret);
  if (!h) return '請輸入提示詞';
  if ([...h].length > config.maxHintLength) return `提示詞最多 ${config.maxHintLength} 個字`;
  if (h === s) return '不能直接說出秘密詞';
  if (h.includes(s) || s.includes(h)) return '提示詞不能包含秘密詞（或被秘密詞包含）';
  if (hints.some((x) => normalizeWord(x.word) === h)) return '這個提示詞已經用過了';
  return null;
}

export class Match {
  constructor(playerNames, config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.players = playerNames.map((name) => ({ name, envelope: null, usedWords: [], score: 0 }));
    this.round = 1;
    this.totalRounds = this.config.roundMultipliers.length;
    this.log = [];
    this.#startRound();
    this.phase = { type: 'envelope', player: 0 };
  }

  get multiplier() {
    return this.config.roundMultipliers[this.round - 1];
  }

  #startRound() {
    // defenses[i] = 玩家 i 守的那一局
    this.defenses = this.players.map(() => ({
      secret: null,
      hints: [],
      finished: false,
      guesses: [],
      solved: false,
      gaveUp: false,
      done: false,
    }));
  }

  // ---------- 選信封 ----------
  chooseEnvelope(player, envelopeIndex) {
    this.#expect('envelope', player);
    this.players[player].envelope = envelopeIndex;
    this.phase = player + 1 < this.players.length
      ? { type: 'envelope', player: player + 1 }
      : { type: 'secret', player: 0 };
  }

  // ---------- 守方：選秘密詞 ----------
  chooseSecret(player, word) {
    this.#expect('secret', player);
    const w = normalizeWord(word);
    if (!w) throw new Error('請選擇秘密詞');
    if (this.players[player].usedWords.includes(w)) throw new Error('這個詞上一回合用過了');
    this.defenses[player].secret = String(word).trim();
    this.players[player].usedWords.push(w);
    this.phase = { type: 'hint', player };
  }

  // ---------- 守方：給提示 ----------
  checkHint(player, hint) {
    const d = this.defenses[player];
    return validateHint(d.secret, d.hints, hint, this.config);
  }

  /** percent 由相似度引擎算好後傳入。回傳 { finished }。 */
  addHint(player, hint, percent) {
    this.#expect('hint', player);
    const err = this.checkHint(player, hint);
    if (err) throw new Error(err);
    const d = this.defenses[player];
    d.hints.push({ word: String(hint).trim(), percent });
    if (percent >= this.config.threshold || d.hints.length >= this.config.maxHints) {
      d.finished = true;
      this.#afterDefense(player);
    }
    return { finished: d.finished };
  }

  /**
   * 守方放棄出題：提示結束，對手直接得到第 1 階段猜中的分數。
   * 回傳 { attacker, attackerGain }。
   */
  giveUp(player) {
    this.#expect('hint', player);
    const d = this.defenses[player];
    const attacker = this.attackerOf(player);
    const attackerGain = this.config.attackPoints[0] * this.multiplier;
    this.players[attacker].score += attackerGain;
    d.finished = true;
    d.gaveUp = true;
    d.done = true;
    this.log.push({ round: this.round, attacker, target: player, secret: d.secret, hints: d.hints, guesses: [], gaveUp: true });
    this.#afterDefense(player);
    return { attacker, attackerGain };
  }

  /** 誰負責猜 target 的秘密詞。 */
  attackerOf(target) {
    return (target + 1) % this.players.length;
  }

  #afterDefense(player) {
    const next = player + 1;
    if (next < this.players.length) {
      this.phase = { type: 'secret', player: next };
    } else {
      this.#nextAttack(0);
    }
  }

  /** 從 target 開始，找下一個還沒結束（沒放棄）的守方進行攻擊。 */
  #nextAttack(target) {
    for (let t = target; t < this.players.length; t++) {
      if (!this.defenses[t].done) {
        this.phase = { type: 'attack', player: this.attackerOf(t), target: t, stage: 1 };
        return;
      }
    }
    this.phase = { type: 'roundEnd', round: this.round };
  }

  // ---------- 攻方：猜 ----------
  visibleHints(target, stage) {
    const d = this.defenses[target];
    return d.hints.slice(0, visibleHintCount(d.hints.length, stage, this.config.stages));
  }

  /** 回傳 { correct, stage, attackerGain, defenderGain, done, secret? } */
  guess(attacker, guessWord) {
    this.#expect('attack', attacker);
    const { target, stage } = this.phase;
    const d = this.defenses[target];
    const correct = normalizeWord(guessWord) === normalizeWord(d.secret);
    const m = this.multiplier;
    let attackerGain = 0, defenderGain = 0;
    d.guesses.push({ word: String(guessWord).trim(), stage, correct });
    if (correct) {
      attackerGain = this.config.attackPoints[stage - 1] * m;
      this.players[attacker].score += attackerGain;
      d.solved = true;
    } else {
      defenderGain = this.config.defensePoints[stage - 1] * m;
      this.players[target].score += defenderGain;
    }
    const done = correct || stage >= this.config.stages;
    if (done) {
      d.done = true;
      this.log.push({ round: this.round, attacker, target, secret: d.secret, hints: d.hints, guesses: d.guesses });
      this.#afterAttack(target);
    } else {
      this.phase = { ...this.phase, stage: stage + 1 };
    }
    return { correct, stage, attackerGain, defenderGain, done, secret: done ? d.secret : undefined };
  }

  #afterAttack(target) {
    this.#nextAttack(target + 1);
  }

  nextRound() {
    if (this.phase.type !== 'roundEnd') throw new Error('回合尚未結束');
    if (this.round >= this.totalRounds) {
      this.phase = { type: 'matchEnd' };
      return;
    }
    this.round += 1;
    this.#startRound();
    this.phase = { type: 'secret', player: 0 };
  }

  winner() {
    const scores = this.players.map((p) => p.score);
    const best = Math.max(...scores);
    const winners = this.players.filter((p) => p.score === best);
    return winners.length === 1 ? winners[0] : null; // null = 平手
  }

  #expect(type, player) {
    if (this.phase.type !== type || this.phase.player !== player) {
      throw new Error(`現在不是這個動作（目前階段：${this.phase.type}）`);
    }
  }
}
