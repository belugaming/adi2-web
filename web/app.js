'use strict';
// ADI-2 Remote 网页版。协议参数说明见 ref/miditable_261030.tsv。

// ---------- 选项表（ADI-2 DAC） ----------
const OPT = {
  source: ['Auto', 'SPDIF coax', 'Optical', 'USB', 'USB (Rec coax)', 'USB (Rec opt.)'],
  refLine: ['-5 dBu', '+1 dBu', '+7 dBu', '+13 dBu'],
  refPhones: ['Lo-Power', 'Hi-Power'],
  mono: ['OFF', 'ON', 'to Left'],
  filter: ['SD Sharp', 'SD Slow', 'Sharp', 'Slow', 'NOS', 'SD LD'],
  deemph: ['AUTO', 'ON', 'OFF'],
  loopback: ['OFF', 'pre FX', 'post FX', 'post -6dB'],
  dcprot: ['OFF', 'ON', 'Filter'],
  b1type: ['Peak', 'Low Shelf', 'Hi Pass', 'Hi Cut'],
  b5type: ['Peak', 'High Shelf', 'Hi Cut'],
  muteLine: ['OFF', 'vs. Phones', 'Toggle Ph/Line', 'Toggle plugged'],
  standby: ['OFF', '30min', '1h', '2h', '4h'],
  dsdFilter: ['50 kHz', '150 kHz'],
  clock: ['Auto', 'INT', 'SPDIF c', 'Optical'],
  srate: ['44.1k', '48k', '88.2k', '96k', '176.4k', '192k', '352.8k', '384k', '705.6k', '768k'],
  remap: ['OFF', 'ON', 'IR-Remote'],
  keys: ['Default', 'Setup 1', 'Setup 2', 'Setup 3', 'Setup 4', 'Setup 5', 'Setup 6', 'Setup 7', 'Setup 8', 'Setup 9',
    'Mono', 'Mono to L', 'Mute', 'Loudness', 'EQ enable', 'B/T enable', 'EQ+B/T+Ld', 'Toggle Ph/Line', 'Polarity', 'AutoDark',
    'Dim', 'Toggle View', 'Crossfeed 1', 'Crossfeed 2', 'Crossfeed 3', 'Crossfeed 4', 'Crossfeed 5', 'DA SD Sharp', 'DA SD Slow', 'DA Sharp',
    'DA Slow', 'DA NOS', 'DA SD LD', 'EQ Preset 1', 'EQ Preset 2', 'EQ Preset 3', 'EQ Preset 4', 'EQ Preset 5', 'EQ Preset 6', 'EQ Preset 7',
    'EQ Preset 8', 'EQ Preset 9'],
  lockUI: ['OFF', 'Remote', 'Keys', 'Keys+Rem.'],
  dispMode: ['Default', 'Dark'],
  meterColor: ['Green', 'Cyan', 'Amber', 'Monochrom', 'Red', 'Orange'],
  horMeter: ['Post-FX', 'Pre-FX', 'Dual', 'Post-FX dBu'],
  inSR: ['32k', '44.1k', '48k', 'n.d.', '64k', '88.2k', '96k', 'n.d.', '128k', '176.4k', '192k', 'n.d.', '256k', '352.8k', '384k', 'n.d.'],
};
const OUTS = { 3: { name: 'LINE OUT', short: 'Line', color: 'var(--line)' }, 6: { name: 'PHONES', short: 'Phones', color: 'var(--phones)' }, 9: { name: 'IEM', short: 'IEM', color: 'var(--iem)' } };
const BAND_COLORS = ['#ef6b6b', '#e8c75a', '#9fd38a', '#6cc4c4', '#6f82f0'];
const BT_COLOR = '#cfae84';
// EQ 参数默认值（索引 → 原始值），来自 RME 协议表
const EQ_DEF = { 2: 0, 3: 1, 4: 0, 5: 100, 6: 10, 7: 0, 8: 500, 9: 10, 10: 0, 11: 1000, 12: 10, 13: 0, 14: 5000, 15: 10, 16: 1, 17: 0, 18: 10000, 19: 10, 20: 1, 21: 0, 22: 85, 23: 9, 24: 0, 25: 6500, 26: 7, 27: 0 };
const EQ_IDX = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26];

// ---------- 状态 ----------
const S = {
  conn: 'disconnected', name: '', p: {}, eqNames: Array(20).fill(''), setupNames: Array(9).fill(''),
  presets: {}, status: null, settings: { recall: {}, max: {}, link: {} },
};
const UI = {
  page: localStorage.getItem('adi2.page') || '3',
  side: { 3: 'L', 6: 'L', 9: 'L' }, // Dual EQ 时编辑哪一边
  presetSel: 1, presetMod: {}, presetEdit: null, presetSide: 'L', clip: null,
  includeBT: true, listen: null, setupMode: null,
};
const k = (a, i) => a + '.' + i;
const P = (a, i, d) => { const v = S.p[k(a, i)]; return v === undefined ? d : v; };

// ---------- WebSocket ----------
let ws, wsTimer;
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onmessage = ev => onMsg(JSON.parse(ev.data));
  ws.onopen = () => { S.anaSub = false; render(); };
  ws.onclose = () => { S.conn = 'disconnected'; S.name = S.name || 'ADI-2'; render(); clearTimeout(wsTimer); wsTimer = setTimeout(connect, 1500); };
}
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function setP(list) { // list: [[addr, idx, val], ...]
  for (const [a, i, v] of list) if (!(a === 12 && i === 63)) S.p[k(a, i)] = v;
  send({ t: 'set', p: list });
  render();
}
function onMsg(m) {
  switch (m.t) {
    case 'full':
      S.conn = m.conn; S.name = m.name; S.p = m.p || {}; S.status = m.status;
      S.eqNames = m.eqNames; S.setupNames = m.setupNames;
      S.presets = {};
      for (const n in m.presets || {}) S.presets[n] = m.presets[n];
      if (m.settings) S.settings = m.settings;
      break;
    case 'conn': S.conn = m.conn; if (m.name) S.name = m.name; break;
    case 'params': Object.assign(S.p, m.p); onParamsFromDevice(m.p); break;
    case 'name': (m.kind === 'eq' ? S.eqNames : S.setupNames)[m.n - 1] = m.s; break;
    case 'status': S.status = m.b; autoSwitchPage(); break;
    case 'preset': S.presets[m.n] = { empty: m.empty, p: m.p }; if (UI.page === 'presets' && UI.presetSel === m.n && !UI.presetMod[m.n]) UI.presetEdit = null; break;
    case 'settings': S.settings = m.settings; break;
    case 'ana': anaFrame(m); return;
  }
  render();
}

// ---------- 状态解码 ----------
function status() {
  const b = S.status; if (!b || b.length < 9) return null;
  const io1 = b[1] | b[2] << 7 | b[3] << 14 | b[4] << 21;
  const io2 = b[5] | b[6] << 7 | b[7] << 14 | b[8] << 21;
  const bit = (w, n) => (w >> n) & 1;
  return {
    activeOut: b[0] & 3, rev: (b[0] >> 2) & 3,
    aesLock: bit(io1, 0), spdifLock: bit(io1, 1), aesSync: bit(io1, 2), spdifSync: bit(io1, 3), spdifOpt: bit(io1, 4),
    clock: (io1 >> 6) & 3, aesSR: (io1 >> 8) & 15, spdifSR: (io1 >> 12) & 15, intSR: (io1 >> 16) & 31,
    ph1Plug: bit(io1, 21), ocPh1: bit(io1, 25), ocPh2: bit(io1, 26),
    highLoad: bit(io2, 0) | bit(io2, 1), dsdUSB: bit(io2, 2), dsdLine: bit(io2, 3), dsdPh: bit(io2, 4), dsdSPDIF: bit(io2, 7),
    spdif24: bit(io2, 9), spdifPro: bit(io2, 11), spdifEmph: bit(io2, 13), spdifNonAudio: bit(io2, 17),
    dcErr: bit(io2, 18) | bit(io2, 19), powerFail: bit(io2, 24),
    mode: b[9] & 7,
  };
}
// 状态里的活动输出 0/1/2 → 输出地址
function activeOutAddr() { const st = status(); if (!st) return null; return [3, 6, 9][st.activeOut] || 3; }
let lastActive = null;
function autoSwitchPage() {
  const a = activeOutAddr();
  if (a && a !== lastActive) {
    if (lastActive !== null && S.settings.switchPage && OUTS[UI.page]) { UI.page = String(a); }
    lastActive = a;
  }
}


