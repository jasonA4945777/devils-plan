import { loadEngine } from './engine/load.js';
import { Match, DEFAULT_CONFIG } from './game/rules.js';
import { ENVELOPES, VOCABULARY, CLOSERS } from './data/words.js';
import { makeDefense, guessSecret, DIFFICULTY } from './ai/computer.js';

const app = document.getElementById('app');
const statusEl = document.getElementById('engine-status');

// ---------------- 模型 ----------------
let engine = null;
const enginePromise = loadEngine((ratio) => {
  statusEl.textContent = `詞向量下載中 ${Math.round(ratio * 100)}%`;
})
  .then(async (e) => {
    engine = e;
    statusEl.textContent = '詞向量已就緒';
    statusEl.classList.add('ready');
    return e;
  })
  .catch((err) => {
    console.error(err);
    statusEl.textContent = '詞向量載入失敗，請重新整理';
    statusEl.classList.add('error');
    throw err;
  });

async function getEngine() {
  return engine ?? enginePromise;
}

// ---------------- 小工具 ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel) => app.querySelector(sel);
const $$ = (sel) => [...app.querySelectorAll(sel)];

function render(html) {
  app.innerHTML = html;
  const first = app.querySelector('[autofocus]');
  first?.focus();
}

function pctBar(percent, threshold = DEFAULT_CONFIG.threshold) {
  const hot = percent >= threshold ? ' hot' : '';
  return `<div class="bar${hot}"><div class="fill" style="width:${Math.max(1, percent)}%"></div><span>${percent.toFixed(1)}%</span></div>`;
}

function hintList(hints, { numbered = true } = {}) {
  if (!hints.length) return '<p class="muted">（還沒有提示）</p>';
  return `<ol class="hints${numbered ? '' : ' plain'}">${hints.map((h) => `<li><span class="word">${esc(h.word)}</span>${h.percent == null ? '<span class="muted">不認識這個詞</span>' : pctBar(h.percent)}</li>`).join('')}</ol>`;
}

function onSubmit(sel, fn) {
  $(sel).addEventListener('submit', (e) => { e.preventDefault(); fn(new FormData(e.target)); });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  if (!nav) return;
  e.preventDefault();
  if (nav.dataset.nav === 'home') showHome();
  if (nav.dataset.nav === 'lab') showLab();
  if (nav.dataset.nav === 'setup') showSetup();
  if (nav.dataset.nav === 'rules') showRules();
});

// ---------------- 首頁 ----------------
function showHome() {
  render(`
    <section class="hero">
      <h1>關聯字</h1>
      <p>藏好你的秘密詞，用「相似度百分比」給提示，同時猜出對手的詞。<br/>改編自《魔鬼的計謀：死亡房間》的「隱藏字」遊戲。</p>
    </section>
    <section class="cards">
      <a class="card" href="#" data-nav="setup"><h2>開始對戰</h2><p>雙人同一台裝置輪流玩，或挑戰電腦。</p></a>
      <a class="card" href="#" data-nav="lab"><h2>相似度實驗室</h2><p>輸入任意詞，看看它們有多「關聯」。</p></a>
      <a class="card" href="#" data-nav="rules"><h2>遊戲規則</h2><p>計分方式與流程說明。</p></a>
    </section>
  `);
}

function showRules() {
  const c = DEFAULT_CONFIG;
  render(`
    <section class="panel rules">
      <h2>遊戲規則</h2>
      <ol>
        <li>每位玩家選一個信封，裡面有 5 個名詞。每回合從信封選 1 個當作<b>秘密詞</b>（不能重複使用）。</li>
        <li><b>出題</b>：一個一個輸入跟秘密詞有關的提示詞，系統會顯示它和秘密詞的<b>相似度百分比</b>。
          提示詞不能是秘密詞本身，也不能包含秘密詞。</li>
        <li>要等某個提示詞達到 <b>${c.threshold}%</b> 才停止出題，<b>沒有提示數上限</b>。想不到夠近的詞，可以「放棄出題」，但對手會直接得到 ${c.attackPoints[0]} 分（第 1 階段猜中的分數）。</li>
        <li><b>猜題</b>：對手分三個階段猜，每階段猜一次。第 1 階段只看得到前 1/3 的提示，第 2 階段看到前 2/3，第 3 階段看到全部。</li>
        <li>攻方在第 1／2／3 階段猜中，分別得 <b>${c.attackPoints.join('／')}</b> 分。</li>
        <li>攻方每猜錯一次，守方依序得 <b>${c.defensePoints.join('／')}</b> 分。</li>
        <li>共兩回合，<b>第 2 回合分數加倍</b>。總分高者獲勝。</li>
      </ol>
      <p class="muted">策略：提示太明顯，對手第 1 階段就猜中；太隱晦，相似度一直上不去，只好繼續給提示。</p>
      <p class="muted">相似度用騰訊 AI Lab 中文詞向量計算（約 25 萬個常用詞），在瀏覽器內執行，不需要網路 API 或金鑰。詞庫查不到的提示詞不能使用。</p>
      <button data-nav="home">回首頁</button>
    </section>
  `);
}

