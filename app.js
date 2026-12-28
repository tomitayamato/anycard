'use strict';
const VERSION = '3.26.1';
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));

/* ================= 定数 ================= */
const SUITS = {
  S: { name: 'スペード', sym: '♠', red: false },
  H: { name: 'ハート', sym: '♥', red: true },
  C: { name: 'クローバー', sym: '♣', red: false },
  D: { name: 'ダイヤ', sym: '♦', red: true },
};
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const ALL_CARDS = [];
for (const s of 'SHCD') for (const r of RANKS) ALL_CARDS.push(r + s);
ALL_CARDS.push('JOKER'); // 53枚

/* ================= 設定の保存 ================= */
const CFG_KEY = 'dokodemo-trump.cfg', TARGET_KEY = 'dokodemo-trump.target';
/* 神経衰弱の16か所（左上から横に数える）に割り当てるマークと数字の初期値 */
const defMemSuit = () => 'DDDDCCCCHHHHSSSS'.split('');
const defMemRank = () => [...RANKS, 'JOKER', 'JOKER', 'JOKER'];
const cfg = { sec: 5, suit2: 'S', rank2: 'A', luckySuit: 'H', luckyRank: '7', revealSec: 0.28, rotateDir: 'ccw', memSuit: defMemSuit(), memRank: defMemRank() };
try {
  const saved = JSON.parse(localStorage.getItem(CFG_KEY)) || {};
  for (const k in cfg) if (saved[k] != null) cfg[k] = saved[k];   // 昔の版の項目（偽ホームなど）は引きつがない
} catch (e) {}
if (!Array.isArray(cfg.memSuit) || cfg.memSuit.length !== 16 || cfg.memSuit.some(v => !SUITS[v])) cfg.memSuit = defMemSuit();
if (!Array.isArray(cfg.memRank) || cfg.memRank.length !== 16 || cfg.memRank.some(v => v !== 'JOKER' && !RANKS.includes(v))) cfg.memRank = defMemRank();
cfg.revealSec = 0.28;   // 「連打が止まった」と判定する間隔は固定（設定からは外した）
function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {} }

/* ================= 画面レイアウト =================
   stageL：横長の画面（トップ・神経衰弱・トランプめくり）。縦持ちのときは90度回して出す。
   stageP：縦長の画面（設定）。 */
const app = $('#app');
const stage = { P: { el: $('#stageP'), w: 0, h: 0, rot: 0 }, L: { el: $('#stageL'), w: 0, h: 0, rot: 0 } };
let VW = 0, VH = 0;

function deviceAngle() {
  if (typeof window.orientation === 'number') return window.orientation;
  const a = screen.orientation ? screen.orientation.angle : 0;
  return a === 270 ? -90 : a;
}
function isStandalone() {
  return navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
}
function layout() {
  let vw = window.innerWidth, vh = window.innerHeight;
  const sw = Math.min(screen.width, screen.height), sh = Math.max(screen.width, screen.height);
  const land = vw > vh;
  // ホーム画面から開いたとき、高さがステータスバーのぶん短く報告されて下に黒い帯が出る（iOSのくせ）。
  // 本体の画面の高さ・100vh・innerHeight のうち、いちばん大きいものを使う（モフリアと同じ対策。style.css も参照）
  // この対策はiPhone・iPadだけ。Androidでは本体の画面の高さに上下のバー（時計・ナビゲーション）が含まれていて、
  // それを使うと画面より大きくなり下が見切れる。Androidは innerHeight が正しいのでそのまま使う。
  if (navigator.standalone === true) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:100vh;visibility:hidden;pointer-events:none';
    document.body.appendChild(probe); const h100 = probe.offsetHeight; probe.remove();
    vh = Math.max(vh, h100, sw ? (land ? sw : sh) : 0);
  }
  VW = vw; VH = vh;
  app.style.width = vw + 'px'; app.style.height = vh + 'px';
  const ang = land ? deviceAngle() : 0;
  if (!land) { setStage(stage.P, vw, vh, 0); setStage(stage.L, vh, vw, cfg.rotateDir === 'cw' ? -90 : 90); }
  else if (ang) { setStage(stage.P, vh, vw, -ang); setStage(stage.L, vw, vh, 0); }
  else { setStage(stage.P, vw, vh, 0); setStage(stage.L, vw, vh, 0); } // PCのブラウザなど
  const LW = stage.L.w, LH = stage.L.h;
  // トランプめくりのカードの大きさ：左右に並べても重ならない幅に収める
  const ch = Math.min(LH * 0.62, LW * 0.285 / (480 / 748));
  $('#table').style.setProperty('--ch', ch + 'px');
  maxT = ch * 0.11;
  // トップ・神経衰弱の部品の大きさの基準（横幅がせまい画面でもはみ出さないように）
  stage.L.el.style.setProperty('--u', Math.min(LH, LW / 1.8) + 'px');
  drawBg();
  if (order.length + drawn) drawDeck();
  if (screenNow === 'baba') babaLayout();
}
function setStage(s, w, h, rot) {
  s.w = w; s.h = h; s.rot = rot; s.cx = VW / 2; s.cy = VH / 2;
  Object.assign(s.el.style, { width: w + 'px', height: h + 'px', left: (s.cx - w / 2) + 'px', top: (s.cy - h / 2) + 'px', transform: rot ? `rotate(${rot}deg)` : 'none' });
}
/* 画面上の座標 → ステージ内の座標 */
function toLocal(s, e) {
  const dx = e.clientX - s.cx, dy = e.clientY - s.cy, a = -s.rot * Math.PI / 180;
  return { x: dx * Math.cos(a) - dy * Math.sin(a) + s.w / 2, y: dx * Math.sin(a) + dy * Math.cos(a) + s.h / 2 };
}

