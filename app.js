'use strict';
const VERSION = '2.2.0';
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

/* 範囲の初期値（画面に対する割合） */
function defaultZones() {
  const cx = [0, 0.269, 0.498, 1];
  const ry = [0.03, 0.1855, 0.300, 0.4145, 0.529, 0.6435, 0.758];
  const rank = {};
  ['A', '2', '3', '4', '5'].forEach((r, i) => rank[r] = { x: cx[0], y: ry[i], w: cx[1] - cx[0], h: ry[i + 1] - ry[i] });
  ['6', '7', '8', '9', '10'].forEach((r, i) => rank[r] = { x: cx[1], y: ry[i], w: cx[2] - cx[1], h: ry[i + 1] - ry[i] });
  ['J', 'Q', 'K'].forEach((r, i) => rank[r] = { x: cx[2], y: ry[i * 2], w: cx[3] - cx[2], h: ry[i * 2 + 2] - ry[i * 2] });
  rank.JOKER = { x: cx[0], y: ry[5], w: cx[2] - cx[0], h: ry[6] - ry[5] };
  return {
    suit: {
      D: { x: 0, y: 0, w: .5, h: .5 }, C: { x: .5, y: 0, w: .5, h: .5 },
      H: { x: 0, y: .5, w: .5, h: .5 }, S: { x: .5, y: .5, w: .5, h: .5 },
    },
    rank,
    app: { app: { x: 0.04, y: 0.075, w: 0.23, h: 0.11 } },
  };
}
const ZONE_DEFS = {
  suit: { key: 'home1', items: [['D', '♦'], ['C', '♣'], ['H', '♥'], ['S', '♠']] },
  rank: { key: 'home2', items: [...RANKS.map(r => [r, r]), ['JOKER', 'JOKER']] },
  app: { key: 'home3', items: [['app', 'アプリ']] },
};

/* ================= 設定の保存 ================= */
const CFG_KEY = 'dokodemo-trump.cfg';
const cfg = Object.assign({
  sec: 5, defSuit: 'H', defRank: 'A', peek: false,
  suit2: 'S', rank2: 'A', revealSec: 0.28,
  statusCover: true, statusH: 0, dockFix: true, dockPct: 19, rotateDir: 'ccw',
  zones: defaultZones(),
}, (() => { try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch (e) { return {}; } })());
function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {} }

/* 画像は IndexedDB に保存 */
const idb = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      if (this.db) return res(this.db);
      const rq = indexedDB.open('dokodemo-trump', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onsuccess = () => { this.db = rq.result; res(this.db); };
      rq.onerror = () => rej(rq.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode); const rq = fn(t.objectStore('kv'));
      t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error);
    });
  },
  get(k) { return this.tx('readonly', s => s.get(k)).catch(() => null); },
  set(k, v) { return this.tx('readwrite', s => s.put(v, k)); },
  del(k) { return this.tx('readwrite', s => s.delete(k)); },
};
const images = { home1: null, home2: null, home3: null, tableBg: null };

/* ================= 画面レイアウト ================= */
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
  if (isStandalone()) {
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
  $$('.page').forEach(p => p.style.width = stage.P.w + 'px');
  $('#track').style.width = stage.P.w * 3 + 'px';
  setTrack(0, false);
  // カードの大きさ：左右に並べても重ならない幅に収める
  const LW = stage.L.w, LH = stage.L.h;
  const ch = Math.min(LH * 0.62, LW * 0.285 / (480 / 748));
  $('#table').style.setProperty('--ch', ch + 'px');
  maxT = ch * 0.11;
  refreshCovers();
  if (typeof drawDeck === 'function' && order.length + drawn) drawDeck();
}
function setStage(s, w, h, rot) {
  s.w = w; s.h = h; s.rot = rot;
  Object.assign(s.el.style, { width: w + 'px', height: h + 'px', left: (VW - w) / 2 + 'px', top: (VH - h) / 2 + 'px', transform: rot ? `rotate(${rot}deg)` : 'none' });
}
/* 画面上の座標 → ステージ内の座標 */
function toLocal(s, e) {
  const dx = e.clientX - VW / 2, dy = e.clientY - VH / 2, a = -s.rot * Math.PI / 180;
  return { x: dx * Math.cos(a) - dy * Math.sin(a) + s.w / 2, y: dx * Math.sin(a) + dy * Math.cos(a) + s.h / 2 };
}