// ---------------- 相似度實驗室 ----------------
const labState = { target: '蘋果', words: '水果\n香蕉\n紅色\n手機\n牛頓\n天空' };

function showLab() {
  render(`
    <section class="panel">
      <h2>相似度實驗室</h2>
      <form id="lab-form" class="lab">
        <label>目標詞<input name="target" value="${esc(labState.target)}" autocomplete="off" required /></label>
        <label>比較的詞（一行一個，或用逗號、空白分隔）<textarea name="words" rows="6">${esc(labState.words)}</textarea></label>
        <button type="submit">計算相似度</button>
      </form>
      <div id="lab-result"></div>
      <button class="secondary" data-nav="home">回首頁</button>
    </section>
  `);
  onSubmit('#lab-form', async (fd) => {
    labState.target = fd.get('target').trim();
    labState.words = fd.get('words');
    const words = [...new Set(labState.words.split(/[\s,，、]+/).map((w) => w.trim()).filter(Boolean))];
    const out = $('#lab-result');
    out.innerHTML = '<p class="muted">計算中…</p>';
    const eng = await getEngine();
    const rows = [];
    for (const w of words) rows.push({ word: w, ...(await eng.compare(labState.target, w)) });
    rows.sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
    out.innerHTML = `<h3>與「${esc(labState.target)}」的相似度</h3>${hintList(rows, { numbered: false })}`;
  });
}

// ---------------- 對戰設定 ----------------
function showSetup() {
  render(`
    <section class="panel">
      <h2>開始對戰</h2>
      <form id="setup-form" class="setup">
        <fieldset>
          <legend>模式</legend>
          <label class="radio"><input type="radio" name="mode" value="pvc" checked /> 對戰電腦</label>
          <label class="radio"><input type="radio" name="mode" value="pvp" /> 雙人（同一台裝置輪流）</label>
        </fieldset>
        <label>玩家 1 名稱<input name="p1" value="玩家 1" maxlength="10" /></label>
        <label class="pvp-only">玩家 2 名稱<input name="p2" value="玩家 2" maxlength="10" /></label>
        <label class="pvc-only">電腦難度
          <select name="difficulty">
            ${Object.entries(DIFFICULTY).map(([k, v]) => `<option value="${k}" ${k === 'normal' ? 'selected' : ''}>${v.label}</option>`).join('')}
          </select>
        </label>
        <button type="submit">開始</button>
      </form>
      <button class="secondary" data-nav="home">回首頁</button>
    </section>
  `);
  const sync = () => {
    const pvp = $('input[name=mode]:checked').value === 'pvp';
    $$('.pvp-only').forEach((el) => (el.hidden = !pvp));
    $$('.pvc-only').forEach((el) => (el.hidden = pvp));
  };
  $$('input[name=mode]').forEach((el) => el.addEventListener('change', sync));
  sync();
  onSubmit('#setup-form', (fd) => {
    const mode = fd.get('mode');
    const names = [fd.get('p1').trim() || '玩家 1', mode === 'pvp' ? (fd.get('p2').trim() || '玩家 2') : '電腦'];
    startGame({ mode, names, difficulty: fd.get('difficulty') });
  });
}

// ---------------- 對戰流程 ----------------
let game = null; // { match, mode, difficulty, computer: Set<number>, gateKey }