/* ================= 画面の切りかえ ================= */
let screenNow = 'top', tableShownAt = 0;
const PAGES = ['menu', 'help', 'settings'];   // 縦長で見せるページ
function show(name) {
  screenNow = name;
  stage.L.el.hidden = PAGES.includes(name);
  PAGES.forEach(p => { $('#' + p).hidden = name !== p; });
  if (name !== 'help') $('#howto').pause();   // 使い方を閉じたら動画は止める
  $('#top').hidden = name !== 'top';
  $('#memory').hidden = name !== 'memory';
  $('#baba').hidden = name !== 'baba';
  $('#table').hidden = name !== 'table';
  $$('.hot2').forEach(el => { el.hidden = name !== 'top'; });   // 四隅どこでも長押しできるのはトップ画面だけ
  if (!PAGES.includes(name)) drawBg();
}
function showTop() { memStop(); babaStop(); show('top'); }
function showTable() { show('table'); tableShownAt = performance.now(); }

/* 背景（フェルトと金の枠）は3つの画面で共通。
   四隅の飾りを歪ませないよう、左右の端はそのまま・中央だけ横に伸ばして描く */
const bundledBg = 'assets/table-bg.webp';
const bundledBgTop = 'assets/table-bg-top.jpg?v=2';   // トップ画面用：右下にもクラブの飾りがある絵
let bgImg = null, bgMain = null, bgTop = null;
/* 巻き戻しボタンと「戻」ボタンを、背景右下の飾りの内側（空きスペース）に合わせる */
function placeRedeal() {
  const W = stage.L.w, H = stage.L.h, iw = bgImg ? bgImg.naturalWidth : 1672, ih = bgImg ? bgImg.naturalHeight : 941;
  const sv = H / ih, stretched = W > iw * sv * 1.02;
  const sx = stretched ? sv : W / iw;          // 端は等倍、狭い画面では全体を横に縮める
  const d = 76 / 941 * H, b = $('#redeal');
  const pos = { width: d + 'px', height: d + 'px', right: (72 / 1672 * iw * sx - d / 2) + 'px', bottom: (75 / 941 * H - d / 2) + 'px' };
  Object.assign(b.style, pos);
  // 設定を開く長押しの場所：左上のスペードの飾り（右下とちょうど対称の位置）
  const hd = d * 1.9;
  const hx = (72 / 1672 * iw * sx - hd / 2) + 'px', hy = (75 / 941 * H - hd / 2) + 'px', hs = { width: hd + 'px', height: hd + 'px' };
  Object.assign($('#setHot').style, hs, { left: hx, top: hy });
  $$('.hot2').forEach(el => Object.assign(el.style, hs, el.dataset.c[1] === 'l' ? { left: hx } : { right: hx }, el.dataset.c[0] === 't' ? { top: hy } : { bottom: hy }));   // トップ画面の残り3つの角
  $$('.backBtn').forEach(el => Object.assign(el.style, pos, { fontSize: d * 0.62 + 'px' }));   // 神経衰弱・ババ抜きの「戻」も同じ場所
}
function drawBg() {
  const cv = $('#bgCanvas');
  bgImg = (screenNow === 'top' && bgTop) || bgMain || bgTop;   // トップ画面だけ別の絵
  if (stage.L.w) placeRedeal();
  if (!bgImg || !stage.L.w) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const W = Math.round(stage.L.w * dpr), H = Math.round(stage.L.h * dpr);
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), iw = bgImg.naturalWidth, ih = bgImg.naturalHeight;
  const sc = Math.round(ih * 0.24), dc = Math.round(sc * H / ih);
  if (W <= iw * H / ih * 1.02 || dc * 2 >= W) { g.drawImage(bgImg, 0, 0, W, H); return; }
  g.drawImage(bgImg, sc, 0, iw - 2 * sc, ih, dc, 0, W - 2 * dc, H);
  g.drawImage(bgImg, 0, 0, sc, ih, 0, 0, dc, H);
  g.drawImage(bgImg, iw - sc, 0, sc, ih, W - dc, 0, dc, H);
}

/* ================= カードの絵 ================= */
const SUIT_PATH = {
  H: '<path d="M0,-22 C-10,-48 -50,-46 -50,-12 C-50,16 -20,34 0,50 C20,34 50,16 50,-12 C50,-46 10,-48 0,-22 Z"/>',
  D: '<path d="M0,-54 Q17,-24 40,0 Q17,24 0,54 Q-17,24 -40,0 Q-17,-24 0,-54 Z"/>',
  S: '<path d="M0,-52 C12,-30 48,-8 48,16 C48,36 30,44 16,38 C10,36 6,32 4,28 C6,40 12,48 20,52 L-20,52 C-12,48 -6,40 -4,28 C-6,32 -10,36 -16,38 C-30,44 -48,36 -48,16 C-48,-8 -12,-30 0,-52 Z"/>',
  C: '<circle cx="0" cy="-27" r="22"/><circle cx="-25" cy="9" r="22"/><circle cx="25" cy="9" r="22"/><circle cx="0" cy="0" r="13"/><path d="M-4,8 C-5,30 -12,46 -20,52 L20,52 C12,46 5,30 4,8 Z"/>',
};
const PIPS = (() => {
  const L = 150, C = 240, R = 330, T = 150, B = 598, M = 374;
  const q1 = T + (B - T) / 3, q2 = T + 2 * (B - T) / 3;
  return {
    A: [[C, M]],
    2: [[C, T], [C, B]],
    3: [[C, T], [C, M], [C, B]],
    4: [[L, T], [R, T], [L, B], [R, B]],
    5: [[L, T], [R, T], [C, M], [L, B], [R, B]],
    6: [[L, T], [R, T], [L, M], [R, M], [L, B], [R, B]],
    7: [[L, T], [R, T], [L, M], [R, M], [L, B], [R, B], [C, (T + M) / 2]],
    8: [[L, T], [R, T], [L, M], [R, M], [L, B], [R, B], [C, (T + M) / 2], [C, (M + B) / 2]],
    9: [[L, T], [R, T], [L, q1], [R, q1], [L, q2], [R, q2], [L, B], [R, B], [C, M]],
    10: [[L, T], [R, T], [L, q1], [R, q1], [L, q2], [R, q2], [L, B], [R, B], [C, T + (B - T) / 6], [C, B - (B - T) / 6]],
  };
})();
/* 絵札とJOKERは画像。めくった瞬間に画像の展開を待つと一瞬白く見えるので、
   起動時に読みこんで展開しておき、めくるときは展開済みの絵をキャンバスにその場で描く。 */