/* ================= 範囲の判定 ================= */
function zoneAt(zones, nx, ny) {
  let best = null, bestD = Infinity, bestA = Infinity;
  for (const id in zones) {
    const z = zones[id];
    const dx = Math.max(z.x - nx, 0, nx - (z.x + z.w)), dy = Math.max(z.y - ny, 0, ny - (z.y + z.h));
    const d = Math.hypot(dx, dy), a = z.w * z.h;
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) < 1e-9 && a < bestA)) { best = id; bestD = d; bestA = a; }
  }
  return { id: best, dist: bestD };
}

/* ================= 偽ホーム ================= */
const home = $('#home'), track = $('#track');
let page = 0, pickSuit = null, pickRank = null, drag = null, opening = false;

function setTrack(dx, anim) {
  track.style.transition = anim ? 'transform .36s cubic-bezier(.2,.8,.2,1)' : 'none';
  track.style.transform = `translate3d(${-page * stage.P.w + dx}px,0,0)`;
}
home.addEventListener('pointerdown', e => {
  if (opening || drag) return;
  const p = toLocal(stage.P, e);
  drag = { id: e.pointerId, x: p.x, y: p.y, t: performance.now(), dx: 0, moved: false, page };
  try { home.setPointerCapture(e.pointerId); } catch (_) {}
});
home.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const p = toLocal(stage.P, e);
  let dx = p.x - drag.x;
  if (Math.abs(dx) > 8 || Math.abs(p.y - drag.y) > 8) drag.moved = true;
  if ((page === 0 && dx > 0) || (page === 2 && dx < 0)) dx *= 0.3;
  drag.dx = dx;
  setTrack(dx, false);
});
function endDrag(e, cancelled) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  const dt = performance.now() - d.t, W = stage.P.w, H = stage.P.h;
  const nx = d.x / W, ny = d.y / H;
  if (!cancelled && !d.moved && dt < 600) {           // タップ
    setTrack(0, true);
    if (page === 2) openApp(d.x, d.y);     // 3枚目はどこをタップしてもトランプが開く
    return;
  }
  const v = d.dx / Math.max(dt, 1);
  let next = page;
  if (!cancelled) {
    // 左端のアイコンから始めると動かせる距離が短いので、短いスワイプでもめくれるようにする
    if (d.dx < -36 || v < -0.2) next = Math.min(2, page + 1);
    else if (d.dx > 36 || v > 0.2) next = Math.max(0, page - 1);
  }
  if (next > page) {                                   // 進むスワイプで入力を確定
    if (page === 0) pickSuit = zoneAt(cfg.zones.suit, nx, ny).id;
    if (page === 1) pickRank = zoneAt(cfg.zones.rank, nx, ny).id;
  }
  page = next;
  setTrack(0, true);
}
home.addEventListener('pointerup', e => endDrag(e, false));
home.addEventListener('pointercancel', e => endDrag(e, true));

function targetCard() {
  const r = pickRank || cfg.defRank, s = pickSuit || cfg.defSuit;
  return r === 'JOKER' ? 'JOKER' : r + s;
}

