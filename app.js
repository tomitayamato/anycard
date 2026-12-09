'use strict';
const VERSION = '2.7.0';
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
  statusCover: true, statusH: 0, dockFix: true, dockPct: 19, rotateDir: 'ccw', topGap: true, topGapH: 0,
  zones: defaultZones(),
}, (() => { try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch (e) { return {}; } })());
// 設定画面から外した項目は、いつも標準の値にする（時計を隠す・ドックを固定）
Object.assign(cfg, { statusCover: true, statusH: 0, dockFix: true, dockPct: 19, peek: false });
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
const images = { home1: null, home2: null, home3: null, tableBg: null, wall: null };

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
  if (!land) {
    // 縦持ち：iPhoneは時計の帯の下を暗くぼかす（もや）。消せないので、トランプ画面はその下から描く
    const gap = Math.min(tableGap(), vh * 0.2);
    setStage(stage.P, vw, vh, 0);
    setStage(stage.L, vh - gap, vw, cfg.rotateDir === 'cw' ? -90 : 90, vw / 2, gap + (vh - gap) / 2);
  }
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
function tableGap() {
  return 0;   // 縦持ちでも画面いっぱいに出す（時計のあたりの「もや」は気にしない）
}
function setStage(s, w, h, rot, cx, cy) {
  s.w = w; s.h = h; s.rot = rot;
  s.cx = cx == null ? VW / 2 : cx; s.cy = cy == null ? VH / 2 : cy;
  Object.assign(s.el.style, { width: w + 'px', height: h + 'px', left: (s.cx - w / 2) + 'px', top: (s.cy - h / 2) + 'px', transform: rot ? `rotate(${rot}deg)` : 'none' });
}
/* 画面上の座標 → ステージ内の座標 */
function toLocal(s, e) {
  const dx = e.clientX - s.cx, dy = e.clientY - s.cy, a = -s.rot * Math.PI / 180;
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
  dotsAt(page - dx / Math.max(1, stage.P.w));
}
/* ページの点（・・・）。本物と同じく、スワイプ中だけ「検索」の所に出て、止まるとしばらくして消える */
const dotsEl = $('#dots');
let dotsT = 0;
function dotsAt(pos) {
  const a = Math.max(0, Math.min(2, Math.round(pos)));
  dotsEl.querySelectorAll('i').forEach((d, k) => d.classList.toggle('cur', k === a));
}
function dotsShow(on) {
  clearTimeout(dotsT);
  if (on) dotsEl.classList.add('show');
  else dotsT = setTimeout(() => dotsEl.classList.remove('show'), 1300);
}
function placeDots() {
  const d = useLayers() && layers.dots, W = stage.P.w, H = stage.P.h;
  dotsEl.classList.toggle('has', !!d);
  if (!d || !W) return;
  Object.assign(dotsEl.style, { left: d.x * W + 'px', top: d.y * H + 'px', width: d.w * W + 'px', height: d.h * H + 'px' });
  const im = dotsEl.querySelector('img');
  if (im.getAttribute('src') !== d.img) im.src = d.img;
  const size = W * 0.0145, gap = W * 0.0333;
  dotsEl.querySelectorAll('i').forEach((el, k) => {
    Object.assign(el.style, { width: size + 'px', height: size + 'px', marginLeft: ((k - 1) * gap - size / 2) + 'px', marginTop: (-size / 2) + 'px' });
  });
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
  if (Math.abs(dx) > 8 || Math.abs(p.y - drag.y) > 8) { drag.moved = true; dotsShow(true); }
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
  dotsShow(false);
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
  clearTimeout(dotsT); dotsEl.classList.remove('show');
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
  const lay = useLayers(), plate = $('#plate');
  home.classList.toggle('layered', lay);
  if (lay) { plate.onload = refreshCovers; if (plate.getAttribute('src') !== layers.plate) plate.src = layers.plate; }
  else plate.removeAttribute('src');
  ['home1', 'home2', 'home3'].forEach((k, i) => {
    const pg = $$('.page')[i], img = pg.querySelector('img');
    const src = lay ? layers.icons[i] : images[k];   // 壁紙あり：アイコンだけの絵（背景は透明）
    if (src) { img.onload = refreshCovers; if (img.getAttribute('src') !== src) img.src = src; pg.classList.add('has'); }
    else { img.removeAttribute('src'); pg.classList.remove('has'); }
  });
  bgImg = null;
  const im = new Image();
  im.onload = () => { bgImg = im; drawBg(); };
  im.src = bundledBg;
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
  if (W <= iw * H / ih * 1.02 || dc * 2 >= W) { g.drawImage(bgImg, 0, 0, W, H); bandColor(); return; }
  g.drawImage(bgImg, sc, 0, iw - 2 * sc, ih, dc, 0, W - 2 * dc, H);
  g.drawImage(bgImg, 0, 0, sc, ih, 0, 0, dc, H);
  g.drawImage(bgImg, iw - sc, 0, sc, ih, W - dc, 0, dc, H);
  bandColor();
}
/* 縦持ちで上を空けたところは、背景の端と同じ色でぬる */
function bandColor() {
  try {
    const cv = $('#bgCanvas'), x = stage.L.rot === 90 ? 2 : cv.width - 3;
    const d = cv.getContext('2d').getImageData(x, cv.height >> 1, 1, 1).data;
    app.style.background = `rgb(${d[0]},${d[1]},${d[2]})`;
  } catch (e) {}
}
function safeTop() { return $('#safeProbe').offsetHeight || 0; }
function refreshCovers() {
  drawBg();
  const W = stage.P.w, H = stage.P.h;
  if (!W) return;
  const sh = cfg.statusCover ? (cfg.statusH > 0 ? cfg.statusH : (stage.P.rot === 0 ? safeTop() : 0)) : 0;
  const cover = (img, cv, on) => {
    if (!sh || !on || !img.naturalWidth) { cv.style.display = 'none'; return; }
    cv.style.display = 'block'; cv.style.height = sh + 'px';
    cv.width = 64; cv.height = 8;
    // 時計のすぐ下の1行を上に引き伸ばして、スクショ側の時計・電池表示を隠す
    const sy = Math.min(img.naturalHeight - 3, Math.round(sh / H * img.naturalHeight) + 2);
    try { cv.getContext('2d').drawImage(img, 0, sy, img.naturalWidth, 2, 0, 0, 64, 8); } catch (e) {}
  };
  const lay = home.classList.contains('layered');
  $$('.page').forEach(pg => cover(pg.querySelector('img'), pg.querySelector('canvas'), !lay && pg.classList.contains('has')));
  cover($('#plate'), $('#plateCover'), lay);
  const dock = $('#dockFix'), dimg = dock.querySelector('img');
  if (cfg.dockFix && images.home1) {
    dock.style.display = 'block'; dock.style.height = (H * cfg.dockPct / 100) + 'px';
    dimg.style.height = H + 'px';
    if (dimg.getAttribute('src') !== images.home1) dimg.src = images.home1;
  } else dock.style.display = 'none';
  placeDots();
}