// ---------- 小工具 ----------
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [a, v] of Object.entries(attrs)) {
    if (a === 'class') e.className = v; else if (a === 'style') e.style.cssText = v;
    else if (a.startsWith('on')) e.addEventListener(a.slice(2), v); else if (v !== false && v != null) e.setAttribute(a, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const binds = []; // 每次 render 调用的更新函数
function bind(fn) { binds.push(fn); fn(); }
function toast(t) { const d = h('div', { class: 'toast' }, t); document.body.append(d); setTimeout(() => d.remove(), 2400); }
const fmt1 = v => v.toFixed(1);
const fmtF = v => v >= 10000 ? (v / 1000).toFixed(1) + 'k' : String(v);
const mobile = () => matchMedia('(max-width: 760px)').matches;
const KS = () => mobile() ? 32 : 36; // 小旋钮尺寸

function select(opts, get, set, { dis, width } = {}) {
  const s = h('select', { class: 'field', style: width ? `min-width:${width}px` : '' });
  const fill = o => s.replaceChildren(...o.map((t, i) => h('option', { value: i }, t)));
  let last = null;
  bind(() => {
    const o = typeof opts === 'function' ? opts() : opts;
    const sig = o.join('\u0001'); if (sig !== last) { fill(o); last = sig; }
    if (document.activeElement !== s) s.value = get();
    s.disabled = dis ? dis() : false;
  });
  s.onchange = () => set(+s.value);
  return s;
}
function sw(get, set, cls = '') {
  const e = h('div', { class: 'sw ' + cls, role: 'switch' });
  e.onclick = () => set(get() ? 0 : 1);
  bind(() => e.classList.toggle('on', !!get()));
  return e;
}
function tbtn(label, get, set, cls = '') {
  const e = h('button', { class: 'btn ' + cls }, label);
  e.onclick = () => set(get() ? 0 : 1);
  bind(() => e.classList.toggle('on', !!get()));
  return e;
}
const labeled = (label, el) => h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', { class: 'lbl' }, label), el);

// 旋钮：上下拖 / 滚轮 / 双击回默认 / 右键或长按输入数值
function knob({ label, get, set, min, max, step = 1, def, fmt = String, color = '#9fd38a', size, log = false, dis, parse, noValue, track }) {
  size = size || KS();
  const NS = 'http://www.w3.org/2000/svg', r = size / 2;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', size + 8); svg.setAttribute('height', size + 8);
  svg.setAttribute('viewBox', `-4 -4 ${size + 8} ${size + 8}`);
  const mk = (tag, at) => { const e = document.createElementNS(NS, tag); for (const a in at) e.setAttribute(a, at[a]); svg.append(e); return e; };
  const arcR = r + 1.5;
  const arc = (p0, p1) => {
    const a0 = (-135 + 270 * p0) * Math.PI / 180, a1 = (-135 + 270 * p1) * Math.PI / 180;
    const x0 = r + arcR * Math.sin(a0), y0 = r - arcR * Math.cos(a0), x1 = r + arcR * Math.sin(a1), y1 = r - arcR * Math.cos(a1);
    return `M${x0} ${y0} A${arcR} ${arcR} 0 ${(a1 - a0) > Math.PI ? 1 : 0} 1 ${x1} ${y1}`;
  };
  mk('path', { d: arc(0, 1), fill: 'none', stroke: '#2c3036', 'stroke-width': track ? 4 : 2.5, 'stroke-linecap': 'round' });
  const val = mk('path', { fill: 'none', stroke: color, 'stroke-width': track ? 4 : 2.5, 'stroke-linecap': 'round' });
  mk('circle', { cx: r, cy: r, r: r - 4, fill: '#0c0d0f', stroke: '#2a2d33', 'stroke-width': 1 });
  const dot = mk('circle', { r: track ? Math.max(4, size / 28) : Math.max(2, size / 16), fill: color });
  const vEl = noValue ? null : h('div', { class: 'kv' });
  const el = h('div', { class: 'knob' }, label != null ? h('div', { class: 'kl' }, label) : null, svg, vEl);
  const toPos = v => log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min);
  const fromPos = p => { p = Math.min(1, Math.max(0, p)); let v = log ? min * Math.pow(max / min, p) : min + p * (max - min); v = Math.round(v / step) * step; return Math.min(max, Math.max(min, v)); };
  const isDis = () => dis ? dis() : false;
  // 有中点的参数（增益、宽度、平衡）从中间往两边画
  const center = min < 0 && max > 0 && !log ? toPos(0) : 0;
  bind(() => {
    const v = get(); const p = Math.min(1, Math.max(0, toPos(v)));
    const a = (-135 + 270 * p) * Math.PI / 180, rr = r - Math.max(9, size / 4.2);
    dot.setAttribute('cx', r + rr * Math.sin(a)); dot.setAttribute('cy', r - rr * Math.cos(a));
    const p0 = Math.min(center, p), p1 = Math.max(center, p);
    val.setAttribute('d', p1 - p0 > 0.002 ? arc(p0, p1) : '');
    if (vEl) vEl.textContent = fmt(v);
    el.classList.toggle('dis', isDis());
  });
  let drag = null, lp = null;
  el.addEventListener('pointerdown', e => {
    if (isDis() || e.button === 2) return;
    el.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, x: e.clientX, p: toPos(get()), moved: false };
    lp = setTimeout(() => { if (drag && !drag.moved) { drag = null; askValue(); } }, 650);
  });
  el.addEventListener('pointermove', e => {
    if (!drag) return;
    const d = (drag.y - e.clientY) + (e.clientX - drag.x) * 0.3;
    if (Math.abs(d) > 4) { drag.moved = true; clearTimeout(lp); }
    if (!drag.moved) return;
    const v = fromPos(drag.p + d / (e.shiftKey ? 900 : 240));
    if (v !== get()) set(v);
  });
  const end = () => { drag = null; clearTimeout(lp); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  let enterT = 0;
  el.addEventListener('pointerenter', () => { enterT = performance.now(); });
  el.addEventListener('wheel', e => {
    if (isDis() || S.settings.disableWheel) return;
    // 页面正在滚动时划过旋钮不改值：刚进入旋钮 350ms 内、或页面 350ms 内滚动过，都让给页面滚动
    const now = performance.now();
    if (now - enterT < 350 || now - lastPageScroll < 350) return;
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    let v = get();
    v = log ? fromPos(toPos(v) + dir / 150) : Math.min(max, Math.max(min, v + dir * step));
    if (v !== get()) set(v);
  }, { passive: false });
  el.addEventListener('dblclick', () => { if (!isDis() && def !== undefined) set(def); });
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!isDis()) askValue(); });
  function askValue() {
    const s = prompt((label || '数值'), fmt(get()));
    if (s == null) return;
    const v = parse ? parse(s) : parseFloat(s);
    if (isNaN(v)) return;
    set(Math.min(max, Math.max(min, Math.round(v / step) * step)));
  }
  return el;
}
let lastPageScroll = 0;
addEventListener('scroll', () => { lastPageScroll = performance.now(); }, { passive: true });
const parseHz = s => /k$/i.test(s.trim()) ? parseFloat(s) * 1000 : parseFloat(s);