function openApp(tx, ty) {
  if (opening) return;
  opening = true;
  target1 = targetCard(); deal(1);
  const W = stage.P.w, H = stage.P.h, L = $('#launch');
  // タップした場所（＝アイコン）から画面いっぱいに広がる
  const side = W * 0.16;
  const from = { left: (tx == null ? W / 2 : tx) - side / 2, top: (ty == null ? H / 2 : ty) - side / 2 };
  Object.assign(L.style, { display: 'block', transition: 'none', opacity: 1, borderRadius: side * .23 + 'px', left: from.left + 'px', top: from.top + 'px', width: side + 'px', height: side + 'px' });
  L.getBoundingClientRect();
  L.style.transition = 'all .38s cubic-bezier(.3,.7,.2,1)';
  Object.assign(L.style, { left: 0, top: 0, width: W + 'px', height: H + 'px', borderRadius: '0px' });
  setTimeout(() => {
    showTable();
    L.style.transition = 'opacity .25s'; L.style.opacity = 0;
    setTimeout(() => { L.style.display = 'none'; opening = false; }, 260);
  }, 400);
}

function showHome() {
  page = 0; pickSuit = null; pickRank = null; opening = false; drag = null;
  stage.L.el.hidden = true; $('#settings').hidden = true; $('#editor').hidden = true;
  home.style.display = ''; $('#launch').style.display = 'none';
  setTrack(0, false);
}
function showTable() {
  stage.L.el.hidden = false;
  home.style.display = 'none';
  $('#settings').hidden = true; $('#editor').hidden = true;
  tableShownAt = performance.now();
}