/* ================= 壁紙は固定、アイコンだけスライド =================
   本物のホーム画面は、壁紙・時計・ドックが止まったまま、アイコンだけが横に流れる。
   壁紙の画像を登録すると、スクショと壁紙を見比べて「壁紙と違うところ＝アイコン」を切り抜き、
   止まっている絵（plate）と、ページごとのアイコンだけの絵（icons）を作って保存する。 */
let layers = null;   // { sig, plate, icons: [3] }
function quickHash(s) {
  if (!s) return '0';
  let h = s.length | 0; const st = Math.max(1, Math.floor(s.length / 4000));
  for (let i = 0; i < s.length; i += st) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h.toString(36);
}
function layerSig() {
  return ['v2', quickHash(images.wall), quickHash(images.home1), quickHash(images.home2), quickHash(images.home3), cfg.dockFix ? cfg.dockPct : 0].join('.');
}
function useLayers() { return !!(layers && images.wall && layers.sig === layerSig()); }
function loadImg(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
}
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function getData(img, w, h, dx, dy, dw, dh) {
  const c = mkCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, dx, dy, dw, dh);
  const d = g.getImageData(0, 0, w, h).data; c.width = c.height = 0;
  return d;
}
const pause = () => new Promise(r => setTimeout(r, 0));