function startGame({ mode, names, difficulty }) {
  game = {
    match: new Match(names),
    mode,
    difficulty,
    computer: new Set(mode === 'pvc' ? [1] : []),
    gateKey: null,
    busy: false,
  };
  step();
}

const isComputer = (p) => game.computer.has(p);
const playerName = (p) => esc(game.match.players[p].name);

function scoreboard() {
  const m = game.match;
  return `<div class="scoreboard">
    <span>第 ${m.round}／${m.totalRounds} 回合${m.multiplier > 1 ? `（分數 ×${m.multiplier}）` : ''}</span>
    ${m.players.map((p) => `<span class="score"><b>${esc(p.name)}</b> ${p.score} 分</span>`).join('')}
  </div>`;
}

/** 依照目前階段畫面（雙人模式在私密畫面前先顯示「交給下一位」）。 */
async function step() {
  const m = game.match;
  const ph = m.phase;

  if (ph.type === 'roundEnd') return showRoundEnd();
  if (ph.type === 'matchEnd') return showMatchEnd();

  if (isComputer(ph.player)) return computerTurn();

  const privateKey = ['secret', 'hint'].includes(ph.type) ? `def-${m.round}-${ph.player}`
    : ph.type === 'attack' ? `att-${m.round}-${ph.target}`
      : ph.type === 'envelope' ? `env-${ph.player}` : null;
  if (game.mode === 'pvp' && privateKey && game.gateKey !== privateKey) {
    render(`
      ${scoreboard()}
      <section class="panel gate">
        <h2>請把裝置交給 <span class="who">${playerName(ph.player)}</span></h2>
        <p class="muted">其他人請不要看畫面。</p>
        <button id="ready" autofocus>我是 ${playerName(ph.player)}，準備好了</button>
      </section>`);
    $('#ready').addEventListener('click', () => { game.gateKey = privateKey; step(); });
    return;
  }

  if (ph.type === 'envelope') return showEnvelope(ph.player);
  if (ph.type === 'secret') return showSecret(ph.player);
  if (ph.type === 'hint') return showHint(ph.player);
  if (ph.type === 'attack') return showAttack(ph.player);
}

function showEnvelope(p) {
  const taken = game.match.players.map((x) => x.envelope);
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>${playerName(p)}，請選一個信封</h2>
      <p class="muted">每個信封裡有 5 個名詞，兩回合的秘密詞都從裡面挑。</p>
      <div class="envelopes">
        ${ENVELOPES.map((e, i) => `<button class="envelope" data-i="${i}" ${taken.includes(i) ? 'disabled' : ''}>✉️<br/>${esc(e.name)}</button>`).join('')}
      </div>
    </section>`);
  $$('.envelope').forEach((b) => b.addEventListener('click', () => {
    game.match.chooseEnvelope(p, Number(b.dataset.i));
    step();
  }));
}

function showSecret(p) {
  const pl = game.match.players[p];
  const words = ENVELOPES[pl.envelope].words;
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>${playerName(p)}，選這回合的秘密詞</h2>
      <p class="muted">${esc(ENVELOPES[pl.envelope].name)}</p>
      <div class="choices">
        ${words.map((w) => `<button class="choice" data-w="${esc(w)}" ${pl.usedWords.includes(w) ? 'disabled' : ''}>${esc(w)}</button>`).join('')}
      </div>
    </section>`);
  $$('.choice').forEach((b) => b.addEventListener('click', () => {
    game.match.chooseSecret(p, b.dataset.w);
    step();
  }));
}