/* 画像の反映・時計隠し・ドック固定 */
function applyImages() {
  ['home1', 'home2', 'home3'].forEach((k, i) => {
    const pg = $$('.page')[i], img = pg.querySelector('img');
    if (images[k]) { img.onload = refreshCovers; img.src = images[k]; pg.classList.add('has'); }
    else { img.removeAttribute('src'); pg.classList.remove('has'); }
  });
  bgImg = null;
  const im = new Image();
  im.onload = () => { bgImg = im; drawBg(); };
  im.src = images.tableBg || bundledBg;
  refreshCovers();
}
/* 背景：四隅の飾りを歪ませないよう、左右の端はそのまま・中央だけ横に伸ばして描く */
let bgImg = null;
/* 巻き戻しボタンを背景右下の飾りの内側（空きスペース）に合わせる */
function placeRedeal() {
  const W = stage.L.w, H = stage.L.h, iw = bgImg ? bgImg.naturalWidth : 1672, ih = bgImg ? bgImg.naturalHeight : 941;
  const sv = H / ih, stretched = W > iw * sv * 1.02;
  const sx = stretched ? sv : W / iw;          // 端は等倍、狭い画面では全体を横に縮める
  const d = 76 / 941 * H, b = $('#redeal');
  Object.assign(b.style, { width: d + 'px', height: d + 'px', right: (72 / 1672 * iw * sx - d / 2) + 'px', bottom: (75 / 941 * H - d / 2) + 'px' });
}
function drawBg() {
  const cv = $('#bgCanvas');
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
function safeTop() { return $('#safeProbe').offsetHeight || 0; }
function refreshCovers() {
  drawBg();
  const W = stage.P.w, H = stage.P.h;
  if (!W) return;
  const sh = cfg.statusCover ? (cfg.statusH > 0 ? cfg.statusH : (stage.P.rot === 0 ? safeTop() : 0)) : 0;
  $$('.page').forEach(pg => {
    const img = pg.querySelector('img'), cv = pg.querySelector('canvas');
    if (!sh || !pg.classList.contains('has') || !img.naturalWidth) { cv.style.display = 'none'; return; }
    cv.style.display = 'block'; cv.style.height = sh + 'px';
    cv.width = 64; cv.height = 8;
    // 時計のすぐ下の1行を上に引き伸ばして、スクショ側の時計・電池表示を隠す
    const sy = Math.min(img.naturalHeight - 3, Math.round(sh / H * img.naturalHeight) + 2);
    try { cv.getContext('2d').drawImage(img, 0, sy, img.naturalWidth, 2, 0, 0, 64, 8); } catch (e) {}
  });
  const dock = $('#dockFix'), dimg = dock.querySelector('img');
  if (cfg.dockFix && images.home1) {
    dock.style.display = 'block'; dock.style.height = (H * cfg.dockPct / 100) + 'px';
    dimg.style.height = H + 'px';
    if (dimg.getAttribute('src') !== images.home1) dimg.src = images.home1;
  } else dock.style.display = 'none';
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
  new Image().src = 'assets/cards/back.webp';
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
const DECK_X = 0.61, PILE_X = 0.27;
let order = [], forced = 'AH', forcedDone = false, drawn = 0, lastFlip = 0, zTop = 1, tableShownAt = 0, maxT = 0;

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
  $('#peek').textContent = cfg.peek ? (forced === 'JOKER' ? 'JK' : SUITS[forced.slice(-1)].sym + forced.slice(0, -1)) : '';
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
let mode = 1, target1 = 'AH', streak = 0, lastTap = 0, tapSeq = 0, pending = 0, dealId = 0;
function card2() { return cfg.rank2 === 'JOKER' ? 'JOKER' : cfg.rank2 + cfg.suit2; }
function deal(m) { mode = m; newDeck(m === 2 ? card2() : target1); }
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

/* タップ＝どこでもめくる／四隅2秒長押し＝設定 */
let press = null;
function inCorner(p) {
  const m = Math.max(70, stage.L.h * .22);
  return (p.x < m || p.x > stage.L.w - m) && (p.y < m || p.y > stage.L.h - m);
}
const redealBtn = $('#redeal');
['pointerdown', 'pointerup', 'pointermove'].forEach(ev => redealBtn.addEventListener(ev, e => e.stopPropagation()));
let lastRedeal = 0;
redealBtn.addEventListener('click', () => {
  // 1回タップ＝通常モードで配り直し／素早く2回タップ＝連打モードで配り直し
  const now = performance.now(), dbl = now - lastRedeal < 450;
  lastRedeal = dbl ? 0 : now;
  deal(dbl ? 2 : 1);
  cardsEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  if (dbl) redealBtn.animate([{ opacity: 1 }, { opacity: .25 }, { opacity: 1 }], { duration: 500 });  // 演者用の合図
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
  if (press) return;
  if (!inCorner(p)) { flip(); return; }
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false };
  press.timer = setTimeout(() => { if (press) { press.done = true; openSettings(); } }, 2000);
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
  if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 18) { clearTimeout(press.timer); press = null; }
});
function endPress(e, cancelled) {
  const d = drags.get(e.pointerId);
  if (d) {
    drags.delete(e.pointerId);
    if (!d.moved) { if (!cancelled) flip(); return; }
    if (!d.el.isConnected) return;
    // すっと弾いたぶんだけ滑って止まる
    const idle = performance.now() - d.t > 80, k = idle ? 0 : 140;
    if (k) moveWithFriction(d.el, d.vx * k, d.vy * k, 0, true);
    return;
  }
  if (!press || e.pointerId !== press.id) return;
  clearTimeout(press.timer);
  const done = press.done; press = null;
  if (!done && !cancelled) flip();
}
table.addEventListener('pointerup', e => endPress(e, false));
table.addEventListener('pointercancel', e => endPress(e, true));