/* 壁紙がスクショのどこに・どの大きさで写っているかを探す（粗い絵から順に細かく） */
async function alignWall(wall, pages, SW, SH, top, bot) {
  const ar = wall.naturalWidth / wall.naturalHeight;
  const bw = Math.max(1, ar * SH / SW), bh = bw / ar;      // 画面をちょうど覆う大きさ（画面の幅＝1）
  let best = { m: 1, ox: 0, oy: 0 }, ratio = 0;
  const levels = [
    { lw: 64, st: 2 },
    { lw: 160, st: 2, dm: 0.024, sm: 0.004, r: 6 },
    { lw: 430, st: 3, dm: 0.006, sm: 0.0015, r: 3 },
    { lw: 860, st: 4, dm: 0.0015, sm: 0.0005, r: 2 },
  ];
  for (const L of levels) {
    const lw = Math.min(L.lw, SW), lh = Math.round(lw * SH / SW);
    const S = pages.map(p => getData(p, lw, lh, 0, 0, lw, lh));
    const y0 = Math.ceil(top * lh), y1 = Math.floor(bot * lh), st = L.st;
    const ms = [];
    if (L.dm) for (let m = best.m - L.dm; m <= best.m + L.dm + 1e-9; m += L.sm) ms.push(Math.max(1, m));
    else for (let m = 1; m <= 1.6001; m += 0.02) ms.push(m);
    let top1 = { n: Infinity }, total = 0;
    for (let y = y0; y < y1; y += st) for (let x = 0; x < lw; x += st) total++;
    for (let mi = 0; mi < ms.length; mi++) {
      const m = ms[mi], Dw = bw * m * lw, Dh = bh * m * lw, cw = Math.ceil(Dw), ch = Math.ceil(Dh);
      const Wd = getData(wall, cw, ch, 0, 0, Dw, Dh);
      let ox0 = lw - cw, ox1 = 0, oy0 = lh - ch, oy1 = 0;
      if (L.r) {
        const cx = Math.round(best.ox * lw), cy = Math.round(best.oy * lw);
        ox0 = Math.max(ox0, cx - L.r); ox1 = Math.min(0, cx + L.r); oy0 = Math.max(oy0, cy - L.r); oy1 = Math.min(0, cy + L.r);
      }
      for (let oy = oy0; oy <= oy1; oy++) for (let ox = ox0; ox <= ox1; ox++) {
        let n = 0;
        for (let y = y0; y < y1; y += st) {
          let wi = ((y - oy) * cw - ox) * 4, si = y * lw * 4;
          for (let x = 0; x < lw; x += st, wi += st * 4, si += st * 4) {
            const r = Wd[wi], g = Wd[wi + 1], b = Wd[wi + 2];
            // どれかのページで壁紙が見えていれば差は小さい。アイコンの所は差が大きいので、上限で打ち切る
            let d = 60;
            for (let k = 0; k < S.length && d > 6; k++) {
              const s = S[k], e = Math.abs(s[si] - r) + Math.abs(s[si + 1] - g) + Math.abs(s[si + 2] - b);
              if (e < d) d = e;
            }
            n += d;
          }
        }
        if (n < top1.n) top1 = { n, m, ox: ox / lw, oy: oy / lw };
      }
      if (mi % 4 === 3) await pause();
    }
    best = top1; ratio = 1 - top1.n / Math.max(1, total * 60);
    await pause();
  }
  if (ratio < 0.3) return null;
  return { x: best.ox * SW, y: best.oy * SW, w: bw * best.m * SW, h: bh * best.m * SW };
}

/* 下から見ていって、ページによって絵がちがう最後の行（＝いちばん下のアイコン名）を探す。
   そこより下（検索の所とドック）はどのページでも同じなので、動かさない */