const COURTS = ['JOKER', ...'SHCD'.split('').flatMap(s => ['J' + s, 'Q' + s, 'K' + s])];
const courtImg = {};
function preloadCourts() {
  COURTS.forEach(n => {
    const im = new Image();
    im.src = `assets/cards/${n}.webp?v=2`;
    if (im.decode) im.decode().catch(() => {});
    courtImg[n] = im;
  });
  new Image().src = 'assets/cards/back.webp?v=2';
}
function fillFace(front, card) {
  front.textContent = '';
  if (!card) return;
  const im = courtImg[card];
  if (!im) { front.innerHTML = faceHTML(card); return; }
  const cv = document.createElement('canvas');
  cv.width = 480; cv.height = 748;
  const draw = () => { try { cv.getContext('2d').drawImage(im, 0, 0, 480, 748); } catch (e) {} };
  if (im.complete && im.naturalWidth) draw(); else im.addEventListener('load', draw, { once: true });
  front.appendChild(cv);
}
function faceHTML(card) {
  if (card === 'JOKER' || /^[JQK]/.test(card)) return `<img src="assets/cards/${card}.webp?v=2" alt="" draggable="false">`;
  const s = card.slice(-1), r = card.slice(0, -1);
  const col = SUITS[s].red ? '#e0161c' : '#141414';
  const sx = r === '10' ? 0.62 : 0.8;
  const idx = `<g><text x="0" y="0" transform="translate(56,104) scale(${sx},1)" text-anchor="middle" font-family="Georgia,'Times New Roman',serif" font-size="92" font-weight="700">${r}</text><g transform="translate(56,150) scale(.4)">${SUIT_PATH[s]}</g></g>`;
  const big = r === 'A' ? 1.9 : 0.8;
  const pips = PIPS[r].map(([x, y]) => `<g transform="translate(${x},${y})${y > 374 ? ' rotate(180)' : ''} scale(${big})">${SUIT_PATH[s]}</g>`).join('');
  return `<svg viewBox="0 0 480 748" preserveAspectRatio="none" fill="${col}"><rect width="480" height="748" fill="#fff"/>${idx}<g transform="rotate(180 240 374)">${idx}</g>${pips}</svg>`;
}
/* ================= トランプ ================= */
const table = $('#table'), deckEl = $('#deck'), cardsEl = $('#cards');
const DECK_X = 0.67, PILE_X = 0.33;   // 左の空きと右の空きが同じになる位置（足して1）
let order = [], forced = 'AH', forcedDone = false, drawn = 0, lastFlip = 0, zTop = 1, maxT = 0;

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function newDeck(target) {
  forced = target;
  order = shuffle(ALL_CARDS.filter(c => c !== forced)); // 指定カード以外の52枚
  forcedDone = false; drawn = 0; lastFlip = 0; zTop = 1; drags.clear();
  dealId++; pending = 0; tapSeq = 0; streak = 0; lastTap = 0;
  cardsEl.innerHTML = '';
  drawDeck();
}
function remaining() { return order.length + (forcedDone ? 0 : 1) - pending; }
function thick(n) { return maxT * Math.max(0, n - 1) / 52; }
function stackShadow(t) {
  const sh = [], L = Math.ceil(t);
  for (let i = 1; i <= L; i++) { const d = Math.min(i, t); sh.push(`${(d * .3).toFixed(1)}px ${d.toFixed(1)}px 0 ${i % 2 ? '#b9b9b9' : '#f6f6f6'}`); }
  sh.push(`${(t * .3 + 3).toFixed(1)}px ${(t + 5).toFixed(1)}px 10px rgba(0,0,0,.5)`);
  return sh.join(',');
}
function stackAt(el, t) {
  el.style.transform = `translate(-50%,-50%) translate(${(-t * .3).toFixed(1)}px,${(-t).toFixed(1)}px)`;
  el.style.boxShadow = stackShadow(t);
}
/* 束は1枚めくるごとに薄くなる */
function drawDeck() {
  const n = remaining();
  deckEl.classList.toggle('empty', n === 0);
  if (n) stackAt(deckEl, thick(n)); else { deckEl.style.boxShadow = ''; deckEl.style.transform = ''; }
}
function placeCard(el) {
  const p = el._p;
  el.style.transform = `translate(-50%,-50%) translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${p.r.toFixed(2)}deg)`;
}
/* モード1：間隔が空いたら次に指定カード／モード2：連打が止まったときに指定カード */
let mode = 1, streak = 0, lastTap = 0, tapSeq = 0, pending = 0, dealId = 0;
function card2() { return cfg.rank2 === 'JOKER' ? 'JOKER' : cfg.rank2 + cfg.suit2; }
// 1段目で出すカード：神経衰弱でセット済みならそのカード、まだなら「ラッキーパターンのカード」
function card1() { return memSetDone ? target1 : (cfg.luckyRank === 'JOKER' ? 'JOKER' : cfg.luckyRank + cfg.luckySuit); }
function deal(m) { mode = m; $('#redeal').classList.toggle('force', m === 2); newDeck(m === 2 ? card2() : card1()); }
function flip() {
  if (mode === 2) return flip2();
  const now = performance.now();
  let card;
  if (!forcedDone && drawn >= 1 && now - lastFlip >= cfg.sec * 1000) { card = forced; forcedDone = true; }
  else if (order.length) card = order.pop();
  else if (!forcedDone) { card = forced; forcedDone = true; }   // 最後の1枚
  else return;                                                  // 53枚出し切り
  dealCard(card, cfg.revealSec * 1000 / 0.62, true);   // 連打モードと同じめくれ方にそろえる
}
/* 連打モード：どのタップでもカードはすぐ束から飛び出す（裏のまま）。
   表が見える直前に絵柄を決める。速い連打の最中で、その後に次のタップが来ていなければ
   ＝それが最後の1枚なので、指定カードにする。追加の1枚は出ない。 */