/* ================= 設定画面 ================= */
function openSettings() {
  const s = $('#settings');
  $('#fSuit2').value = cfg.suit2; $('#fRank2').value = cfg.rank2; $('#fStop').value = cfg.revealSec;
  $('#fSec').value = cfg.sec; $('#fDefSuit').value = cfg.defSuit; $('#fDefRank').value = cfg.defRank;
  $('#fPeek').checked = cfg.peek; $('#fStatus').checked = cfg.statusCover; $('#fStatusH').value = cfg.statusH;
  $('#fDock').checked = cfg.dockFix; $('#fDockPct').value = cfg.dockPct; $('#fRot').value = cfg.rotateDir;
  refreshThumbs();
  home.style.display = 'none'; stage.L.el.hidden = true; s.hidden = false; s.scrollTop = 0;
}
function refreshThumbs() {
  $$('.shots .shot').forEach(el => { el.querySelector('.thumb').style.backgroundImage = images[el.dataset.key] ? `url("${images[el.dataset.key]}")` : ''; });
}
function initSettings() {
  $('#fDefSuit').innerHTML = Object.keys(SUITS).map(k => `<option value="${k}">${SUITS[k].sym} ${SUITS[k].name}</option>`).join('');
  $('#fDefRank').innerHTML = [...RANKS, 'JOKER'].map(r => `<option value="${r}">${r}</option>`).join('');
  $('#fSuit2').innerHTML = $('#fDefSuit').innerHTML; $('#fRank2').innerHTML = $('#fDefRank').innerHTML;
  $('#ver').textContent = 'どこでもトランプ v' + VERSION;
  const num = (id, key, lo, hi) => $(id).addEventListener('change', e => {
    let v = parseFloat(e.target.value); if (isNaN(v)) v = cfg[key];
    cfg[key] = Math.min(hi, Math.max(lo, v)); e.target.value = cfg[key]; saveCfg(); refreshCovers();
  });
  num('#fSec', 'sec', 1, 60); num('#fStop', 'revealSec', 0.15, 0.8); num('#fStatusH', 'statusH', 0, 120); num('#fDockPct', 'dockPct', 5, 40);
  const chk = (id, key) => $(id).addEventListener('change', e => { cfg[key] = e.target.checked; saveCfg(); refreshCovers(); });
  chk('#fPeek', 'peek'); chk('#fStatus', 'statusCover'); chk('#fDock', 'dockFix');
  const sel = (id, key) => $(id).addEventListener('change', e => { cfg[key] = e.target.value; saveCfg(); layout(); });
  sel('#fDefSuit', 'defSuit'); sel('#fDefRank', 'defRank'); sel('#fSuit2', 'suit2'); sel('#fRank2', 'rank2'); sel('#fRot', 'rotateDir');

  $$('#settings .shot').forEach(el => {
    const key = el.dataset.key;
    el.querySelector('input[type=file]').addEventListener('change', e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      const rd = new FileReader();
      rd.onload = async () => {
        images[key] = rd.result;
        try { await idb.set(key, rd.result); } catch (err) { toast('画像を保存できませんでした'); }
        applyImages(); refreshThumbs(); toast('登録しました');
      };
      rd.readAsDataURL(f);
    });
    el.querySelector('.del').addEventListener('click', async () => {
      images[key] = null; try { await idb.del(key); } catch (err) {}
      applyImages(); refreshThumbs();
    });
  });
  $$('#settings [data-edit]').forEach(b => b.addEventListener('click', () => openEditor(b.dataset.edit)));
  $('#btnClose').addEventListener('click', closeSettings);
  $('#btnTable').addEventListener('click', () => { deal(1); showTable(); });
  $('#btnHome').addEventListener('click', showHome);
  $('#btnResetZones').addEventListener('click', () => {
    if (!confirm('マーク・数字・アプリの位置をすべて初期値に戻しますか？')) return;
    cfg.zones = defaultZones(); saveCfg(); toast('初期値に戻しました');
  });
}
function closeSettings() {
  // スクショが登録済みなら、演技の最初（偽ホーム1）から始める
  if (images.home1 || images.home2 || images.home3) showHome(); else { deal(1); showTable(); }
}