function fixedBottom(Sm, mw, mh) {
  const P = Sm.filter(Boolean);
  if (P.length < 2) return 0;
  const xa = Math.floor(mw * 0.36), xb = Math.ceil(mw * 0.64);   // まん中は見ない（点の明るさがページでちがう機種があるため）
  for (let y = mh - 1; y >= 0; y--) {
    let n = 0;
    for (let x = 0; x < mw; x++) {
      if (x >= xa && x < xb) continue;
      const i = (y * mw + x) * 4, a = P[0];
      for (let k = 1; k < P.length; k++) {
        const b = P[k];
        if (Math.abs(a[i] - b[i]) > 24 || Math.abs(a[i + 1] - b[i + 1]) > 24 || Math.abs(a[i + 2] - b[i + 2]) > 24) { n++; break; }
      }
    }
    if (n >= 4) { const b = (y + 4) / mh; return b > 0.55 && b < 0.95 ? b : 0; }
  }
  return 0;
}
/* 動かさない範囲の中で、まん中にある「検索」の高さ（画面の高さに対する割合）を探す。見つからなければ 0 */
function findPill(S, Wm, rough, mw, mh, y1) {
  const hh = mh - y1;
  if (!S || hh < 12) return 0;
  let m = new Uint8Array(mw * hh);
  for (let y = y1; y < mh; y++) for (let x = 0; x < mw; x++) {
    const si = (y * mw + x) * 4, r = S[si], g = S[si + 1], b = S[si + 2], T = 12 + rough[y * mw + x] * 0.12;
    let best = 255;
    for (let dy = -2; dy <= 2 && best > T; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= mh) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= mw) continue;
        const wi = (yy * mw + xx) * 4, d = Math.max(Math.abs(r - Wm[wi]), Math.abs(g - Wm[wi + 1]), Math.abs(b - Wm[wi + 2]));
        if (d < best) best = d;
      }
    }
    if (best > T) m[(y - y1) * mw + x] = 1;
  }
  m = morph(morph(m, mw, hh, true), mw, hh, true);
  const seen = new Uint8Array(m.length), stack = new Int32Array(m.length), c = mw / 2;
  let bestN = 0, cy = 0;
  for (let s = 0; s < m.length; s++) {
    if (seen[s] || !m[s]) continue;
    let sp = 0, n = 0, x0 = mw, x1 = 0, ya = hh, yb = 0;
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const i = stack[--sp], x = i % mw, y = (i - x) / mw; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < ya) ya = y; if (y > yb) yb = y;
      if (x > 0 && !seen[i - 1] && m[i - 1]) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < mw - 1 && !seen[i + 1] && m[i + 1]) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (y > 0 && !seen[i - mw] && m[i - mw]) { seen[i - mw] = 1; stack[sp++] = i - mw; }
      if (y < hh - 1 && !seen[i + mw] && m[i + mw]) { seen[i + mw] = 1; stack[sp++] = i + mw; }
    }
    const w = x1 - x0 + 1, h = yb - ya + 1;
    if (x0 > c || x1 < c || Math.abs((x0 + x1) / 2 - c) > mw * 0.04) continue;
    if (w < mw * 0.05 || w > mw * 0.3 || h < mw * 0.015 || h > mw * 0.11 || n < mw * mw * 0.001) continue;
    if (n > bestN) { bestN = n; cy = (y1 + (ya + yb + 1) / 2) / mh; }
  }
  return cy;
}