// 按住连续触发（音量 -/+）
function holdBtn(label, fn) {
  const b = h('button', { class: 'stepbtn' }, label);
  let t1, t2;
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  b.addEventListener('pointerdown', e => { e.preventDefault(); fn(); t1 = setTimeout(() => { t2 = setInterval(fn, 90); }, 380); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, stop));
  return b;
}
function biquad(type, f, g, q, fs = 48000) {
  const A = Math.pow(10, g / 40), w0 = 2 * Math.PI * f / fs, cs = Math.cos(w0), sn = Math.sin(w0), al = sn / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'peak': b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; break;
    case 'low': { const s = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) - (A - 1) * cs + s); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - s); a0 = (A + 1) + (A - 1) * cs + s; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - s; break; }
    case 'high': { const s = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) + (A - 1) * cs + s); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - s); a0 = (A + 1) - (A - 1) * cs + s; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - s; break; }
    case 'hp': b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
    case 'lp': b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function magDB(c, f, fs = 48000) {
  const w = 2 * Math.PI * f / fs, cw = Math.cos(w), sw = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = c[0] + c[1] * cw + c[2] * c2, ni = -(c[1] * sw + c[2] * s2);
  const dr = 1 + c[3] * cw + c[4] * c2, di = -(c[3] * sw + c[4] * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}
// eq: 取 (idx) → 原始值 的函数，返回 [{coef, color, f}] 列表
function eqFilters(eq, withEQ, withBT) {
  const L = [];
  if (withEQ) {
    const t1 = eq(3), t5 = eq(16);
    const bands = [
      [[ 'peak', 'low', 'hp', 'lp'][t1] || 'peak', eq(5), eq(4) / 2, eq(6) / 10],
      ['peak', eq(8), eq(7) / 2, eq(9) / 10],
      ['peak', eq(11), eq(10) / 2, eq(12) / 10],
      ['peak', eq(14), eq(13) / 2, eq(15) / 10],
      [['peak', 'high', 'lp'][t5] || 'peak', eq(18), eq(17) / 2, eq(19) / 10],
    ];
    bands.forEach(([t, f, g, q], i) => L.push({ c: biquad(t, f, g, q), color: BAND_COLORS[i], f, t }));
  }
  if (withBT) {
    L.push({ c: biquad('low', eq(22), eq(21) / 2, eq(23) / 10), color: BT_COLOR, f: eq(22), t: 'low' });
    L.push({ c: biquad('high', eq(25), eq(24) / 2, eq(26) / 10), color: BT_COLOR, f: eq(25), t: 'high' });
  }
  return L;
}
function drawEQ(cv, curves) { // curves: [{eq, withEQ, withBT, alpha}]
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const fMin = 8, fMax = 24000, x = f => 26 + (W - 30) * Math.log(f / fMin) / Math.log(fMax / fMin);
  const y = db => H / 2 - db * (H - 24) / 2 / 13;
  g.strokeStyle = '#2c2c2c'; g.lineWidth = 1; g.fillStyle = '#9a9a9a'; g.font = '10px -apple-system, sans-serif';
  for (const d of [10, 100, 1000, 10000]) for (let m = 1; m < 10; m++) { const f = d * m; if (f > fMax) break; g.strokeStyle = m === 1 ? '#555' : '#2a2a2a'; g.beginPath(); g.moveTo(x(f) + .5, 4); g.lineTo(x(f) + .5, H - 12); g.stroke(); }
  [[10, '10'], [100, '100'], [1000, '1k'], [10000, '10k']].forEach(([f, t]) => g.fillText(t, x(f) + 3, H - 2));
  for (const db of [10, 5, 0, -5, -10]) { g.strokeStyle = db === 0 ? '#555' : '#2a2a2a'; g.beginPath(); g.moveTo(24, y(db) + .5); g.lineTo(W, y(db) + .5); g.stroke(); g.fillText((db > 0 ? '+' : '') + db, 2, y(db) + 3); }
  for (const cu of curves) {
    const fl = eqFilters(cu.eq, cu.withEQ, cu.withBT);
    g.globalAlpha = cu.alpha ?? 1; g.lineWidth = 2;
    let prev = null;
    for (let px = 26; px <= W; px += 2) {
      const f = fMin * Math.pow(fMax / fMin, (px - 26) / (W - 30));
      let tot = 0, best = null, bestV = 0.05;
      for (const fi of fl) { const v = magDB(fi.c, f); tot += v; if (Math.abs(v) > bestV) { bestV = Math.abs(v); best = fi; } }
      if (!best) { // 没有明显作用的频段时，按离哪段最近着色
        let dmin = 1e9; for (const fi of fl) { if (fi.color === BT_COLOR) continue; const d = Math.abs(Math.log(f / fi.f)); if (d < dmin) { dmin = d; best = fi; } }
      }
      const py = y(Math.max(-13, Math.min(13, tot)));
      if (prev) { g.strokeStyle = cu.color || (best ? best.color : '#5b6ee6'); g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(px, py); g.stroke(); }
      prev = [px, py];
    }
    g.globalAlpha = 1;
  }
}

// ---------- 音量（Recall/Link/上限/限速）----------
let riseTimer = null, riseTarget = {};
function setVolume(out, v) {
  out = +out;
  const max = S.settings.max?.[out] ?? 60;
  v = Math.max(-1145, Math.min(max, Math.round(v)));
  const cur = P(out, 12, -300);
  const delta = v - cur;
  const targets = [[out, v]];
  if (S.settings.link?.[out]) for (const o of [3, 6, 9]) if (o !== out && S.settings.link?.[o]) {
    const m2 = S.settings.max?.[o] ?? 60;
    targets.push([o, Math.max(-1145, Math.min(m2, P(o, 12, -300) + delta))]);
  }
  if (S.settings.limitRise && delta > 0) { // 每 100ms 最多升 0.6 dB
    for (const [o, t] of targets) riseTarget[o] = t;
    if (!riseTimer) riseTimer = setInterval(() => {
      const list = [];
      for (const o in riseTarget) {
        const c = P(o, 12, -300), t = riseTarget[o];
        const n = t > c ? Math.min(t, c + 6) : t;
        list.push([+o, 12, n]);
        if (n === t) delete riseTarget[o];
      }
      if (list.length) setP(list);
      if (!Object.keys(riseTarget).length) { clearInterval(riseTimer); riseTimer = null; }
    }, 100);
    return;
  }
  for (const [o] of targets) delete riseTarget[o];
  setP(targets.map(([o, t]) => [o, 12, t]));
}
// 设备端（旋钮）改音量时，Link 的其它输出跟着动
function onParamsFromDevice(p) {
  for (const o of [3, 6, 9]) {
    const key = k(o, 12);
    if (!(key in p) || !S.settings.link?.[o]) continue;
    const prev = lastVol[o]; if (prev === undefined) continue;
    const delta = p[key] - prev;
    if (!delta) continue;
    const list = [];
    for (const o2 of [3, 6, 9]) if (o2 !== o && S.settings.link?.[o2]) list.push([o2, 12, Math.max(-1145, Math.min(S.settings.max?.[o2] ?? 60, P(o2, 12, -300) + delta))]);
    if (list.length) setP(list);
  }
  for (const o of [3, 6, 9]) lastVol[o] = P(o, 12);
}
const lastVol = {};


// ---------- EQ 区块（通道页和预设页共用）----------
function eqGetter(out, side) {
  const a = out + (side === 'R' ? 2 : 1);
  return i => { const v = S.p[k(a, i)]; return v === undefined ? EQ_DEF[i] : v; };
}
function eqBlock({ getEq, setEq, sideGet, sideSet, dualGet, dualSet, withEQ, withBT, opts }) {
  const cv = h('canvas', { class: 'eqgraph' });
  const draw = () => {
    const side = sideGet(), dual = dualGet(), curves = [];
    if (dual) curves.push({ eq: getEq(side === 'L' ? 'R' : 'L'), withEQ: withEQ(), withBT: withBT(), alpha: .35, color: '#777' });
    curves.push({ eq: getEq(side), withEQ: withEQ(), withBT: withBT() });
    drawEQ(cv, curves);
  };
  bind(() => requestAnimationFrame(draw));
  const eq = i => getEq(sideGet())(i), set = (i, v) => setEq(sideGet(), i, v);
  const btEq = i => getEq('L')(i), btSet = (i, v) => setEq('L', i, v); // Bass/Treble 只在左声道地址
  const gainK = (g, s, col) => knob({ get: g, set: s, min: -24, max: 24, def: 0, fmt: v => fmt1(v / 2), color: col, parse: x => parseFloat(x) * 2 });
  const bandCol = (n, col, gi, fi, qi, fmin, qmax) => h('div', { class: 'eqcol' },
    h('div', { class: 'hd', style: `color:${col}` }, String(n)),
    gainK(() => eq(gi), v => set(gi, v), col),
    knob({ get: () => eq(fi), set: v => set(fi, v), min: fmin, max: 20000, def: EQ_DEF[fi], fmt: fmtF, color: col, log: true, parse: parseHz }),
    knob({ get: () => eq(qi), set: v => set(qi, v), min: 5, max: qmax, def: 10, fmt: v => (v / 10).toFixed(1), color: col, parse: x => parseFloat(x) * 10 }));
  const btCol = (name, gi, fi, qi, fmin, fmax, cls) => h('div', { class: 'eqcol bt ' + cls },
    h('div', { class: 'hd', style: `color:${BT_COLOR}` }, name),
    gainK(() => btEq(gi), v => btSet(gi, v), BT_COLOR),
    knob({ get: () => btEq(fi), set: v => btSet(fi, v), min: fmin, max: fmax, def: EQ_DEF[fi], color: BT_COLOR, log: true, parse: parseHz }),
    knob({ get: () => btEq(qi), set: v => btSet(qi, v), min: 5, max: 15, def: EQ_DEF[qi], fmt: v => (v / 10).toFixed(1), color: BT_COLOR, parse: x => parseFloat(x) * 10 }));
  const dualBtn = h('button', { class: 'btn sm', onclick: () => dualSet(dualGet() ? 0 : 1) }, 'Dual');
  const lBtn = h('button', { class: 'btn sm', onclick: () => sideSet('L') }, 'L');
  const rBtn = h('button', { class: 'btn sm', onclick: () => sideSet('R') }, 'R');
  bind(() => {
    const d = dualGet(), s = sideGet();
    dualBtn.classList.toggle('on', !!d);
    lBtn.classList.toggle('on', !!d && s === 'L'); rBtn.classList.toggle('on', !!d && s === 'R');
    lBtn.disabled = rBtn.disabled = !d;
  });
  const grid = h('div', { class: 'eqgrid' },
    btCol('Bass', 21, 22, 23, 20, 150, 'l'),
    bandCol(1, BAND_COLORS[0], 4, 5, 6, 20, 99), bandCol(2, BAND_COLORS[1], 7, 8, 9, 20, 99),
    bandCol(3, BAND_COLORS[2], 10, 11, 12, 20, 99), bandCol(4, BAND_COLORS[3], 13, 14, 15, 200, 50),
    bandCol(5, BAND_COLORS[4], 17, 18, 19, 200, 50),
    btCol('Treble', 24, 25, 26, 3000, 10000, 'r'));
  const bar = h('div', { class: 'eqopts' },
    h('div', { class: 'row' }, h('div', { class: 'seg' }, dualBtn, lBtn, rBtn), info('dualeq')),
    h('div', { class: 'row' }, lb('Band 1', 'band1'), select(OPT.b1type, () => eq(3), v => set(3, v), { width: 104 })),
    h('div', { class: 'row' }, lb('Band 5', 'band5'), select(OPT.b5type, () => eq(16), v => set(16, v), { width: 104 })),
    ...opts());
  return [cv, grid, bar];
}

// ---------- 输出通道页 ----------
function pageOutput(out) {
  out = +out;
  const isIEM = out === 9, isLine = out === 3, L = out + 1, color = OUTS[out].color;
  const inactive = () => { const a = activeOutAddr(); return a !== null && a !== out; };
  const sideGet = () => P(out, 11, 0) ? UI.side[out] : 'L';
  const setEq = (side, i, v) => { // 非 Dual 时左右一起写
    if (i >= 20 || i === 2) return setP([[L, i, v]]);
    if (!P(out, 11, 0)) return setP([[L, i, v], [L + 1, i, v]]);
    setP([[side === 'R' ? L + 1 : L, i, v]]);
  };
  const root = h('div', { class: 'outgrid', style: `--c:${color};--acc:${color}` });
  bind(() => root.classList.toggle('inactive', inactive()));

  // —— 音量卡 ——
  const big = mobile() ? 176 : 232;
  const vk = knob({ get: () => P(out, 12, -300), set: v => setVolume(out, v), min: -1145, max: 60, step: 5, size: big, color, track: true, noValue: true, dis: () => !!P(out, 13, 0), parse: x => parseFloat(x) * 10, label: null });
  const vnum = h('div', { class: 'vnum' }), vwarn = h('div', { class: 'vwarn' });
  bind(() => {
    const v = P(out, 12, -300); vnum.textContent = fmt1(v / 10);
    const mx = S.settings.max?.[out] ?? 60;
    vwarn.textContent = P(out, 15, 0) ? 'MUTE' : P(out, 16, 0) ? 'DIM' : P(out, 13, 0) ? 'LOCKED' : (v >= mx && mx < 60 ? 'LIMIT' : '');
  });
  const volKnob = h('div', { class: 'volknob' }, vk, h('div', { class: 'volcenter' }, vnum, h('div', { class: 'vunit' }, isIEM ? 'dB' : 'dBr'), vwarn));
  const step = d => () => { if (!P(out, 13, 0)) setVolume(out, (riseTarget[out] ?? P(out, 12, -300)) + d); };
  const badge = h('span', { class: 'inactive-badge' });
  bind(() => { const ia = inactive(); badge.textContent = activeOutAddr() === null ? '' : ia ? '未启用' : '正在输出'; badge.classList.toggle('on', !ia); });
  const linkBtn = h('button', { class: 'btn', onclick: () => { const s = structuredClone(S.settings); s.link = s.link || {}; s.link[out] = !s.link[out]; send({ t: 'settings', settings: s }); } }, 'Link');
  bind(() => linkBtn.classList.toggle('on', !!S.settings.link?.[out]));
  const bal = h('input', { type: 'range', class: 'bal', min: -100, max: 100, step: 1 });
  bal.oninput = () => setP([[out, 14, +bal.value]]);
  bal.ondblclick = () => setP([[out, 14, 0]]);
  const balTxt = h('span', { class: 'small', style: 'min-width:36px;text-align:right;font-variant-numeric:tabular-nums' });
  bind(() => { const v = P(out, 14, 0); if (document.activeElement !== bal) bal.value = v; balTxt.textContent = v === 0 ? 'C' : (v < 0 ? 'L ' + (-v / 100).toFixed(2) : 'R ' + (v / 100).toFixed(2)); });
  const volCard = h('div', { class: 'card volcard' },
    h('div', { class: 'card-h' }, OUTS[out].name, info(isIEM ? 'iem' : 'volume'), badge, h('span', { class: 'grow' }), select(OPT.source, () => P(out, 1, 0), v => setP([[out, 1, v]]), { width: 120 })),
    h('div', { class: 'card-b' },
      h('div', { class: 'volwrap' }, holdBtn('−', step(-5)), volKnob, holdBtn('+', step(5))),
      miniMeters(),
      h('div', { class: 'vol-chips' },
        tbtn('Mute', () => P(out, 15, 0), v => setP([[out, 15, v]]), 'warn'),
        tbtn('Dim', () => P(out, 16, 0), v => setP([[out, 16, v]])),
        tbtn('Lock', () => P(out, 13, 0), v => setP([[out, 13, v]])),
        h('button', { class: 'btn', onclick: () => setVolume(out, S.settings.recall?.[out] ?? -300) }, 'Recall'),
        linkBtn),
      h('div', { class: 'kv-list', style: 'margin-top:16px' },
        isIEM ? null : [lb(isLine ? 'Ref. Level' : 'Power', isLine ? 'ref' : 'hipower'), h('div', { class: 'row' }, tbtn('Auto', () => P(out, 3, 1), v => setP([[out, 3, v]]), 'sm'),
          select(isLine ? OPT.refLine : OPT.refPhones, () => P(out, 2, 0), v => setP([[out, 2, v]]), { width: 100 }))],
        lb('Balance', 'balance'), h('div', { class: 'row' }, bal, balTxt))));

  // —— EQ 卡 ——
  const presetOpts = () => ['Manual (last dialed)', 'Temp', ...S.eqNames.map((n, i) => (i + 1) + '  ' + (n || 'EQ Preset ' + (i + 1))), 'clear'];
  const [cv, grid, bar] = eqBlock({
    getEq: side => eqGetter(out, side), setEq, sideGet, sideSet: s => { UI.side[out] = s; render(); },
    dualGet: () => P(out, 11, 0), dualSet: v => setP([[out, 11, v]]),
    withEQ: () => !!P(L, 2, 0), withBT: () => !!P(L, 20, 1),
    opts: () => [
      h('div', { class: 'row' }, sw(() => P(L, 20, 1), v => setP([[L, 20, v]]), 'bt'), lb('Bass / Treble', 'bt')),
      h('div', { class: 'row' }, sw(() => P(L, 27, 0), v => setP([[L, 27, v]]), 'bt'), h('span', { class: 'lbl' }, 'B/T 随预设载入')),
    ],
  });
  const eqCard = h('div', { class: 'card' },
    h('div', { class: 'card-h' }, sw(() => P(L, 2, 0), v => setP([[L, 2, v]])), 'Parametric EQ', info('eq'), h('span', { class: 'grow' }),
      select(presetOpts, () => P(L, 28, 0), v => setP([[L, 28, v]]), { width: 150 }), info('preset'),
      h('button', { class: 'btn sm', onclick: () => storeChannelEQ(out) }, 'Store')),
    cv, grid, bar);

  // —— 高级 / Loudness / 其它 ——
  const pol = bitL => {
    const has = v => bitL ? (v === 1 || v === 2) : (v === 1 || v === 3);
    const b = h('button', { class: 'btn sm', onclick: () => {
      const v = P(out, 7, 0); let l = (v === 1 || v === 2) ? 1 : 0, r = (v === 1 || v === 3) ? 1 : 0;
      if (bitL) l ^= 1; else r ^= 1;
      setP([[out, 7, l && r ? 1 : l ? 2 : r ? 3 : 0]]);
    } }, bitL ? 'L' : 'R');
    bind(() => b.classList.toggle('on', has(P(out, 7, 0))));
    return b;
  };
  const advCard = h('div', { class: 'card' }, h('div', { class: 'card-h' }, 'Advanced', h('span', { class: 'grow' }), h('span', { class: 'norm' }, 'Width'), info('width'), h('span', { class: 'norm' }, 'Crossfeed'), info('crossfeed'), h('span', { class: 'norm' }, 'M/S'), info('ms')),
    h('div', { class: 'card-b' },
      h('div', { class: 'row', style: 'justify-content:space-around;margin-bottom:14px' },
        knob({ label: 'Width', get: () => P(out, 5, 100), set: v => setP([[out, 5, v]]), min: -100, max: 100, def: 100, fmt: v => (v / 100).toFixed(2), parse: x => parseFloat(x) * 100, color }),
        knob({ label: 'Crossfeed', get: () => P(out, 8, 0), set: v => setP([[out, 8, v]]), min: 0, max: 5, def: 0, fmt: v => v ? String(v) : 'Off', color })),
      h('div', { class: 'kv-list' },
        lb('DA Filter', 'filter'), select(OPT.filter, () => P(out, 9, 0), v => setP([[out, 9, v]])),
        lb('Mono', 'mono'), select(OPT.mono, () => P(out, 4, 0), v => setP([[out, 4, v]])),
        lb('Polarity', 'polarity'), h('div', { class: 'row' }, h('div', { class: 'seg' }, pol(true), pol(false)), tbtn('M/S Proc', () => P(out, 6, 0), v => setP([[out, 6, v]]), 'sm')),
        lb('DC Protection', 'dcprot'), select(OPT.dcprot, () => P(out, 18, 2), v => setP([[out, 18, v]])),
        lb('De-Emphasis', 'deemph'), select(OPT.deemph, () => P(out, 10, 0), v => setP([[out, 10, v]])),
        lb('Loopback', 'loopback'), select(OPT.loopback, () => P(out, 17, 0), v => setP([[out, 17, v]]))),
      h('div', { class: 'subhead' }, sw(() => P(out, 20, 0), v => setP([[out, 20, v]])), 'Loudness', info('loudness')),
      h('div', { class: 'row', style: 'justify-content:space-around' },
      knob({ label: 'Bass', get: () => P(out, 21, 14), set: v => setP([[out, 21, v]]), min: 2, max: 20, def: 14, fmt: v => fmt1(v / 2), parse: x => parseFloat(x) * 2, color, dis: () => !P(out, 20, 0) }),
      knob({ label: 'Treble', get: () => P(out, 22, 14), set: v => setP([[out, 22, v]]), min: 2, max: 20, def: 14, fmt: v => fmt1(v / 2), parse: x => parseFloat(x) * 2, color, dis: () => !P(out, 20, 0) }),
      knob({ label: 'Vol-Ref', get: () => P(out, 23, -60), set: v => setP([[out, 23, v]]), min: -180, max: -40, def: -60, fmt: v => fmt1(v / 2), parse: x => parseFloat(x) * 2, color, dis: () => !P(out, 20, 0) }))));
  const fCard = filterCard(out), flCard = flowCard(() => out);
  flCard.classList.add('span2');
  root.append(volCard, eqCard, advCard, fCard, flCard);
  return root;
}

function storeChannelEQ(out) {
  pickSlot('把当前 EQ 存进哪个预设？', S.eqNames.map((n, i) => n || 'EQ Preset ' + (i + 1)), n => {
    const params = {};
    for (const i of EQ_IDX) { params[k(13, i)] = eqGetter(out, 'L')(i); if (i < 20) params[k(14, i)] = eqGetter(out, 'R')(i); }
    params['13.27'] = P(out + 1, 27, 0);
    send({ t: 'storePreset', n, dual: !!P(out, 11, 0), params });
    toast('已存到 EQ Preset ' + n);
  });
}

// ---------- Device 页 ----------
function pageDevice() {
  const D = (i, d) => P(12, i, d), setD = (i, v) => setP([[12, i, v]]);
  const card = (title, ...body) => h('div', { class: 'card' }, h('div', { class: 'card-h' }, ...[].concat(title)), h('div', { class: 'card-b' }, ...body));
  const kv = (...pairs) => h('div', { class: 'kv-list' }, ...pairs.flatMap(([l, e, key]) => [lb(l, key), e]));
  const swl = (get, set) => h('div', { class: 'row' }, sw(get, set));
  const srBox = h('div', { class: 'field-box' }); bind(() => srBox.textContent = OPT.srate[D(16, 0)] || '--');
  const loadBtn = h('button', { class: 'btn sm', onclick: () => { UI.setupMode = UI.setupMode === 'load' ? null : 'load'; render(); } }, 'Load');
  const saveBtn = h('button', { class: 'btn sm', onclick: () => { UI.setupMode = UI.setupMode === 'save' ? null : 'save'; render(); } }, 'Save');
  bind(() => { loadBtn.classList.toggle('armed', UI.setupMode === 'load'); saveBtn.classList.toggle('armed', UI.setupMode === 'save'); });
  const factory = h('button', { class: 'btn sm', onclick: () => { if (confirm('载入出厂设置？当前设置会被覆盖，音量也可能变。')) { send({ t: 'req', cmd: 4, b: [0x13] }); UI.setupMode = null; } } }, 'Factory');
  const slots = h('div', { class: 'slots s3' });
  for (let n = 1; n <= 9; n++) {
    const radio = h('div', { class: 'radio' });
    radio.onclick = () => {
      if (UI.setupMode === 'load') { send({ t: 'req', cmd: 4, b: [n] }); toast('载入 Setup ' + n); }
      else if (UI.setupMode === 'save') { send({ t: 'req', cmd: 4, b: [0x09 + n] }); toast('已保存到 Setup ' + n); }
      else return toast('先点 Load 或 Save，再选位置');
      UI.setupMode = null; render();
    };
    bind(() => radio.classList.toggle('armed', !!UI.setupMode));
    slots.append(h('div', { class: 'slot' }, radio, h('span', { class: 'num' }, n), nameField('setup', n)));
  }
  const keyDis = () => D(25, 2) === 0;
  return h('div', { class: 'stack' },
    h('div', { class: 'grid3' },
      card('Device Mode', kv(['Mute Line', select(OPT.muteLine, () => D(1, 1), v => setD(1, v)), 'muteLine'], ['Auto Standby', select(OPT.standby, () => D(2, 0), v => setD(2, v)), 'standby'],
        ['DSD Detection', swl(() => D(3, 1), v => setD(3, v)), 'dsdDetect'], ['DSD Filter', select(OPT.dsdFilter, () => D(4, 0), v => setD(4, v)), 'dsdFilter'],
        ['Clock Source', select(OPT.clock, () => D(15, 0), v => setD(15, v)), 'clock'], ['Sample Rate', srBox, 'srate'])),
      card('Hardware Keys', kv(['Remap Keys', select(OPT.remap, () => D(25, 2), v => setD(25, v)), 'remap'],
        ...[['VOL (1)', 26], ['I/O (2)', 27], ['EQ (3)', 28], ['SETUP (4)', 29]].map(([l, i]) => [l, select(OPT.keys, () => D(i, 0), v => setD(i, v), { dis: keyDis })]))),
      card('Display', kv(['Mode', select(OPT.dispMode, () => D(32, 0), v => setD(32, v)), 'dispMode'], ['Meter Color', select(OPT.meterColor, () => D(33, 0), v => setD(33, v)), 'meterColor'],
        ['Horizontal Meter', select(OPT.horMeter, () => D(34, 0), v => setD(34, v)), 'horMeter'], ['Auto Dark', swl(() => D(35, 0), v => setD(35, v)), 'autoDark'],
        ['Volume Screen', swl(() => D(36, 1), v => setD(36, v)), 'volScreen'], ['Lock UI', select(OPT.lockUI, () => D(37, 0), v => setD(37, v)), 'lockUI']))),
    h('div', { class: 'card' },
      h('div', { class: 'card-h' }, 'Setups', info('setups'), h('span', { class: 'grow' }), loadBtn, saveBtn, factory),
      h('div', { class: 'row', style: 'padding:0 16px 10px' }, sw(() => D(62, 0), v => setD(62, v)), lb('载入 Setup 时连音量一起载入（Load Volume with Setup）', 'loadVol')),
      slots, h('div', { class: 'hint' }, '先点 Load 或 Save，再点圆圈选位置。双击名字可以改名。')));
}

function nameField(kind, n) {
  const arr = () => kind === 'eq' ? S.eqNames : S.setupNames;
  const def = kind === 'eq' ? 'EQ Preset ' + n : 'Setup ' + n;
  const e = h('div', { class: 'name-field', title: '双击改名' });
  bind(() => { if (!e.querySelector('input')) e.textContent = arr()[n - 1] || def; });
  e.ondblclick = () => {
    const inp = h('input', { maxlength: 14, value: arr()[n - 1] || '' });
    e.replaceChildren(inp); inp.focus(); inp.select();
    let done = false;
    const fin = ok => { if (done) return; done = true; if (ok && inp.value.trim() !== (arr()[n - 1] || '')) send({ t: 'name', kind, n, s: inp.value.trim() }); e.textContent = arr()[n - 1] || def; render(); };
    inp.onkeydown = ev => { if (ev.key === 'Enter') fin(true); if (ev.key === 'Escape') fin(false); };
    inp.onblur = () => fin(true);
  };
  return e;
}

// ---------- EQ 预设页 ----------
function presetData(n) {
  if (UI.presetMod[n]) return UI.presetMod[n];
  const pr = S.presets[n], d = {};
  for (const i of EQ_IDX) { d[k(13, i)] = EQ_DEF[i]; if (i < 20) d[k(14, i)] = EQ_DEF[i]; }
  d['13.27'] = 0; d['13.1'] = (n - 1) << 4;
  if (pr && !pr.empty) Object.assign(d, pr.p);
  return d;
}
function modPreset(n) { if (!UI.presetMod[n]) UI.presetMod[n] = structuredClone(presetData(n)); return UI.presetMod[n]; }
function presetDual(n) { return presetData(n)['13.1'] & 1; }
function blankPreset(n) { const d = {}; for (const i of EQ_IDX) { d[k(13, i)] = EQ_DEF[i]; if (i < 20) d[k(14, i)] = EQ_DEF[i]; } d['13.27'] = 0; d['13.1'] = (n - 1) << 4; return d; }
function pagePresets() {
  const n = () => UI.presetSel;
  const getEq = side => i => { const v = presetData(n())[k(side === 'R' ? 14 : 13, i)]; return v === undefined ? EQ_DEF[i] : v; };
  const setEq = (side, i, v) => {
    const d = modPreset(n());
    if (i >= 20) d[k(13, i)] = v;
    else if (!presetDual(n())) { d[k(13, i)] = v; d[k(14, i)] = v; }
    else d[k(side === 'R' ? 14 : 13, i)] = v;
    if (UI.listen) listenApply();
    render();
  };
  const sideGet = () => presetDual(n()) ? UI.presetSide : 'L';
  const [cv, grid, bar] = eqBlock({
    getEq, setEq, sideGet, sideSet: s => { UI.presetSide = s; render(); },
    dualGet: () => presetDual(n()), dualSet: v => { const d = modPreset(n()); d['13.1'] = (d['13.1'] & ~1) | v; if (UI.listen) listenApply(); render(); },
    withEQ: () => true, withBT: () => UI.includeBT,
    opts: () => [h('div', { class: 'row' }, sw(() => UI.includeBT, v => { UI.includeBT = !!v; render(); }, 'bt'), h('span', { class: 'lbl' }, '曲线含 Bass/Treble'))],
  });
  const title = h('span', { class: 'norm' }); bind(() => title.textContent = n() + ' · ' + (S.eqNames[n() - 1] || 'EQ Preset ' + n()) + (UI.presetMod[n()] ? '（已修改）' : ''));
  const listenBtn = h('button', { class: 'btn sm', onclick: () => UI.listen ? listenStop() : listenStart() }, 'Listen');
  bind(() => listenBtn.classList.toggle('on', !!UI.listen));
  const storeBtn = h('button', { class: 'btn sm', onclick: () => {
    const d = presetData(n());
    send({ t: 'storePreset', n: n(), dual: !!(d['13.1'] & 1), params: d });
    delete UI.presetMod[n()]; toast('已写入设备 EQ Preset ' + n()); render();
  } }, 'Store');
  bind(() => { storeBtn.classList.toggle('hl', !!UI.presetMod[n()]); storeBtn.disabled = !UI.presetMod[n()]; });
  const slots = h('div', { class: 'slots s4' });
  for (let i = 1; i <= 20; i++) {
    const radio = h('div', { class: 'radio', onclick: () => { if (UI.listen) listenStop(); UI.presetSel = i; render(); } });
    const num = h('span', { class: 'num' }, i);
    bind(() => { radio.classList.toggle('on', UI.presetSel === i); num.classList.toggle('mod', !!UI.presetMod[i]); });
    slots.append(h('div', { class: 'slot' }, radio, num, nameField('eq', i)));
  }
  const listCard = h('div', { class: 'card' },
    h('div', { class: 'card-h' }, 'EQ Presets', info('preset'), h('span', { class: 'grow' }),
      h('button', { class: 'btn sm', onclick: () => { UI.clip = structuredClone(presetData(n())); toast('已复制 ' + n()); } }, 'Copy'),
      h('button', { class: 'btn sm', onclick: () => { if (!UI.clip) return toast('还没复制'); const d = structuredClone(UI.clip); d['13.1'] = ((n() - 1) << 4) | (d['13.1'] & 1); UI.presetMod[n()] = d; render(); } }, 'Paste')),
    slots, h('div', { class: 'hint' }, '改动只在按 Store 后写进设备；红色编号表示有未保存的改动。双击名字可以改名。'));
  const editCard = h('div', { class: 'card', style: '--acc:var(--line)' },
    h('div', { class: 'card-h' }, 'Editor', title, h('span', { class: 'grow' }), listenBtn, storeBtn,
      h('button', { class: 'btn sm', onclick: () => { delete UI.presetMod[n()]; send({ t: 'reqPreset', n: n() }); render(); } }, 'Re-Load')),
    cv, grid, bar,
    h('div', { class: 'eqopts' }, h('span', { class: 'lbl' }, '文件'),
      h('button', { class: 'btn sm', onclick: () => loadFile(obj => { if (obj.type !== 'adi2-eq') return toast('不是 EQ 预设文件'); const d = { ...obj.p }; d['13.1'] = ((n() - 1) << 4) | (obj.dual ? 1 : 0); UI.presetMod[n()] = d; render(); }) }, '载入'),
      h('button', { class: 'btn sm', onclick: () => { const d = presetData(n()); const p = { ...d }; delete p['13.1']; download((S.eqNames[n() - 1] || 'EQ Preset ' + n()) + '.adi2eq', { type: 'adi2-eq', name: S.eqNames[n() - 1], dual: !!(d['13.1'] & 1), p }); } }, '另存为'),
      h('button', { class: 'btn sm', onclick: () => { UI.presetMod[n()] = blankPreset(n()); if (UI.listen) listenApply(); render(); } }, 'Clear')));
  return h('div', { class: 'stack' }, editCard, listCard);
}
// Listen：把编辑器里的 EQ 临时套到当前活动输出上，离开时恢复
function listenStart() {
  const out = activeOutAddr() || 3, saved = [];
  for (const a of [out + 1, out + 2]) for (const i of EQ_IDX) if (a === out + 1 || i < 20) saved.push([a, i, P(a, i, EQ_DEF[i])]);
  saved.push([out + 1, 2, P(out + 1, 2, 0)], [out, 11, P(out, 11, 0)]);
  UI.listen = { out, saved };
  listenApply(); render();
}
function listenApply() {
  const { out } = UI.listen, d = presetData(UI.presetSel), list = [];
  for (const i of EQ_IDX) { list.push([out + 1, i, d[k(13, i)] ?? EQ_DEF[i]]); if (i < 20) list.push([out + 2, i, d[k(14, i)] ?? EQ_DEF[i]]); }
  list.push([out + 1, 2, 1], [out, 11, d['13.1'] & 1]);
  setP(list);
}
function listenStop() { if (!UI.listen) return; setP(UI.listen.saved); UI.listen = null; render(); }

// ---------- 状态总览页 ----------
function pageSOV() {
  let dbu = localStorage.getItem('adi2.sovdbu') === '1';
  const bF = h('button', { class: 'btn sm', onclick: () => { dbu = false; localStorage.setItem('adi2.sovdbu', '0'); render(); } }, 'dBFS');
  const bU = h('button', { class: 'btn sm', onclick: () => { dbu = true; localStorage.setItem('adi2.sovdbu', '1'); render(); } }, 'dBu');
  bind(() => { bF.classList.toggle('on', !dbu); bU.classList.toggle('on', dbu); });
  const main = h('tbody'), dig = h('tbody'), outs = h('tbody'), warn = h('div', { class: 'sovwarn' });
  const td = (t, off) => h('td', { class: off ? 'off' : '' }, t);
  bind(() => {
    const st = status(), sr = OPT.srate[P(12, 16, 0)] || '--';
    main.replaceChildren(h('tr', {}, td('DAC'), td(['Auto', 'Internal', 'SPDIF coax', 'Optical'][P(12, 15, 0)]), td(sr)));
    const rows = [['SPDIF coax', st && !st.spdifOpt], ['Optical', st && st.spdifOpt]].map(([name, sel]) => {
      const on = !!(sel && st.spdifLock);
      return h('tr', {}, td(name), td(on ? (st.spdifSync ? 'Sync' : 'Lock') : '–', !on), td(on ? OPT.inSR[st.spdifSR] : '–', !on),
        td(on ? (st.spdifNonAudio ? 'Non-Audio' : st.dsdSPDIF ? 'DSD' : st.spdifEmph ? 'Emph.' : 'PCM') : '–', !on), td(on ? (st.spdif24 ? '24' : '16') : '–', !on));
    });
    rows.push(h('tr', {}, td('USB'), td(S.conn === 'connected' ? 'Sync' : '–'), td(sr), td(st && st.dsdUSB ? 'DSD' : 'PCM'), td('–', true)));
    dig.replaceChildren(...rows);
    const act = activeOutAddr();
    const line = (name, o, xlr) => {
      const on = act === o, v = P(o, 12, -300) / 10;
      const ref = o === 3 ? [-5, 1, 7, 13][P(3, 2, 2)] + (xlr ? 6 : 0) : null;
      const refT = o === 3 ? (ref > 0 ? '+' : '') + ref + ' dBu' : o === 6 ? OPT.refPhones[P(6, 2, 0)] : 'IEM';
      const volT = dbu && ref !== null ? (v + ref).toFixed(1) + ' dBu' : v.toFixed(1) + (o === 9 ? ' dB' : ' dBr');
      const fx = [P(o + 1, 2, 0) && 'EQ', P(o + 1, 20, 1) && 'BT', P(o, 20, 0) && 'LD'].filter(Boolean).join('+') || '–';
      return h('tr', {}, td(name), td(on ? 'On' : 'Off', !on), td(OPT.source[P(o, 1, 0)], !on), td(refT, !on), td(P(o, 15, 0) ? 'Mute' : volT, !on), td(fx, !on));
    };
    outs.replaceChildren(line('Line RCA', 3), line('Line XLR', 3, true), line('Phones', 6), line('IEM', 9));
    const w = [];
    if ([3, 6, 9].some(o => P(o, 17, 0))) w.push('Loopback active');
    if (st?.ocPh1 || st?.ocPh2) w.push('Phones over current');
    if (st?.dcErr) w.push('DC error');
    if (st?.powerFail) w.push('Power fail');
    warn.textContent = w.join(' · ');
  });
  const tbl = (heads, body) => h('div', { class: 'tscroll' }, h('table', { class: 'sov' }, h('thead', {}, h('tr', {}, ...heads.map(t => h('th', {}, t)))), body));
  return h('div', { class: 'stack' },
    panelCard(),
    flowCard(() => activeOutAddr() || 3),
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, 'Device & Digital Input State'),
      h('div', { class: 'card-b grid2' }, h('div', {}, tbl(['Basic Mode', 'Clock Source', 'Sample Rate'], main)), h('div', {}, tbl(['Input', 'Sync', 'SR', 'State', 'Bits'], dig), warn))),
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, 'Output State', h('span', { class: 'grow' }), h('div', { class: 'seg' }, bF, bU)),
      h('div', { class: 'card-b' }, tbl(['Output', 'State', 'Source', 'Reference', 'Volume', 'DSP'], outs))));
}

