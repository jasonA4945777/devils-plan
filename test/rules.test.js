import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Match, validateHint, visibleHintCount } from '../src/game/rules.js';
import { cosineToPercent } from '../src/engine/calibration.js';
import { WordVectorEngine } from '../src/engine/wordvectors.js';
import { makeConverter } from '../src/engine/convert.js';
import { makeHints, rankCandidates } from '../src/ai/computer.js';

test('cosine 換算百分比', () => {
  assert.equal(cosineToPercent(1), 100);
  assert.equal(cosineToPercent(0.2), 0);
  assert.equal(cosineToPercent(0.8), 90);
  assert.ok(Math.abs(cosineToPercent(0.5) - 45) < 0.2);
  assert.ok(cosineToPercent(0.95) < 100); // 近義詞不會到 100
  assert.ok(cosineToPercent(0.9999) < 100);
  assert.equal(cosineToPercent(NaN), 0);
});

test('各階段可見提示數', () => {
  assert.deepEqual([1, 2, 3].map((s) => visibleHintCount(9, s)), [3, 6, 9]);
  assert.deepEqual([1, 2, 3].map((s) => visibleHintCount(4, s)), [2, 3, 4]);
  assert.deepEqual([1, 2, 3].map((s) => visibleHintCount(1, s)), [1, 1, 1]);
});

test('提示詞檢查', () => {
  assert.equal(validateHint('蘋果', [], '水果'), null);
  assert.match(validateHint('蘋果', [], '蘋果'), /不能直接/);
  assert.match(validateHint('蘋果', [], '蘋果派'), /包含/);
  assert.match(validateHint('蘋果', [], '蘋'), /包含/);
  assert.match(validateHint('蘋果', [{ word: '水果' }], ' 水果 '), /用過/);
  assert.match(validateHint('蘋果', [], ''), /請輸入/);
});

function playDefense(m, p, secret, percents) {
  m.chooseSecret(p, secret);
  percents.forEach((pc, i) => m.addHint(p, `提示${p}-${i}`, pc));
}

test('完整兩回合對戰與計分', () => {
  const m = new Match(['甲', '乙']);
  m.chooseEnvelope(0, 0);
  m.chooseEnvelope(1, 1);
  // 第 1 回合：甲 6 個提示，最後一個 >= 95% 停止
  playDefense(m, 0, '蘋果', [10, 20, 30, 40, 50, 96]);
  assert.equal(m.phase.type, 'secret');
  playDefense(m, 1, '咖啡', [10, 20, 30]);
  assert.equal(m.phase.type, 'hint'); // 還沒到 95%，繼續
  m.addHint(1, '提示X', 99);
  assert.deepEqual(m.phase, { type: 'attack', player: 1, target: 0, stage: 1 });
  assert.equal(m.visibleHints(0, 1).length, 2);
  // 乙攻甲：第 2 階段猜中 → 甲 +1（猜錯一次），乙 +3
  assert.equal(m.guess(1, '香蕉').correct, false);
  const r = m.guess(1, '蘋果');
  assert.equal(r.correct, true);
  assert.equal(r.attackerGain, 3);
  // 甲攻乙：三次全錯 → 乙 +1+2+3
  m.guess(0, 'a'); m.guess(0, 'b');
  const last = m.guess(0, 'c');
  assert.equal(last.done, true);
  assert.equal(last.secret, '咖啡');
  assert.equal(m.phase.type, 'roundEnd');
  assert.deepEqual(m.players.map((p) => p.score), [1, 9]);
  // 第 2 回合加倍；不能重複用同一個秘密詞
  m.nextRound();
  assert.throws(() => m.chooseSecret(0, '蘋果'), /用過/);
  playDefense(m, 0, '醫生', [95]);
  playDefense(m, 1, '警察', [95]);
  assert.equal(m.guess(1, '醫生').attackerGain, 12);
  m.guess(0, '警察');
  assert.equal(m.players[1].score, 9 + 12);
  assert.equal(m.players[0].score, 1 + 12);
  m.nextRound();
  assert.equal(m.phase.type, 'matchEnd');
  assert.equal(m.winner().name, '乙');
});

test('提示數達上限也會停止', () => {
  const m = new Match(['甲', '乙'], { maxHints: 3 });
  m.chooseEnvelope(0, 0); m.chooseEnvelope(1, 1);
  playDefense(m, 0, '蘋果', [10, 20, 30]);
  assert.equal(m.phase.type, 'secret');
});