function showHint(p, error = '') {
  const m = game.match;
  const d = m.defenses[p];
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>${playerName(p)} 出題</h2>
      <p>秘密詞：<span class="secret">${esc(d.secret)}</span></p>
      <p class="muted">輸入提示詞，某個提示達到 ${m.config.threshold}% 才結束出題（目前 ${d.hints.length} 個提示）。提示越多，對手越好猜；想衝到 ${m.config.threshold}% 通常要用近義詞。</p>
      ${hintList(d.hints)}
      <form id="hint-form" class="inline">
        <input name="hint" placeholder="提示詞" autocomplete="off" autofocus required />
        <button type="submit">送出提示</button>
      </form>
      <p class="error">${esc(error)}</p>
      <button id="give-up" class="secondary">放棄出題</button>
    </section>`);
  const giveUpBtn = $('#give-up');
  giveUpBtn.addEventListener('click', () => {
    if (!giveUpBtn.dataset.armed) {
      giveUpBtn.dataset.armed = '1';
      giveUpBtn.textContent = `確定放棄？對手直接得 ${m.config.attackPoints[0] * m.multiplier} 分`;
      return;
    }
    const r = m.giveUp(p);
    showGaveUp(p, r);
  });
  onSubmit('#hint-form', async (fd) => {
    if (game.busy) return;
    const hint = fd.get('hint').trim();
    const err = m.checkHint(p, hint);
    if (err) return showHint(p, err);
    game.busy = true;
    $('#hint-form button').disabled = true;
    $('#hint-form button').textContent = '計算中…';
    try {
      const eng = await getEngine();
      const { percent } = await eng.compare(d.secret, hint);
      if (percent == null) return showHint(p, `詞庫裡查不到「${hint}」，請換個說法`);
      const { finished } = m.addHint(p, hint, percent);
      if (finished) return showDefenseDone(p, percent >= m.config.threshold);
      showHint(p);
    } finally {
      game.busy = false;
    }
  });
}

function showGaveUp(p, { attacker, attackerGain }) {
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>${playerName(p)} 放棄出題</h2>
      <p>${playerName(attacker)} 直接得 ${attackerGain} 分。</p>
      <button id="next" autofocus>繼續</button>
    </section>`);
  $('#next').addEventListener('click', step);
}

function showDefenseDone(p, reachedThreshold) {
  const d = game.match.defenses[p];
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>出題結束</h2>
      <p>${reachedThreshold ? `最後一個提示達到 ${game.match.config.threshold}%。` : ''}共 ${d.hints.length} 個提示。</p>
      ${hintList(d.hints)}
      <button id="next" autofocus>繼續</button>
    </section>`);
  $('#next').addEventListener('click', step);
}

function stageInfo(stage) {
  const c = game.match.config;
  const m = game.match.multiplier;
  return `第 ${stage} 階段：猜中得 ${c.attackPoints[stage - 1] * m} 分，猜錯對手得 ${c.defensePoints[stage - 1] * m} 分`;
}

function showAttack(p, feedback = '') {
  const m = game.match;
  const { target, stage } = m.phase;
  const d = m.defenses[target];
  const visible = m.visibleHints(target, stage);
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>${playerName(p)} 猜 ${playerName(target)} 的秘密詞</h2>
      <div class="stages">${[1, 2, 3].map((s) => `<span class="${s === stage ? 'now' : s < stage ? 'past' : ''}">階段 ${s}</span>`).join('')}</div>
      <p class="muted">${stageInfo(stage)}　（顯示 ${visible.length}／${d.hints.length} 個提示）</p>
      ${hintList(visible)}
      ${d.guesses.length ? `<p class="muted">已猜過：${d.guesses.map((g) => `<s>${esc(g.word)}</s>`).join('、')}</p>` : ''}
      <form id="guess-form" class="inline">
        <input name="guess" placeholder="你的答案" autocomplete="off" autofocus required />
        <button type="submit">猜！</button>
      </form>
      <p class="feedback">${feedback}</p>
    </section>`);
  onSubmit('#guess-form', (fd) => {
    const r = m.guess(p, fd.get('guess'));
    if (r.done) return showAttackResult(p, target, r);
    showAttack(p, `❌ 不對！${playerName(target)} 得 ${r.defenderGain} 分。`);
  });
}