/* 0/1 の絵をふくらませる・ちぢめる */
function morph(m, w, h, grow) {
  const o = new Uint8Array(m.length), a = grow ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = m[i];
    if (v !== a) {
      if ((x > 0 && m[i - 1] === a) || (x < w - 1 && m[i + 1] === a) || (y > 0 && m[i - w] === a) || (y < h - 1 && m[i + w] === a) ||
          (x > 0 && y > 0 && m[i - w - 1] === a) || (x < w - 1 && y > 0 && m[i - w + 1] === a) || (x > 0 && y < h - 1 && m[i + w - 1] === a) || (x < w - 1 && y < h - 1 && m[i + w + 1] === a)) v = a;
    }
    o[i] = v;
  }
  return o;
}
/* つながったかたまりごとに調べ、小さなゴミを消す（val=1）／アイコンの中の穴を埋める（val=0） */
function cleanBlobs(m, w, h, val, maxArea, keepBorder, core) {
  const seen = new Uint8Array(m.length), stack = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (seen[s] || m[s] !== val) continue;
    let sp = 0, n = 0, border = false, thick = !core; const list = [];
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i - x) / w; n++;
      list.push(i); if (core && core[i]) thick = true;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      if (x > 0 && !seen[i - 1] && m[i - 1] === val) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < w - 1 && !seen[i + 1] && m[i + 1] === val) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (y > 0 && !seen[i - w] && m[i - w] === val) { seen[i - w] = 1; stack[sp++] = i - w; }
      if (y < h - 1 && !seen[i + w] && m[i + w] === val) { seen[i + w] = 1; stack[sp++] = i + w; }
    }
    // 小さいもの、または細い線だけでできたもの（壁紙の輪郭のずれ）を取りのぞく
    if ((n <= maxArea || !thick) && !(keepBorder && border)) for (const i of list) m[i] = 1 - val;
  }
}
function maskCanvas(m, w, h) {
  const c = mkCanvas(w, h), g = c.getContext('2d'), id = g.createImageData(w, h);
  for (let i = 0; i < m.length; i++) id.data[i * 4 + 3] = m[i] ? 255 : 0;
  g.putImageData(id, 0, 0);
  return c;
}
async function buildLayers() {
  const srcs = [images.wall, images.home1, images.home2, images.home3];
  const [wall, ...pg] = await Promise.all(srcs.map(s => s ? loadImg(s).catch(() => null) : null));
  const first = pg.find(Boolean);
  if (!wall || !first) return null;
  let SW = first.naturalWidth, SH = first.naturalHeight;
  if (SW > 1290) { SH = Math.round(SH * 1290 / SW); SW = 1290; }
  // 小さくした絵で「壁紙と違うところ」を調べる
  const mw = Math.min(430, SW), mh = Math.round(mw * SH / SW), f = mw / SW;
  const Sm = pg.map(p => p && getData(p, mw, mh, 0, 0, mw, mh));
  // 時計の帯と、ドック・検索（ページの点）のあたりは動かさない。
  // 下の動かさない範囲は、3枚のスクショがぴったり同じになる所から自動で決める（決められないときは設定の値）
  const top = 0.062, bot = fixedBottom(Sm, mw, mh) || (cfg.dockFix ? 1 - cfg.dockPct / 100 : 1);
  const fit = await alignWall(wall, pg.filter(Boolean), SW, SH, top, bot);
  if (!fit) return null;
  const y0 = Math.ceil(top * mh), y1 = Math.floor(bot * mh);
  const Wm = getData(wall, mw, mh, fit.x * f, fit.y * f, fit.w * f, fit.h * f);
  // 壁紙の画像とスクショとで色味が少し違うことがあるので、そろえる
  const gain = [1, 1, 1], bias = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let n = 0, sw = 0, ss = 0, sww = 0, sws = 0;
    for (const S of Sm) {
      if (!S) continue;
      for (let i = y0 * mw * 4; i < y1 * mw * 4; i += 8) {
        if (Math.abs(S[i] - Wm[i]) + Math.abs(S[i + 1] - Wm[i + 1]) + Math.abs(S[i + 2] - Wm[i + 2]) >= 40) continue;
        const a = Wm[i + c], b = S[i + c]; n++; sw += a; ss += b; sww += a * a; sws += a * b;
      }
    }
    if (n > 50) {
      const den = n * sww - sw * sw;
      let a = den > n * n * 4 ? (n * sws - sw * ss) / den : 1;
      if (!(a > 0.6 && a < 1.5)) a = 1;
      gain[c] = a; bias[c] = (ss - a * sw) / n;
    }
  }
  const tune = d => { for (let i = 0; i < d.length; i += 4) { d[i] = d[i] * gain[0] + bias[0]; d[i + 1] = d[i + 1] * gain[1] + bias[1]; d[i + 2] = d[i + 2] * gain[2] + bias[2]; } };
  tune(Wm);
  // iPhoneは画面の上下で壁紙の明るさを少し変えることがあるので、行ごとの差もならす
  const rowB = new Float32Array(mh * 3), rowOk = new Uint8Array(mh);
  for (let y = y0; y < y1; y++) {
    let n = 0, s0 = 0, s1 = 0, s2 = 0;
    for (const S of Sm) {
      if (!S) continue;
      for (let i = y * mw * 4, e = i + mw * 4; i < e; i += 4) {
        const a = S[i] - Wm[i], b = S[i + 1] - Wm[i + 1], c = S[i + 2] - Wm[i + 2];
        if (Math.abs(a) + Math.abs(b) + Math.abs(c) < 40) { n++; s0 += a; s1 += b; s2 += c; }
      }
    }
    if (n >= 16) { rowOk[y] = 1; rowB[y * 3] = s0 / n; rowB[y * 3 + 1] = s1 / n; rowB[y * 3 + 2] = s2 / n; }
  }
  let last = -1;
  for (let y = 0; y < mh; y++) { if (rowOk[y]) last = y; else if (last >= 0) for (let c = 0; c < 3; c++) rowB[y * 3 + c] = rowB[last * 3 + c]; }
  last = -1;
  for (let y = mh - 1; y >= 0; y--) { if (rowOk[y]) last = y; else if (last >= 0 && y < y0) for (let c = 0; c < 3; c++) rowB[y * 3 + c] = rowB[last * 3 + c]; }
  const rowS = new Float32Array(mh * 3);
  for (let y = 0; y < mh; y++) for (let c = 0; c < 3; c++) {
    let n = 0, v = 0;
    for (let k = Math.max(0, y - 3); k <= Math.min(mh - 1, y + 3); k++) { v += rowB[k * 3 + c]; n++; }
    rowS[y * 3 + c] = v / n;
  }
  const tuneRows = (d, w, h) => {
    for (let y = 0; y < h; y++) {
      const r = Math.min(mh - 1, Math.floor(y * mh / h)) * 3, b0 = rowS[r], b1 = rowS[r + 1], b2 = rowS[r + 2];
      for (let i = y * w * 4, e = i + w * 4; i < e; i += 4) { d[i] += b0; d[i + 1] += b1; d[i + 2] += b2; }
    }
  };
  tuneRows(Wm, mw, mh);
  await pause();

  // 壁紙の絵がらが細かい所（輪郭線など）は、わずかなずれでも差が大きく出るので、判定をゆるくする
  const rough = new Uint8Array(mw * mh);
  for (let y = y0; y < mh; y++) for (let x = 0; x < mw; x++) {
    let lo0 = 255, hi0 = 0, lo1 = 255, hi1 = 0, lo2 = 255, hi2 = 0;
    for (let yy = Math.max(0, y - 2); yy <= Math.min(mh - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(mw - 1, x + 2); xx++) {
      const i = (yy * mw + xx) * 4, a = Wm[i], b = Wm[i + 1], c = Wm[i + 2];
      if (a < lo0) lo0 = a; if (a > hi0) hi0 = a; if (b < lo1) lo1 = b; if (b > hi1) hi1 = b; if (c < lo2) lo2 = c; if (c > hi2) hi2 = c;
    }
    rough[y * mw + x] = Math.max(hi0 - lo0, hi1 - lo1, hi2 - lo2);
  }
  await pause();
  const T0 = 12, masks = [], dists = [];
  for (const S of Sm) {
    if (!S) { masks.push(null); dists.push(null); continue; }
    let m = new Uint8Array(mw * mh); const D = new Uint8Array(mw * mh);
    for (let y = y0; y < y1; y++) for (let x = 0; x < mw; x++) {
      const si = (y * mw + x) * 4, r = S[si], g = S[si + 1], b = S[si + 2];
      const T = T0 + rough[y * mw + x] * 0.12;
      let bestD = 255;
      // 位置合わせのわずかなずれを見のがすため、壁紙は少しずらした所とも比べる
      for (let dy = -2; dy <= 2 && bestD > T; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= mh) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= mw) continue;
          const wi = (yy * mw + xx) * 4;
          const d = Math.max(Math.abs(r - Wm[wi]), Math.abs(g - Wm[wi + 1]), Math.abs(b - Wm[wi + 2]));
          if (d < bestD) bestD = d;
        }
      }
      D[y * mw + x] = bestD;
      if (bestD > T) m[y * mw + x] = 1;
    }
    m = morph(morph(m, mw, mh, true), mw, mh, true);
    m = morph(m, mw, mh, false);
    cleanBlobs(m, mw, mh, 1, 14, false, morph(morph(m, mw, mh, false), mw, mh, false));   // ゴミを消す
    cleanBlobs(m, mw, mh, 0, Math.round(mw * mh * 0.03), true);                            // アイコンの中の穴を埋める
    for (let i = 0; i < y0 * mw; i++) m[i] = 0;
    for (let i = y1 * mw; i < m.length; i++) m[i] = 0;
    masks.push(m); dists.push(D);
    await pause();
  }

  // 止まっている絵：壁紙の上に、各ページの「アイコンのないところ」を重ねる。
  // 同じ場所が複数のページで空いていれば、いちばん壁紙に近いページの絵を使う
  const wide = masks.map(m => m && morph(morph(m, mw, mh, true), mw, mh, true));
  const own = masks.map(m => m && new Uint8Array(mw * mh));
  const firstK = pg.findIndex(Boolean);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const i = y * mw + x;
    if (y < y0 || y >= y1) { own[firstK][i] = 1; continue; }
    let bk = -1, bd = 999;
    for (let k = 0; k < 3; k++) if (wide[k] && !wide[k][i] && dists[k][i] < bd) { bd = dists[k][i]; bk = k; }
    if (bk >= 0) own[bk][i] = 1;
  }
  const plate = mkCanvas(SW, SH), pg2 = plate.getContext('2d', { willReadFrequently: true });
  pg2.drawImage(wall, fit.x, fit.y, fit.w, fit.h);
  const id = pg2.getImageData(0, 0, SW, SH); tune(id.data); tuneRows(id.data, SW, SH); pg2.putImageData(id, 0, 0);
  const tmp = mkCanvas(SW, SH), tg = tmp.getContext('2d');
  const icons = [null, null, null];
  const cut = (k, m) => {
    const mc = maskCanvas(m, mw, mh);
    tg.globalCompositeOperation = 'source-over'; tg.clearRect(0, 0, SW, SH);
    tg.drawImage(pg[k], 0, 0, SW, SH);
    tg.globalCompositeOperation = 'destination-in'; tg.drawImage(mc, 0, 0, SW, SH);
  };
  for (let k = 0; k < 3; k++) {
    if (!pg[k]) continue;
    cut(k, own[k]); pg2.drawImage(tmp, 0, 0);
    await pause();
  }
  for (let k = 0; k < 3; k++) {
    if (!pg[k]) continue;
    cut(k, masks[k]);
    icons[k] = tmp.toDataURL('image/png');
    await pause();
  }
  // 「検索」の文字を消した絵を作っておく（スワイプ中はここに点を出す）
  let dots = null;
  const pcy = findPill(Sm[firstK], Wm, rough, mw, mh, y1);
  if (pcy) {
    const bw = Math.round(SW * 0.112), bh = Math.round(SW * 0.036);
    const bx = Math.round(SW / 2 - bw / 2), by = Math.round(pcy * SH - bh / 2);
    if (by > 4 && by + bh < SH - 4) {
      const d = pg2.getImageData(bx, by - 2, bw, bh + 4), a = d.data, hh = bh + 4;
      for (let x = 0; x < bw; x++) {
        const t = x * 4, b = ((hh - 1) * bw + x) * 4;
        for (let y = 1; y < hh - 1; y++) {
          const u = y / (hh - 1), i = (y * bw + x) * 4;
          for (let c = 0; c < 3; c++) a[i + c] = a[t + c] * (1 - u) + a[b + c] * u;
        }
      }
      const pc = mkCanvas(bw, hh); pc.getContext('2d').putImageData(d, 0, 0);
      dots = { x: bx / SW, y: (by - 2) / SH, w: bw / SW, h: hh / SH, img: pc.toDataURL('image/png') };
    }
  }
  const out = { plate: plate.toDataURL('image/jpeg', 0.93), icons, dots };
  plate.width = plate.height = tmp.width = tmp.height = 0;
  return out;
}
let layJob = 0;
async function syncLayers(quiet) {
  const sig = layerSig(), job = ++layJob;
  if (!images.wall) {
    if (layers) { layers = null; idb.del('layers').catch(() => {}); applyImages(); }
    return;
  }
  if ((layers && layers.sig === sig) || !(images.home1 || images.home2 || images.home3)) { applyImages(); return; }
  if (!quiet) toast('アイコンを切り抜いています…', 120000);
  let res = null;
  try { res = await buildLayers(); } catch (e) { console.error(e); }
  if (job !== layJob) return;
  if (!res) {
    layers = null; applyImages();
    toast('壁紙がスクショと合いませんでした。<br>ホーム画面と同じ壁紙の画像を選んでください', 4500);
    return;
  }
  layers = Object.assign({ sig }, res);
  applyImages();
  try { await idb.set('layers', layers); } catch (e) {}
  if (!quiet) toast('アイコンを切り抜きました');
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
const DECK_X = 0.67, PILE_X = 0.33;   // 左の空きと右の空きが同じになる位置（足して1）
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
  $('#peek').textContent = '';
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
function deal(m) { mode = m; $('#redeal').classList.toggle('force', m === 2); newDeck(m === 2 ? card2() : target1); }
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
  if (press) return;
  if (!inCorner(p)) { if (onDeck(p)) flip(); return; }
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
    if (!d.moved) { if (!cancelled && onDeck({ x: d.x, y: d.y })) flip(); return; }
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
  $('#fSec').value = cfg.sec; $('#fRot').value = cfg.rotateDir;
  refreshThumbs();
  home.style.display = 'none'; stage.L.el.hidden = true; s.hidden = false; s.scrollTop = 0;
}
function refreshThumbs() {
  $$('#settings .shot').forEach(el => { if (!el.querySelector('.thumb')) return; el.querySelector('.thumb').style.backgroundImage = images[el.dataset.key] ? `url("${images[el.dataset.key]}")` : ''; });
}
function initSettings() {
  $('#fSuit2').innerHTML = Object.keys(SUITS).map(k => `<option value="${k}">${SUITS[k].sym} ${SUITS[k].name}</option>`).join('');
  $('#fRank2').innerHTML = [...RANKS, 'JOKER'].map(r => `<option value="${r}">${r}</option>`).join('');
  $('#ver').textContent = 'どこでもトランプ v' + VERSION;
  const num = (id, key, lo, hi) => $(id).addEventListener('change', e => {
    let v = parseFloat(e.target.value); if (isNaN(v)) v = cfg[key];
    cfg[key] = Math.min(hi, Math.max(lo, v)); e.target.value = cfg[key]; saveCfg(); layout();
    if (key === 'dockPct') syncLayers();
  });
  num('#fSec', 'sec', 1, 60); num('#fStop', 'revealSec', 0.15, 0.8);
  const chk = (id, key) => $(id).addEventListener('change', e => { cfg[key] = e.target.checked; saveCfg(); layout(); if (key === 'dockFix') syncLayers(); });
  const sel = (id, key) => $(id).addEventListener('change', e => { cfg[key] = e.target.value; saveCfg(); layout(); });
  sel('#fSuit2', 'suit2'); sel('#fRank2', 'rank2'); sel('#fRot', 'rotateDir');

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
        if (key !== 'tableBg') syncLayers();
      };
      rd.readAsDataURL(f);
    });
    el.querySelector('.del').addEventListener('click', async () => {
      images[key] = null; try { await idb.del(key); } catch (err) {}
      applyImages(); refreshThumbs();
      if (key !== 'tableBg') syncLayers();
    });
  });
  $$('#settings [data-edit]').forEach(b => b.addEventListener('click', () => openEditor(b.dataset.edit)));
  $('#btnClose').addEventListener('click', closeSettings);
  $('#btnTable').addEventListener('click', () => { deal(1); showTable(); });
  $('#btnHome').addEventListener('click', showHome);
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
  layers = await idb.get('layers') || null;
  applyImages();
  syncLayers(true);   // 保存してある切り抜きが今の画像と合わなければ作り直す
  // カード画像を先読み
  preloadCourts();
  if (!images.home1 && !images.home2 && !images.home3) {
    // 初回：偽ホーム未登録ならトランプ画面から始める
    target1 = targetCard(); deal(1); showTable();
    toast('左上・右上・左下の隅を2秒長押しで設定を開けます', 3500);
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