// ---------- 弹窗 ----------
function modal(content) { const m = document.getElementById('modal'); m.replaceChildren(content); m.hidden = false; m.onclick = e => { if (e.target === m) closeModal(); }; }
function closeModal() { const m = document.getElementById('modal'); m.hidden = true; m.replaceChildren(); }
function pickSlot(title, names, cb) {
  modal(h('div', { class: 'dlg' }, h('h3', {}, title),
    h('div', { class: 'pick-grid' }, ...names.map((nm, i) => h('button', { class: 'menu-item', onclick: () => { closeModal(); cb(i + 1); } }, (i + 1) + '. ' + nm))),
    h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: closeModal }, '取消'))));
}
function openSettings() {
  const s = structuredClone(S.settings);
  s.recall = s.recall || {}; s.max = s.max || {};
  const chk = (label, sub, key) => { const c = h('input', { type: 'checkbox' }); c.checked = !!s[key]; c.onchange = () => s[key] = c.checked; return h('label', { class: 'opt' }, c, h('div', {}, label, h('div', { class: 'small' }, sub))); };
  const num = (obj, o, def) => { const i = h('input', { type: 'number', step: 0.5, min: -114.5, max: 6, value: ((obj[o] ?? def) / 10).toFixed(1) }); i.onchange = () => obj[o] = Math.round(parseFloat(i.value) * 10); return i; };
  modal(h('div', { class: 'dlg' }, h('h3', {}, '设置'),
    chk('自动切到正在输出的通道页', 'Switch page to active channel', 'switchPage'),
    chk('限制音量上升速度', 'Limit volume rise speed：每秒最多升 6 dB，防止误操作突然很响', 'limitRise'),
    chk('禁用鼠标滚轮调旋钮', 'Disable mouse wheel operation', 'disableWheel'),
    chk('载入文件里的 EQ 预设时直接写进设备', 'Store file-loaded EQ-Presets into device', 'storeFileEQ'),
    h('table', {}, h('tr', {}, h('th', {}, '输出'), h('th', {}, 'Recall 音量 (dB)'), h('th', {}, '最大音量 (dB)')),
      ...[3, 6, 9].map(o => h('tr', {}, h('td', {}, OUTS[o].short), h('td', {}, num(s.recall, o, -300)), h('td', {}, num(s.max, o, 60))))),
    h('div', { class: 'small', style: 'margin-top:8px' }, '最大音量在 R2S 上也会强制执行。设置存在 R2S 上，所有手机和电脑共用。'),
    h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: closeModal }, '取消'), h('button', { class: 'btn primary', onclick: () => { send({ t: 'settings', settings: s }); closeModal(); toast('已保存'); } }, '保存'))));
}
function openFileMenu() {
  const item = (t, sub, fn) => h('button', { class: 'menu-item', onclick: () => { closeModal(); fn(); } }, t, h('small', {}, sub));
  modal(h('div', { class: 'dlg' }, h('h3', {}, '文件'),
    item('保存 Setup 到文件', '全部当前设置 + 20 个 EQ 预设', saveSetupFile),
    item('从文件载入 Setup', '可选全部 / 只要设置 / 只要 EQ 预设', loadSetupFile),
    item('重新读取设备', '从 RME 重新读一遍所有设置和预设', () => { send({ t: 'refresh' }); toast('正在重新读取'); }),
    h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: closeModal }, '关闭'))));
}
function download(name, obj) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
}
function loadFile(cb) {
  const fi = document.getElementById('filein');
  fi.value = '';
  fi.onchange = async () => { try { cb(JSON.parse(await fi.files[0].text())); } catch (e) { toast('文件读不了：' + e.message); } };
  fi.click();
}
function saveSetupFile() {
  const presets = {};
  for (let n = 1; n <= 20; n++) presets[n] = { name: S.eqNames[n - 1], p: presetData(n) };
  const d = new Date(), ts = d.toISOString().slice(0, 10);
  download(`ADI-2 Setup ${ts}.adi2setup`, { type: 'adi2-setup', device: S.name, p: S.p, setupNames: S.setupNames, presets });
}
function loadSetupFile() {
  loadFile(obj => {
    if (obj.type !== 'adi2-setup') return toast('不是 Setup 文件');
    modal(h('div', { class: 'dlg' }, h('h3', {}, '载入哪些内容？'),
      h('button', { class: 'menu-item', onclick: () => { closeModal(); applySetup(obj, true, true); } }, '全部（设置 + EQ 预设）'),
      h('button', { class: 'menu-item', onclick: () => { closeModal(); applySetup(obj, true, false); } }, '只载入当前设置'),
      h('button', { class: 'menu-item', onclick: () => { closeModal(); applySetup(obj, false, true); } }, '只载入 EQ 预设'),
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: closeModal }, '取消'))));
  });
}
function applySetup(obj, settings, presets) {
  if (settings) {
    const loadVol = P(12, 62, 0);
    const list = [];
    for (const key in obj.p) {
      const [a, i] = key.split('.').map(Number);
      if (a === 12 && (i === 16 || i === 63)) continue; // 只读/命令
      if (i === 12 && [3, 6, 9].includes(a) && !loadVol) continue; // 不带音量
      list.push([a, i, obj.p[key]]);
    }
    setP(list);
  }
  if (presets && obj.presets) {
    for (const n in obj.presets) {
      const pr = obj.presets[n]; const d = structuredClone(pr.p); d['13.1'] = ((n - 1) << 4) | (d['13.1'] & 1);
      if (S.settings.storeFileEQ) { send({ t: 'storePreset', n: +n, dual: !!(d['13.1'] & 1), params: d }); if (pr.name) send({ t: 'name', kind: 'eq', n: +n, s: pr.name }); }
      else UI.presetMod[n] = d;
    }
    if (!S.settings.storeFileEQ) toast('EQ 预设已读入，到 EQ PRESETS 页按 Store 写进设备');
  }
  toast('已载入');
  render();
}