function flip2() {
  if (remaining() <= 0) return;
  const now = performance.now(), T = cfg.revealSec * 1000;
  streak = now - lastTap < T ? streak + 1 : 0;
  lastTap = now;
  const seq = ++tapSeq, rapid = streak >= 3, id = dealId;
  pending++;
  const setFace = dealCard(null, T / 0.62, true);
  setTimeout(() => {
    if (id !== dealId) return;
    pending--;
    let card;
    if (!forcedDone && ((rapid && seq === tapSeq && drawn >= 4) || !order.length)) { card = forced; forcedDone = true; }
    else card = order.pop();
    setFace(card);
  }, T);
}
function dealCard(card, dur, late) {
  const now = performance.now();
  const t0 = thick(remaining() + 1);
  drawn++; lastFlip = now;
  drawDeck();
  const t1 = thick(drawn);

  const el = document.createElement('div');
  el.className = 'fly'; el.style.zIndex = ++zTop;
  el.innerHTML = '<div class="inner"><div class="f back"></div><div class="f front"></div></div>';
  fillFace(el.querySelector('.f.front'), card);
  cardsEl.appendChild(el);
  const W = stage.L.w, H = stage.L.h;
  const sx = -t0 * .3, sy = -t0;
  const dx = -(DECK_X - PILE_X) * W - t1 * .3 + (Math.random() * 4 - 2), dy = -t1 + (Math.random() * 4 - 2), rot = Math.random() * 4 - 2;
  const base = 'translate(-50%,-50%) ';
  const opt = { duration: dur, easing: 'cubic-bezier(.3,.6,.25,1)', fill: 'forwards' };
  el.animate([
    { transform: base + `translate3d(${sx}px,${sy}px,0) rotate(0deg)` },
    { transform: base + `translate3d(${(dx + sx) / 2}px,${(dy + sy) / 2 - H * .03}px,${H * .25}px) rotate(${rot / 2}deg)`, offset: .5 },
    { transform: base + `translate3d(${dx}px,${dy}px,0) rotate(${rot}deg)` },
  ], opt);
  // late：表が見えるのを全体の7割の時点まで遅らせる（それまでに絵柄を決める）
  const turn = late
    ? el.firstChild.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-90deg)', offset: .7 }, { transform: 'rotateY(-180deg)' }], { duration: dur, easing: 'linear', fill: 'forwards' })
    : el.firstChild.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }], opt);
  const setFace = c => { card = c; const f = el.querySelector('.f.front'); if (f) fillFace(f, c); };
  turn.onfinish = () => {
    if (!el.isConnected) return;
    // 着地したら平らな1枚にして、指で動かせるようにする（表のカードは全部残す）
    el._p = { x: dx, y: dy, r: rot };
    const front = el.querySelector('.f.front');   // 描き終えた表の面をそのまま使い回す（作り直すと一瞬白くなる）
    el.textContent = ''; el.appendChild(front);
    el.classList.add('landed');
    placeCard(el);
    el.getAnimations().forEach(a => a.cancel());
  };
  return setFace;
}