test('不在自己的回合不能行動', () => {
  const m = new Match(['甲', '乙']);
  assert.throws(() => m.chooseEnvelope(1, 0));
});

// 假的詞向量：用字元重疊當作相似度，測試引擎與電腦玩家邏輯
function fakeEngine(words, convert = (w) => [w]) {
  const dim = 64;
  const vectors = new Int8Array(words.length * dim);
  words.forEach((w, i) => {
    vectors.fill(1, i * dim, (i + 1) * dim);
    for (const ch of w) vectors[i * dim + (ch.codePointAt(0) % dim)] += 60;
  });
  return new WordVectorEngine({ words, vectors, dim }, convert);
}

test('詞向量引擎：相同詞 100%、繁簡轉換、拆詞、不認識的詞', async () => {
  const eng = fakeEngine(['医生', '医院', '珍珠', '奶茶', '汽车'], makeConverter());
  assert.equal((await eng.compare('醫生', '醫生')).percent, 100);
  assert.ok(eng.knows('醫生')); // 繁體轉簡體後查到
  assert.equal(eng.lookup('醫院').key, '医院');
  assert.deepEqual(eng.lookup('珍珠奶茶').parts, ['珍珠', '奶茶']); // 查不到就拆開
  assert.equal(eng.knows('火星文'), false);
  const r = await eng.compare('醫生', '火星文');
  assert.equal(r.percent, null);
  assert.deepEqual(r.unknown, ['火星文']);
  const a = (await eng.compare('醫生', '醫院')).percent;
  const b = (await eng.compare('醫生', '汽車')).percent;
  assert.ok(a > b);
});

test('電腦出題：提示由遠到近、不含秘密詞', async () => {
  const vocab = ['蘋果', '蘋果派', '水果', '果汁', '果園', '汽車', '天空', '大海', '火車', '果醬'];
  const eng = fakeEngine(vocab);
  const hints = await makeHints(eng, '蘋果', vocab, { targets: [10, 50, 90], random: () => 0 });
  assert.equal(hints.length, 3);
  assert.ok(hints.every((h) => !h.word.includes('蘋果')));
  for (let i = 1; i < hints.length; i++) assert.ok(hints[i].percent >= hints[i - 1].percent);
});

test('電腦猜題：最吻合的候選詞排第一', async () => {
  const vocab = ['蘋果', '汽車', '天空', '大海', '火車'];
  const eng = fakeEngine([...vocab, '果汁', '水果']);
  const hints = [];
  for (const w of ['果汁', '水果']) hints.push({ word: w, percent: (await eng.compare('蘋果', w)).percent });
  const ranked = await rankCandidates(eng, hints, vocab);
  assert.equal(ranked[0].word, '蘋果');
});

test('預設：90% 門檻、沒有提示上限', () => {
  const m = new Match(['甲', '乙']);
  m.chooseEnvelope(0, 0); m.chooseEnvelope(1, 1);
  m.chooseSecret(0, '醫生');
  for (let i = 0; i < 30; i++) m.addHint(0, `模糊${i}`, 20);
  assert.equal(m.phase.type, 'hint');
  m.addHint(0, '醫師', 90);
  assert.equal(m.phase.type, 'secret');
});

test('放棄出題：對手直接得第 1 階段分數，並跳過該局猜題', () => {
  const m = new Match(['甲', '乙']);
  m.chooseEnvelope(0, 0); m.chooseEnvelope(1, 1);
  m.chooseSecret(0, '醫生');
  m.addHint(0, '白袍', 30);
  assert.deepEqual(m.giveUp(0), { attacker: 1, attackerGain: 6 });
  m.chooseSecret(1, '警察');
  m.addHint(1, '警官', 96);
  // 甲的那局已結束，直接輪到甲猜乙
  assert.deepEqual(m.phase, { type: 'attack', player: 0, target: 1, stage: 1 });
  m.guess(0, '警察');
  assert.equal(m.phase.type, 'roundEnd');
  assert.deepEqual(m.players.map((p) => p.score), [6, 6]);
  // 第 2 回合放棄分數加倍；兩人都放棄就直接回合結束
  m.nextRound();
  m.chooseSecret(0, '颱風'); m.giveUp(0);
  m.chooseSecret(1, '雨傘'); m.giveUp(1);
  assert.equal(m.phase.type, 'roundEnd');
  assert.deepEqual(m.players.map((p) => p.score), [18, 18]);
});