function showAttackResult(attacker, target, r) {
  const d = game.match.defenses[target];
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>${r.correct ? `⭕ ${playerName(attacker)} 猜中了！（+${r.attackerGain} 分）` : `❌ 三次都沒猜中，${playerName(target)} 守住了！`}</h2>
      <p>答案是 <span class="secret">${esc(d.secret)}</span></p>
      ${hintList(d.hints)}
      <p class="muted">猜測紀錄：${d.guesses.map((g) => `${g.correct ? '⭕' : '❌'} ${esc(g.word)}`).join('、')}</p>
      <button id="next" autofocus>繼續</button>
    </section>`);
  $('#next').addEventListener('click', step);
}

// ---------------- 電腦玩家 ----------------
async function computerTurn() {
  const m = game.match;
  const ph = m.phase;
  const p = ph.player;
  if (ph.type === 'envelope') {
    const free = ENVELOPES.map((_, i) => i).filter((i) => !m.players.some((x) => x.envelope === i));
    m.chooseEnvelope(p, free[Math.floor(Math.random() * free.length)]);
    return step();
  }
  if (ph.type === 'secret') {
    render(`${scoreboard()}<section class="panel"><h2>電腦正在出題…</h2><p class="muted">（第一次可能要等模型下載完成）</p></section>`);
    const eng = await getEngine();
    const pl = m.players[p];
    const options = ENVELOPES[pl.envelope].words.filter((w) => !pl.usedWords.includes(w));
    const secret = options[Math.floor(Math.random() * options.length)];
    m.chooseSecret(p, secret);
    const { hints, reached } = await makeDefense(eng, secret, VOCABULARY, CLOSERS[secret], { threshold: m.config.threshold });
    for (const h of hints) {
      if (m.phase.type !== 'hint') break;
      m.addHint(p, h.word, h.percent);
    }
    if (!reached && m.phase.type === 'hint' && m.phase.player === p) {
      const r = m.giveUp(p);
      return showGaveUp(p, r);
    }
    await sleep(400);
    return step();
  }
  if (ph.type === 'attack') {
    const target = ph.target;
    const d = m.defenses[target];
    render(`${scoreboard()}<section class="panel"><h2>電腦正在猜你的秘密詞…</h2>${hintList(d.hints)}</section>`);
    const eng = await getEngine();
    const candidates = [...new Set([...VOCABULARY, ...ENVELOPES.flatMap((e) => e.words)])];
    let r;
    const lines = [];
    do {
      const stage = m.phase.stage;
      const visible = m.visibleHints(target, stage);
      const g = await guessSecret(eng, visible, candidates, d.guesses.map((x) => x.word), { difficulty: game.difficulty });
      r = m.guess(p, g);
      lines.push(`<li>階段 ${stage}（看到 ${visible.length} 個提示）：猜「${esc(g)}」${r.correct ? `⭕ 電腦 +${r.attackerGain}` : `❌ 你 +${r.defenderGain}`}</li>`);
    } while (!r.done);
    await sleep(600);
    render(`
      ${scoreboard()}
      <section class="panel">
        <h2>${r.correct ? '電腦猜中了你的秘密詞！' : '你守住了！電腦沒猜中。'}</h2>
        <p>你的秘密詞：<span class="secret">${esc(d.secret)}</span></p>
        <ul class="log">${lines.join('')}</ul>
        <button id="next" autofocus>繼續</button>
      </section>`);
    $('#next').addEventListener('click', step);
  }
}

// ---------------- 回合／比賽結束 ----------------
function defenseSummary(target) {
  const m = game.match;
  const d = m.defenses[target];
  return `<div class="summary">
    <h3>${playerName(target)} 的秘密詞：<span class="secret">${esc(d.secret)}</span></h3>
    ${hintList(d.hints)}
    <p class="muted">${d.gaveUp ? '守方放棄出題，對手直接得分。' : `對手猜測：${d.guesses.map((g) => `${g.correct ? '⭕' : '❌'} ${esc(g.word)}（階段 ${g.stage}）`).join('、')}`}</p>
  </div>`;
}

function showRoundEnd() {
  const m = game.match;
  render(`
    ${scoreboard()}
    <section class="panel">
      <h2>第 ${m.round} 回合結束</h2>
      ${m.players.map((_, i) => defenseSummary(i)).join('')}
      <button id="next" autofocus>${m.round < m.totalRounds ? `進入第 ${m.round + 1} 回合（分數加倍）` : '看最終結果'}</button>
    </section>`);
  $('#next').addEventListener('click', () => { m.nextRound(); game.gateKey = null; step(); });
}

function showMatchEnd() {
  const m = game.match;
  const w = m.winner();
  render(`
    ${scoreboard()}
    <section class="panel center">
      <h2>${w ? `🏆 ${esc(w.name)} 獲勝！` : '平手！'}</h2>
      <p>${m.players.map((p) => `${esc(p.name)}：${p.score} 分`).join('　')}</p>
      <button data-nav="setup" autofocus>再玩一場</button>
      <button class="secondary" data-nav="home">回首頁</button>
    </section>`);
}

showHome();