const redealBtn = $('#redeal');
['pointerdown', 'pointerup', 'pointermove'].forEach(ev => redealBtn.addEventListener(ev, e => e.stopPropagation()));
let lastRedeal = 0;
/* 巻き戻しを長押し（1秒）＝トップ画面に戻る */
const HOME_HOLD_MS = 1000;
let homeTimer = 0, homeFired = false;
function homeCancel() { clearTimeout(homeTimer); homeTimer = 0; }
redealBtn.addEventListener('pointerdown', () => {
  homeFired = false; homeCancel();
  homeTimer = setTimeout(() => { homeTimer = 0; homeFired = true; lastRedeal = 0; showTop(); }, HOME_HOLD_MS);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => redealBtn.addEventListener(ev, homeCancel));
redealBtn.addEventListener('click', () => {
  if (homeFired) { homeFired = false; return; }   // 長押しで戻ったあとの指はなしでは配り直さない
  // 1回タップ＝通常モードで配り直し／素早く2回タップ＝連打モードで配り直し
  const now = performance.now(), dbl = now - lastRedeal < 450;
  lastRedeal = dbl ? 0 : now;
  deal(dbl ? 2 : 1);
  cardsEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
});
/* 摩擦：動かしたカードに重なっている下のカードは少しつられて動き、上に乗っているカードはほぼ一緒に運ばれる。
   つられた分は、さらにその下・上へと弱まりながら伝わる。重なりが小さいほど伝わり方も小さい。 */
const FRICTION_BELOW = 0.22, FRICTION_ABOVE = 0.85;
function moveWithFriction(src, mx, my, dr, glide) {
  const cards = Array.from(cardsEl.querySelectorAll('.fly.landed'));   // 並び順＝重なり順（後ろほど上）
  const i = cards.indexOf(src), cw = src.offsetWidth || 1, ch = src.offsetHeight || 1;
  const W = stage.L.w, H = stage.L.h, bx = DECK_X * W, by = H / 2;
  const held = new Set(); drags.forEach(d => held.add(d.el));
  const apply = (el, x, y, r) => {
    const q = el._p;
    q.x = Math.min(W - bx - 20, Math.max(20 - bx, q.x + x));
    q.y = Math.min(H - by - 20, Math.max(20 - by, q.y + y));
    q.r += r;
    el.style.transition = glide ? 'transform .35s cubic-bezier(.15,.7,.25,1)' : 'none';
    placeCard(el);
  };
  const overlap = (a, b) => Math.max(0, 1 - Math.abs(a._p.x - b._p.x) / cw) * Math.max(0, 1 - Math.abs(a._p.y - b._p.y) / ch);
  // 各カードは「すぐ隣で触れているカード」からだけ力を受ける。
  // 近い順に見ていき、間に別のカードが挟まっている部分（すでに覆われた部分）には力が届かない。
  const moved = new Map([[i, { x: mx, y: my, r: dr }]]);
  const pass = (k, step, f) => {
    if (moved.has(k) || held.has(cards[k])) return;
    let e = 1, x = 0, y = 0, r = 0;
    for (let u = k + step; u >= 0 && u < cards.length && e > 0.05; u += step) {
      const ov = overlap(cards[u], cards[k]);
      if (ov <= 0) continue;
      const m = moved.get(u);
      if (m) { const w = ov * e * f; x += m.x * w; y += m.y * w; r += m.r * w; }
      e *= 1 - ov;
    }
    if (Math.abs(x) + Math.abs(y) > 0.05) moved.set(k, { x, y, r });
  };
  for (let k = i + 1; k < cards.length; k++) pass(k, -1, FRICTION_ABOVE);   // 上に乗っているカード
  for (let k = cards.length - 1; k >= 0; k--) pass(k, 1, FRICTION_BELOW);   // 下敷きのカード
  moved.forEach((m, k) => apply(cards[k], m.x, m.y, m.r));
}
/* 表向きのカードは指で動かせる。動かさずに離せばタップ扱い（＝めくる） */
const drags = new Map();
/* めくれるのは、裏向きの束（と、そのまわり少し）をタップしたときだけ */
function onDeck(p) {
  const W = stage.L.w, H = stage.L.h, w = deckEl.offsetWidth, h = deckEl.offsetHeight, m = w * 0.14;
  return Math.abs(p.x - DECK_X * W) <= w / 2 + m && Math.abs(p.y - H / 2) <= h / 2 + m;
}
table.addEventListener('pointerdown', e => {
  if (performance.now() - tableShownAt < 250) return;
  const p = toLocal(stage.L, e);
  const cardEl = e.target.closest ? e.target.closest('.fly.landed') : null;
  if (cardEl) {
    cardEl.style.transition = 'none';
    const r = cardEl.getBoundingClientRect();
    const c = toLocal(stage.L, { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    drags.set(e.pointerId, { el: cardEl, x: p.x, y: p.y, lx: p.x, ly: p.y, ox: p.x - c.x, oy: p.y - c.y, moved: false, vx: 0, vy: 0, t: performance.now() });
    try { table.setPointerCapture(e.pointerId); } catch (_) {}
    return;
  }
  if (onDeck(p)) flip();
});
table.addEventListener('pointermove', e => {
  const d = drags.get(e.pointerId);
  if (d) {
    const p = toLocal(stage.L, e);
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < 8) return;
    const now = performance.now(), dt = Math.max(now - d.t, 1);
    const mx = p.x - d.lx, my = p.y - d.ly, ch = d.el.offsetHeight || 1;
    d.moved = true;
    d.vx = d.vx * .5 + mx / dt * .5; d.vy = d.vy * .5 + my / dt * .5;
    d.lx = p.x; d.ly = p.y; d.t = now;
    moveWithFriction(d.el, mx, my, (d.ox * my - d.oy * mx) / (ch * ch) * 40, false);   // つまんだ位置に応じて少し回る
    return;
  }
});
function endPress(e, cancelled) {
  const d = drags.get(e.pointerId);
  if (d) {
    drags.delete(e.pointerId);
    if (!d.moved) { if (!cancelled && onDeck({ x: d.x, y: d.y })) flip(); return; }
    if (!d.el.isConnected) return;
    // すっと弾いたぶんだけ滑って止まる
    const idle = performance.now() - d.t > 80, k = idle ? 0 : 140;
    if (k) moveWithFriction(d.el, d.vx * k, d.vy * k, 0, true);
  }
}
table.addEventListener('pointerup', e => endPress(e, false));
table.addEventListener('pointercancel', e => endPress(e, true));

/* ================= トップ画面 =================
   「ババ抜き」は普通に遊べるだけ（しかけなし）。
   「神経衰弱」で出すカードをこっそり決め、「トランプめくり」で演じる。 */
let target1 = (() => { try { const t = localStorage.getItem(TARGET_KEY); return ALL_CARDS.includes(t) ? t : 'AH'; } catch (e) { return 'AH'; } })();
function setTarget(card) {
  target1 = card;
  try { localStorage.setItem(TARGET_KEY, card); } catch (e) {}
}
$('#btnBaba').addEventListener('click', () => { show('baba'); newBaba(); });
$('#btnMemory').addEventListener('click', () => { mem.players = 1; newMemory(); show('memory'); });   // 開いたときはいつも「1人であそぶ」
$('#btnFlip').addEventListener('click', () => { deal(1); showTable(); });
/* どの画面でも、左上のスペードの飾りを2秒長押しでメニュー（使い方／設定）を開ける。トップ画面は四隅どこでも */
(() => {
  let t = 0, sx = 0, sy = 0;
  const cancel = () => clearTimeout(t);
  $$('#setHot, .hot2').forEach(hot => {
  hot.addEventListener('pointerdown', e => {
    e.stopPropagation(); cancel();
    sx = e.clientX; sy = e.clientY;
    t = setTimeout(() => openMenu(screenNow), 2000);
  });
  hot.addEventListener('pointermove', e => { e.stopPropagation(); if (Math.hypot(e.clientX - sx, e.clientY - sy) > 18) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => hot.addEventListener(ev, e => { e.stopPropagation(); cancel(); }));
  });
})();

/* ================= 神経衰弱（ここでカードをセットする） =================
   遊びはじめの1枚目・2枚目の「場所」で、トランプめくりで出すカードが決まる。
   1枚目の場所 → マーク（初期値：1段目ダイヤ／2段目クローバー／3段目ハート／4段目スペード）
   2枚目の場所 → 数字（初期値：左上から数えて1〜13番目＝A〜K、14〜16番目＝JOKER）
   どの場所が何になるかは設定で変えられる（cfg.memSuit / cfg.memRank）。
   演技のじゃまにならないよう、この最初の2枚は絶対にそろわない。そのあとは最後まで普通に遊べる。 */
const mem = { cards: [], first: -1, lock: false, picks: 0, suit: 'D', miss: 0, got: 0, t0: 0, timer: 0, game: 0,
  players: 1, turn: 0, score: [0, 0] };   // players: 1人であそぶ／2人であそぶ
const mGrid = $('#mGrid');
let memSetDone = false;   // セットが済んだか（アプリを開き直すと、またセットできる）
const rankOf = c => c.slice(0, -1);
function memStop() { clearInterval(mem.timer); mem.timer = 0; }
function memHud() {
  const s = mem.t0 ? Math.floor((mem.tEnd || performance.now()) - mem.t0) / 1000 | 0 : 0;
  $('#mTime').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  $('#mMiss').textContent = mem.miss;
  $('#mGot').textContent = mem.got;
  // 2人であそぶ：それぞれの取った枚数と、番のしるし（自分の番で光る）
  $('#mS1').textContent = mem.score[0]; $('#mS2').textContent = mem.score[1];
  const live = mem.got < 16;
  [0, 1].forEach(p => { const on = live && mem.turn === p; $('#mT' + (p + 1)).classList.toggle('on', on); $('#mP' + (p + 1)).classList.toggle('on', on); });
}
function memMode(n) {
  mem.players = n === 2 ? 2 : 1;
  newMemory();
}
function memEnd() {
  let msg = 'CLEAR!';
  if (mem.players === 2) msg = mem.score[0] === mem.score[1] ? '引き分け' : (mem.score[0] > mem.score[1] ? '1P' : '2P') + 'の勝ち！';
  $('#mEndMsg').textContent = msg;
  $('#mEnd').hidden = false;
}
function newMemory() {
  memStop();
  // 8種類の数字を2枚ずつ（マークちがい）＝16枚
  const faces = [];
  shuffle(RANKS.slice()).slice(0, 8).forEach(r => { const s = shuffle('SHCD'.split('')); faces.push(r + s[0], r + s[1]); });
  shuffle(faces);
  Object.assign(mem, { first: -1, lock: false, picks: 0, suit: 'D', miss: 0, got: 0, t0: 0, tEnd: 0, game: mem.game + 1, turn: 0, score: [0, 0] });
  mem.cards = faces.map(face => ({ face, state: 0 }));   // state 0=裏 1=表 2=取った
  mGrid.innerHTML = faces.map((_, i) => `<div class="mc" data-i="${i}"><div class="mi"><div class="mf back"></div><div class="mf front"></div></div></div>`).join('');
  $('#mEnd').hidden = true;
  $('#memory').classList.toggle('duo', mem.players === 2);
  $$('.mMode').forEach(b => b.classList.toggle('sel', +b.dataset.n === mem.players));
  memHud();
}
function memEl(i) { return mGrid.children[i]; }
function memTap(i) {
  const c = mem.cards[i];
  if (mem.lock || !c || c.state !== 0) return;
  mem.picks++;
  // カードのセットは、アプリを開いてから最初の1ゲームの最初の2枚だけ。そのあとは何回遊んでも変わらない
  if (!memSetDone && mem.picks === 1) mem.suit = cfg.memSuit[i];
  if (!memSetDone && mem.picks === 2) {
    memSetDone = true;
    setTarget(cfg.memRank[i] === 'JOKER' ? 'JOKER' : cfg.memRank[i] + mem.suit);
    // 最初の2枚はそろえない：同じ数字だったら、まだ裏の別のカードと絵柄を入れかえる
    const a = mem.cards[mem.first];
    if (rankOf(c.face) === rankOf(a.face)) {
      const others = mem.cards.filter((o, k) => k !== i && o.state === 0 && rankOf(o.face) !== rankOf(a.face));
      const o = others[Math.floor(Math.random() * others.length)];
      if (o) { const f = o.face; o.face = c.face; c.face = f; }
    }
  }
  if (!mem.t0) { mem.t0 = performance.now(); mem.timer = setInterval(memHud, 250); }
  c.state = 1;
  const el = memEl(i);
  fillFace(el.querySelector('.front'), c.face);
  el.classList.add('up');
  if (mem.first < 0) { mem.first = i; return; }
  const j = mem.first, game = mem.game; mem.first = -1;
  if (rankOf(mem.cards[j].face) === rankOf(c.face)) {
    mem.got += 2; mem.score[mem.turn] += 2; mem.cards[i].state = mem.cards[j].state = 2;   // そろえた人がつづけてめくる
    setTimeout(() => { if (game === mem.game) { memEl(i).classList.add('gone'); memEl(j).classList.add('gone'); } }, 550);
    if (mem.got === 16) { mem.tEnd = performance.now(); memStop(); setTimeout(() => { if (game === mem.game) memEnd(); }, 700); }
  } else {
    mem.miss++; mem.lock = true;
    setTimeout(() => {
      if (game !== mem.game) return;
      [i, j].forEach(k => { mem.cards[k].state = 0; memEl(k).classList.remove('up'); });
      mem.lock = false;
      if (mem.players === 2) { mem.turn = 1 - mem.turn; memHud(); }   // はずれたら相手の番
    }, 850);
  }
  memHud();
}
mGrid.addEventListener('pointerdown', e => {
  const el = e.target.closest ? e.target.closest('.mc') : null;
  if (el) memTap(+el.dataset.i);
});
$('#mBack').addEventListener('click', showTop);
// 「1人であそぶ」を素早く2回タップ＝セットをやり直せる（次にめくる2枚でもう一度セット）
let lastSolo = -1e9;
$$('.mMode').forEach(b => b.addEventListener('click', () => {
  const n = +b.dataset.n, now = performance.now();
  if (n === 1) { if (now - lastSolo < 450) { memSetDone = false; lastSolo = -1e9; } else lastSolo = now; } else lastSolo = -1e9;
  memMode(n);
}));
$('#mAgain').addEventListener('click', newMemory);

/* ================= ババ抜き（自分 対 CPU） =================
   10種類の数字を1枚ずつ両方に配り（はじめから手札にペアはない）、JOKERをどちらかに1枚。
   ＝10枚と11枚でスタート。JOKERを持っていないほうから引く。
   引いたカードと同じ数字が手札にあれば2枚とも捨てる。先に手札がなくなったほうの勝ち。 */
const baba = { me: [], cpu: [], els: {}, turn: 'me', busy: true, over: false, game: 0, overAt: 0 };
const bCards = $('#bCards'), bMsg = $('#bMsg');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function babaStop() { baba.game++; baba.busy = true; }
function babaSay(html, big) { bMsg.innerHTML = html; bMsg.classList.toggle('big', !!big); }
function newBaba() {
  const g = ++baba.game;
  const me = [], cpu = [];
  shuffle(RANKS.slice()).slice(0, 10).forEach(r => { const su = shuffle('SHCD'.split('')); me.push(r + su[0]); cpu.push(r + su[1]); });
  const jokerMine = Math.random() < 0.5;
  (jokerMine ? me : cpu).push('JOKER');
  Object.assign(baba, { me: shuffle(me), cpu: shuffle(cpu), els: {}, over: false, busy: true });
  bCards.innerHTML = '';
  [...baba.me, ...baba.cpu].forEach(c => {
    const el = document.createElement('div');
    el.className = 'bc'; el.dataset.c = c;
    el.innerHTML = '<div class="mi"><div class="mf back"></div><div class="mf front"></div></div>';
    fillFace(el.querySelector('.front'), c);
    bCards.appendChild(el); baba.els[c] = el;
  });
  babaLayout();
  // JOKERを持っていない（枚数の少ない）ほうから引く
  if (jokerMine) { babaSay('相手の番です'); setTimeout(() => { if (g === baba.game) babaCpuTurn(); }, 1100); }
  else babaMyTurn();
}
function babaMyTurn() { baba.turn = 'me'; baba.busy = false; babaSay('あなたの番です<small>相手のカードを1枚えらんでください</small>'); }
/* 手札を横一列に並べる（多いときは重ねる） */
function babaLayout() {
  const W = stage.L.w, H = stage.L.h, any = bCards.firstChild;
  if (!W || !any) return;
  const cw = any.offsetWidth, ch = any.offsetHeight, avail = W - H * 0.62;
  const row = (hand, y, up) => {
    const n = hand.length, step = n > 1 ? Math.min(cw * 1.1, (avail - cw) / (n - 1)) : 0, x0 = W / 2 - step * (n - 1) / 2;
    hand.forEach((c, i) => {
      const el = baba.els[c];
      el.classList.toggle('up', up); el.classList.remove('pick', 'show');
      el.dataset.side = up ? 'me' : 'cpu';
      el.style.zIndex = i + 1;
      el.style.transform = `translate(${(x0 + step * i - cw / 2).toFixed(1)}px,${(y - ch / 2).toFixed(1)}px)`;
    });
  };
  row(baba.cpu, H * 0.27, baba.over);   // 勝負がついたら相手の手札も見せる
  row(baba.me, H * 0.73, true);
}
/* from の手札の idx 番目を to が引く */
async function babaTake(from, to, idx) {
  const g = baba.game, W = stage.L.w, H = stage.L.h;
  baba.busy = true;
  const card = baba[from].splice(idx, 1)[0];
  const pairIdx = card === 'JOKER' ? -1 : baba[to].findIndex(c => c !== 'JOKER' && rankOf(c) === rankOf(card));
  const partner = pairIdx >= 0 ? baba[to][pairIdx] : null;
  // 自分が引いたカードは右端に、相手が引いたカードはどこに入ったか分からないように入れる
  if (to === 'me') baba.me.push(card); else baba.cpu.splice(Math.floor(Math.random() * (baba.cpu.length + 1)), 0, card);
  babaLayout();
  await sleep(520); if (g !== baba.game) return;
  if (partner) {
    // そろった2枚をまん中で見せてから捨てる
    baba[to] = baba[to].filter(c => c !== card && c !== partner);
    [partner, card].forEach((c, k) => {
      const el = baba.els[c], cw = el.offsetWidth, ch = el.offsetHeight;
      el.classList.add('up', 'show'); el.style.zIndex = 50 + k;
      el.style.transform = `translate(${(W / 2 + (k ? 0.56 : -0.56) * cw - cw / 2).toFixed(1)}px,${(H / 2 - ch / 2).toFixed(1)}px)`;
    });
    babaLayout2(to);
    await sleep(900); if (g !== baba.game) return;
    [partner, card].forEach(c => baba.els[c].classList.add('gone'));
    await sleep(320); if (g !== baba.game) return;
    [partner, card].forEach(c => { baba.els[c].remove(); delete baba.els[c]; });
  }
  if (!baba.me.length || !baba.cpu.length) {
    baba.over = true; baba.overAt = performance.now();
    babaLayout();
    babaSay((baba.me.length ? 'あなたの負け…' : 'あなたの勝ち！') + '<small>タップでもう一度</small>', true);
    return;
  }
  // 引かれたほうが、次に引く
  if (from === 'me') babaMyTurn();
  else { babaSay('相手の番です'); await sleep(750); if (g === baba.game) babaCpuTurn(); }
}
/* そろった2枚を除いた残りの手札だけ並べ直す */
function babaLayout2(side) {
  const keep = baba.me.concat(baba.cpu);
  const shown = Object.keys(baba.els).filter(c => !keep.includes(c)).map(c => ({ el: baba.els[c], t: baba.els[c].style.transform, z: baba.els[c].style.zIndex }));
  babaLayout();
  shown.forEach(o => { o.el.classList.add('up', 'show'); o.el.style.transform = o.t; o.el.style.zIndex = o.z; });
}
async function babaCpuTurn() {
  const g = baba.game;
  baba.turn = 'cpu'; baba.busy = true;
  const idx = Math.floor(Math.random() * baba.me.length);
  baba.els[baba.me[idx]].classList.add('pick');     // 引くカードを少し持ち上げて見せる
  await sleep(650); if (g !== baba.game) return;
  babaTake('me', 'cpu', idx);
}
$('#baba').addEventListener('pointerdown', e => {
  if (e.target.closest && e.target.closest('.backBtn')) return;
  if (baba.over) { if (performance.now() - baba.overAt > 700) newBaba(); return; }
  if (baba.busy || baba.turn !== 'me') return;
  const el = e.target.closest ? e.target.closest('.bc') : null;
  if (!el || el.dataset.side !== 'cpu') return;
  const idx = baba.cpu.indexOf(el.dataset.c);
  if (idx >= 0) babaTake('cpu', 'me', idx);
});
$('#bBack').addEventListener('click', showTop);

/* ================= 設定画面 ================= */
/* メニュー：スペード長押しで開く。「使い方」と「設定」をえらぶ */
let menuFrom = 'top';
function openMenu(from) { if (!PAGES.includes(from)) menuFrom = from || 'top'; show('menu'); $('#menu').scrollTop = 0; }
function closeMenu() { if (menuFrom === 'table') showTable(); else if (menuFrom === 'memory' || menuFrom === 'baba') show(menuFrom); else showTop(); }   // 開く前の画面へ戻る
// 使い方の図：4×4のうち、タップするカードだけ光らせる
$$('#help .mini').forEach(m => { const on = m.dataset.on.split(',').map(Number); m.innerHTML = Array.from({ length: 16 }, (_, i) => `<i${on.includes(i) ? ' class="on"' : ''}></i>`).join(''); });
function openHelp() { show('help'); $('#help').scrollTop = 0; }
function openSettings() {
  $('#fSuit2').value = cfg.suit2; $('#fRank2').value = cfg.rank2; $('#fSuit3').value = cfg.luckySuit; $('#fRank3').value = cfg.luckyRank;
  $('#fSec').value = cfg.sec; $('#fRot').value = cfg.rotateDir;
  renderGrids();
  show('settings'); $('#settings').scrollTop = 0;
}
/* 神経衰弱の場所ごとの割り当て（マークも数字もプルダウンで選ぶ） */
const SUIT_CYCLE = 'DCHS';
function renderGrids() {
  // 小さなカードの形で見せ、その上に透明なプルダウンを重ねる
  $('#gSuit').innerHTML = cfg.memSuit.map((v, i) => `<label class="pc suit${SUITS[v].red ? ' red' : ''}"><span>${SUITS[v].sym}</span><select data-i="${i}">${SUIT_CYCLE.split('').map(k => `<option value="${k}"${k === v ? ' selected' : ''}>${SUITS[k].sym} ${SUITS[k].name}</option>`).join('')}</select></label>`).join('');
  $('#gRank').innerHTML = cfg.memRank.map((v, i) => `<label class="pc${v === 'JOKER' ? ' jk' : ''}"><span>${v}</span><select data-i="${i}">${[...RANKS, 'JOKER'].map(r => `<option value="${r}"${r === v ? ' selected' : ''}>${r}</option>`).join('')}</select></label>`).join('');
  // 選べなくなったマーク・数字があれば知らせる
  const noSuit = SUIT_CYCLE.split('').filter(k => !cfg.memSuit.includes(k)).map(k => SUITS[k].sym);
  const noRank = [...RANKS, 'JOKER'].filter(r => !cfg.memRank.includes(r));
  const msg = [];
  if (noSuit.length) msg.push('マーク ' + noSuit.join(' ') + ' の場所がありません');
  if (noRank.length) msg.push('数字 ' + noRank.join('・') + ' の場所がありません');
  $('#gWarn').textContent = msg.join('／');
  $('#gWarn').hidden = !msg.length;
}
function closeSettings() { show('menu'); }   // 設定の「戻る」はメニューへ
function initSettings() {
  $('#fSuit3').innerHTML = $('#fSuit2').innerHTML = Object.keys(SUITS).map(k => `<option value="${k}">${SUITS[k].sym} ${SUITS[k].name}</option>`).join('');
  $('#fRank3').innerHTML = $('#fRank2').innerHTML = [...RANKS, 'JOKER'].map(r => `<option value="${r}">${r}</option>`).join('');
  $('#ver').textContent = 'VERSION ' + VERSION;
  const num = (id, key, lo, hi) => $(id).addEventListener('change', e => {
    let v = parseFloat(e.target.value); if (isNaN(v)) v = cfg[key];
    cfg[key] = Math.min(hi, Math.max(lo, v)); e.target.value = cfg[key]; saveCfg();
  });
  num('#fSec', 'sec', 1, 60);
  const sel = (id, key) => $(id).addEventListener('change', e => { cfg[key] = e.target.value; saveCfg(); layout(); });
  sel('#fSuit2', 'suit2'); sel('#fRank2', 'rank2'); sel('#fSuit3', 'luckySuit'); sel('#fRank3', 'luckyRank'); sel('#fRot', 'rotateDir');
  $('#gSuit').addEventListener('change', e => {
    const el = e.target.closest('select'); if (!el) return;
    cfg.memSuit[+el.dataset.i] = el.value;
    saveCfg(); renderGrids();
  });
  $('#gRank').addEventListener('change', e => {
    const el = e.target.closest('select'); if (!el) return;
    cfg.memRank[+el.dataset.i] = el.value;
    saveCfg(); renderGrids();
  });
  $('#btnGridReset').addEventListener('click', () => {
    if (!confirm('マークと数字の場所を初期値に戻しますか？')) return;
    cfg.memSuit = defMemSuit(); cfg.memRank = defMemRank(); saveCfg(); renderGrids();
  });
  $('#btnClose').addEventListener('click', closeSettings);
  $('#menuClose').addEventListener('click', closeMenu);
  $('#goHelp').addEventListener('click', openHelp);
  $('#goSettings').addEventListener('click', openSettings);
  $('#helpToSet').addEventListener('click', openSettings);
  $$('#helpBack, #helpBack2').forEach(b => b.addEventListener('click', () => show('menu')));
  $('#btnTop').addEventListener('click', showTop);
}

/* ================= その他 ================= */
document.addEventListener('touchmove', e => { if (!e.target.closest('.scroll, .scrollx')) e.preventDefault(); }, { passive: false });
['gesturestart', 'gesturechange', 'contextmenu', 'dblclick', 'dragstart'].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 60));
/* アプリを閉じて開き直したら、トップ画面へ戻す（セットしたカードは覚えたまま） */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  layout();
  if (!PAGES.includes(screenNow) && Date.now() - hiddenAt > 1500) { memSetDone = false; showTop(); }   // 開き直し＝次の神経衰弱でまたセットできる
});

(function init() {
  initSettings();
  layout();
  const im = new Image();
  im.onload = () => { bgMain = im; drawBg(); };
  im.src = bundledBg;
  const im2 = new Image();
  im2.onload = () => { bgTop = im2; drawBg(); };
  im2.src = bundledBgTop;
  preloadCourts();   // カード画像を先読み
  showTop();
  // 昔の版が保存した偽ホームの画像（スクショ・壁紙）はもう使わないので消す
  try { indexedDB.deleteDatabase('dokodemo-trump'); } catch (e) {}
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