/* ================= 範囲エディタ ================= */
let ed = null;
function hue(i, n) { return `hsl(${Math.round(i * 360 / n)},85%,55%)`; }
function openEditor(kind) {
  const def = ZONE_DEFS[kind];
  ed = { kind, def, draft: JSON.parse(JSON.stringify(cfg.zones[kind])), sel: def.items[0][0], draw: null };
  const img = $('#edImg');
  if (images[def.key]) { img.src = images[def.key]; img.style.display = ''; } else img.style.display = 'none';
  $('#edChips').innerHTML = def.items.map(([id, label], i) => `<button data-id="${id}" style="background:${hue(i, def.items.length)}">${label}</button>`).join('');
  $('#edChips').style.display = def.items.length > 1 ? '' : 'none';
  $('#editor').hidden = false;
  renderZones();
}
function renderZones() {
  const area = $('#edArea'), n = ed.def.items.length;
  area.innerHTML = ed.def.items.map(([id, label], i) => {
    const z = ed.draft[id]; if (!z) return '';
    const c = hue(i, n);
    return `<div class="zone${id === ed.sel ? ' sel' : ''}" style="left:${z.x * 100}%;top:${z.y * 100}%;width:${z.w * 100}%;height:${z.h * 100}%;border-color:${c};background:${c.replace('hsl', 'hsla').replace(')', ',.28)')}">${label}</div>`;
  }).join('');
  $$('#edChips button').forEach(b => b.classList.toggle('sel', b.dataset.id === ed.sel));
}
function initEditor() {
  const area = $('#edArea');
  const norm = e => { const p = toLocal(stage.P, e); return { x: Math.min(1, Math.max(0, p.x / stage.P.w)), y: Math.min(1, Math.max(0, p.y / stage.P.h)) }; };
  area.addEventListener('pointerdown', e => { ed.draw = { id: e.pointerId, a: norm(e) }; try { area.setPointerCapture(e.pointerId); } catch (_) {} });
  area.addEventListener('pointermove', e => {
    if (!ed || !ed.draw || e.pointerId !== ed.draw.id) return;
    const a = ed.draw.a, b = norm(e);
    if (Math.abs(b.x - a.x) < .02 && Math.abs(b.y - a.y) < .012) return;
    ed.draft[ed.sel] = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
    renderZones();
  });
  const up = e => { if (ed && ed.draw && e.pointerId === ed.draw.id) ed.draw = null; };
  area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
  $('#edChips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ed.sel = b.dataset.id; renderZones(); } });
  $('#edMove').addEventListener('click', () => $('#edBar').classList.toggle('top'));
  $('#edDefault').addEventListener('click', () => { ed.draft = defaultZones()[ed.kind]; renderZones(); });
  $('#edCancel').addEventListener('click', () => { $('#editor').hidden = true; ed = null; });
  $('#edSave').addEventListener('click', () => { cfg.zones[ed.kind] = ed.draft; saveCfg(); $('#editor').hidden = true; ed = null; toast('保存しました'); });
}

/* ================= その他 ================= */
let toastT = 0;
function toast(msg, ms) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 1600);
}
document.addEventListener('touchmove', e => { if (!e.target.closest('.scroll, .scrollx')) e.preventDefault(); }, { passive: false });
['gesturestart', 'gesturechange', 'contextmenu', 'dblclick', 'dragstart'].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 60));
/* アプリを閉じて開き直したら、次の演技のために偽ホーム1へ戻す */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  layout();
  if (!stage.L.el.hidden && Date.now() - hiddenAt > 1500 && (images.home1 || images.home2 || images.home3)) showHome();
});

const bundledBg = 'assets/table-bg.webp';

(async function init() {
  initSettings(); initEditor();
  layout();
  const keys = Object.keys(images);
  const vals = await Promise.all(keys.map(k => idb.get(k)));
  keys.forEach((k, i) => images[k] = vals[i] || null);
  applyImages();
  // カード画像を先読み
  preloadCourts();
  if (!images.home1 && !images.home2 && !images.home3) {
    // 初回：偽ホーム未登録ならトランプ画面から始める
    target1 = targetCard(); deal(1); showTable();
    toast('左上・右上・左下の隅を2秒長押しで設定を開けます', 3500);
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