// ---------- 渲染 ----------

// ---------- 渲染 ----------
let built = null, builtMobile = null;
function build() {
  binds.length = 0;
  const pg = UI.page;
  ANA.els = null; ANA.mini = null; MUSIC.els = null;
  const el = OUTS[pg] ? pageOutput(pg) : pg === 'device' ? pageDevice() : pg === 'presets' ? pagePresets() : pg === 'ana' ? pageAna() : pg === 'music' ? pageMusic() : pageSOV();
  document.getElementById('page').replaceChildren(el);
  built = pg; builtMobile = mobile();
}
let raf = 0;
function render() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    if (built !== UI.page || builtMobile !== mobile()) build();
    const wantAna = (UI.page === 'ana' || !!OUTS[UI.page]) && ws && ws.readyState === 1;
    if (wantAna !== !!S.anaSub) { S.anaSub = wantAna; send({ t: 'ana', on: wantAna }); }
    for (const f of binds) f();
    document.getElementById('conn').textContent = { connected: '已连接', 'no response': '无响应：检查 RME 的 MIDI Control 设置', disconnected: '未连接' }[S.conn] || S.conn;
    document.getElementById('dot').className = 'dot ' + S.conn.replace(' ', '-');
    document.getElementById('devname').textContent = S.name || 'ADI-2';
    document.title = (S.name ? S.name.replace(/\s*\(.*\)/, '') : 'ADI-2') + ' · Web Remote';
    const act = activeOutAddr();
    document.querySelectorAll('.nav-item').forEach(t => {
      t.classList.toggle('sel', t.dataset.page === UI.page);
      t.classList.toggle('active-out', !!t.dataset.page && +t.dataset.page === act);
    });
  });
}
document.querySelectorAll('.nav-item[data-page]').forEach(t => t.onclick = () => {
  if (UI.listen && t.dataset.page !== 'presets') listenStop();
  UI.page = t.dataset.page; localStorage.setItem('adi2.page', UI.page); render();
  window.scrollTo({ top: 0 });
});
document.getElementById('btn-toggle').onclick = () => send({ t: 'set', p: [[12, 63, 0]] });
document.getElementById('btn-settings').onclick = openSettings;
document.getElementById('btn-file').onclick = openFileMenu;
addEventListener('resize', () => render());
addEventListener('pagehide', () => listenStop());
document.addEventListener('keydown', e => { if (e.key === 'F6') { UI.page = 'sov'; render(); } });
connect();
render();
