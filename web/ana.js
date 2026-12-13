'use strict';
// 频谱 / 瀑布图 / 示波器 / 电平。数据来自 R2S 录 ADI-2 的 USB 录音通道（Loopback）。

const ANA = { last: null, bands: null, hold: null, holdT: null, pkHold: [-120, -120], pkHoldT: [0, 0], els: null, mode: localStorage.getItem('adi2.anamode') || 'bars', err: '' };
const DB_MIN = -90;
const bandFreq = i => 20 * Math.pow(2, (i + 0.5) / 6);

function setupCanvas(cv) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (W && (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr))) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [g, W, H];
}
const specColor = (t) => { // 0..1 → 蓝绿黄红
  const stops = [[0, [20, 40, 120]], [0.35, [40, 170, 190]], [0.6, [159, 211, 138]], [0.8, [232, 199, 90]], [1, [239, 107, 107]]];
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
    const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], k = (t - t0) / (t1 - t0);
    return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`;
  }
  return 'rgb(239,107,107)';
};

function drawSpectrum() {
  const cv = ANA.els?.spec; if (!cv || !ANA.bands) return;
  const [g, W, H] = setupCanvas(cv);
  g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, W, H);
  const L = 34, R = 8, T = 8, B = 18, pw = W - L - R, ph = H - T - B, n = ANA.bands.length;
  const y = d => T + ph * (Math.max(DB_MIN, Math.min(0, d)) / DB_MIN);
  const x = f => L + pw * Math.log(f / 20) / Math.log(1000);
  g.font = '10px -apple-system, sans-serif'; g.fillStyle = '#8d939b'; g.strokeStyle = '#22252a';
  for (let d = 0; d >= DB_MIN; d -= 10) { g.beginPath(); g.moveTo(L, y(d) + .5); g.lineTo(W - R, y(d) + .5); g.stroke(); if (d % 20 === 0) g.fillText(d, 4, y(d) + 3); }
  [[20, '20'], [50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k'], [20000, '20k']].forEach(([f, t]) => {
    g.beginPath(); g.moveTo(x(f) + .5, T); g.lineTo(x(f) + .5, T + ph); g.stroke(); g.fillText(t, x(f) + 2, H - 4);
  });
  const bw = pw / n;
  if (ANA.mode === 'bars') {
    for (let i = 0; i < n; i++) {
      const v = ANA.bands[i], top = y(v), t = (v - DB_MIN) / -DB_MIN;
      g.fillStyle = specColor(Math.max(0, t));
      g.fillRect(L + i * bw + 1, top, Math.max(1, bw - 2), T + ph - top);
      g.fillStyle = '#e8e8e8'; g.fillRect(L + i * bw + 1, y(ANA.hold[i]) - 1, Math.max(1, bw - 2), 2);
    }
  } else {
    const grad = g.createLinearGradient(0, T, 0, T + ph);
    grad.addColorStop(0, '#ef6b6b'); grad.addColorStop(0.25, '#e8c75a'); grad.addColorStop(0.5, '#9fd38a'); grad.addColorStop(1, '#14284a');
    g.beginPath(); g.moveTo(L, T + ph);
    for (let i = 0; i < n; i++) g.lineTo(L + (i + .5) * bw, y(ANA.bands[i]));
    g.lineTo(W - R, T + ph); g.closePath(); g.globalAlpha = .35; g.fillStyle = grad; g.fill(); g.globalAlpha = 1;
    g.beginPath(); for (let i = 0; i < n; i++) { const px = L + (i + .5) * bw; i ? g.lineTo(px, y(ANA.bands[i])) : g.moveTo(px, y(ANA.bands[i])); }
    g.strokeStyle = '#9fd38a'; g.lineWidth = 2; g.stroke();
    g.beginPath(); for (let i = 0; i < n; i++) { const px = L + (i + .5) * bw; i ? g.lineTo(px, y(ANA.hold[i])) : g.moveTo(px, y(ANA.hold[i])); }
    g.strokeStyle = '#ffffff55'; g.lineWidth = 1; g.stroke();
  }
}

function drawWaterfall() {
  const cv = ANA.els?.fall; if (!cv || !ANA.bands) return;
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  const g = cv.getContext('2d');
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, cv.width, cv.height); }
  const rowH = Math.max(1, Math.round(2 * dpr));
  g.drawImage(cv, 0, rowH); // 往下滚
  const n = ANA.bands.length, bw = cv.width / n;
  for (let i = 0; i < n; i++) {
    const t = (ANA.bands[i] - DB_MIN) / -DB_MIN;
    g.fillStyle = t <= 0.02 ? '#0a0a0b' : specColor(Math.min(1, t));
    g.fillRect(Math.floor(i * bw), 0, Math.ceil(bw), rowH);
  }
}

function drawScope(m) {
  const cv = ANA.els?.scope; if (!cv) return;
  const [g, W, H] = setupCanvas(cv);
  g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#22252a';
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, H * i / 4 + .5); g.lineTo(W, H * i / 4 + .5); g.stroke(); }
  for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(W * i / 8 + .5, 0); g.lineTo(W * i / 8 + .5, H); g.stroke(); }
  // 自动放大：小音量也看得清
  let mx = 1; for (const v of m.wl) mx = Math.max(mx, Math.abs(v)); for (const v of m.wr) mx = Math.max(mx, Math.abs(v));
  const gain = Math.min(50, 900 / mx);
  ANA.els.scopeGain.textContent = gain > 1.05 ? '×' + gain.toFixed(gain < 10 ? 1 : 0) : '';
  const line = (arr, col) => { g.beginPath(); arr.forEach((v, i) => { const px = i / (arr.length - 1) * W, py = H / 2 - v / 1000 * gain * H / 2; i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.strokeStyle = col; g.lineWidth = 1.6; g.stroke(); };
  line(m.wl, '#9fd38a'); line(m.wr, '#6cc4c4');
}

function drawMeters(m) {
  const now = performance.now();
  for (let c = 0; c < 2; c++) {
    if (m.pk[c] >= ANA.pkHold[c] || now - ANA.pkHoldT[c] > 2000) { ANA.pkHold[c] = m.pk[c]; ANA.pkHoldT[c] = now; }
    const el = ANA.els.meters[c], pos = d => Math.max(0, Math.min(100, (d + 60) / 60 * 100));
    el.rms.style.width = pos(m.rms[c]) + '%';
    el.pk.style.width = pos(m.pk[c]) + '%';
    el.hold.style.left = pos(ANA.pkHold[c]) + '%';
    el.num.textContent = ANA.pkHold[c] <= -119 ? '-∞' : ANA.pkHold[c].toFixed(1);
    el.num.classList.toggle('over', ANA.pkHold[c] > -0.1);
  }
}

function anaFrame(m) {
  if (m.err) { ANA.err = m.err; if (ANA.els) ANA.els.err.textContent = '录音出错：' + m.err; return; }
  ANA.err = '';
  if (ANA.mini) drawMini(m);
  if (!ANA.els) return;
  ANA.els.err.textContent = '';
  const n = m.b.length;
  if (!ANA.bands || ANA.bands.length !== n) { ANA.bands = m.b.map(v => v / 2); ANA.hold = ANA.bands.slice(); ANA.holdT = Array(n).fill(0); }
  const now = performance.now();
  for (let i = 0; i < n; i++) {
    const v = m.b[i] / 2;
    ANA.bands[i] = Math.max(v, ANA.bands[i] - 2.5); // 下落
    if (v >= ANA.hold[i] || now - ANA.holdT[i] > 1500) { ANA.hold[i] = v; ANA.holdT[i] = now; }
  }
  ANA.els.sr.textContent = (m.sr / 1000).toFixed(1) + ' kHz';
  drawSpectrum(); drawWaterfall(); drawScope(m); drawMeters(m);
}

function pageAna() {
  const spec = h('canvas', { class: 'agraph' }), fall = h('canvas', { class: 'agraph' }), scope = h('canvas', { class: 'agraph' });
  const sr = h('span', { class: 'norm' }), err = h('div', { class: 'anaerr' }), scopeGain = h('span', { class: 'norm' });
  const mb = h('button', { class: 'btn sm', onclick: () => { ANA.mode = 'bars'; localStorage.setItem('adi2.anamode', 'bars'); render(); } }, '柱状');
  const mc = h('button', { class: 'btn sm', onclick: () => { ANA.mode = 'curve'; localStorage.setItem('adi2.anamode', 'curve'); render(); } }, '曲线');
  bind(() => { mb.classList.toggle('on', ANA.mode === 'bars'); mc.classList.toggle('on', ANA.mode === 'curve'); });
  const meter = name => {
    const rms = h('div', { class: 'm-rms' }), pk = h('div', { class: 'm-pk' }), hold = h('div', { class: 'm-hold' }), num = h('span', { class: 'm-num' }, '-∞');
    return { el: h('div', { class: 'mrow' }, h('span', { class: 'm-ch' }, name), h('div', { class: 'mbar' }, pk, rms, hold), num), rms, pk, hold, num };
  };
  const ml = meter('L'), mr = meter('R');
  const scale = h('div', { class: 'mscale' }, ...[-60, -50, -40, -30, -20, -10, -6, -3, 0].map(d => h('span', { style: `left:${(d + 60) / 60 * 100}%` }, d)));
  // Loopback 没开时提示
  const warn = h('div', { class: 'anawarn' });
  bind(() => {
    const o = activeOutAddr() || 3, lb = P(o, 17, 0);
    warn.replaceChildren();
    if (!lb) warn.append(`${OUTS[o].short} 输出没开 Loopback，录到的是数字输入而不是实际输出。`, h('button', { class: 'btn sm', onclick: () => setP([[o, 17, 2]]) }, '打开 Loopback (post FX)'));
    warn.hidden = !!lb;
  });
  ANA.els = { spec, fall, scope, sr, err, scopeGain, meters: [ml, mr] };
  ANA.bands = Array(60).fill(DB_MIN); ANA.hold = ANA.bands.slice(); ANA.holdT = Array(60).fill(0);
  requestAnimationFrame(() => { drawSpectrum(); drawScope({ wl: [0, 0], wr: [0, 0] }); }); // 数据到之前先画坐标
  return h('div', { class: 'stack' }, warn,
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, '频谱', info('ana'), sr, h('span', { class: 'grow' }), h('div', { class: 'seg' }, mb, mc)), spec, err),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('div', { class: 'card-h' }, '瀑布图', h('span', { class: 'norm' }, '时间 ↓')), fall),
      h('div', { class: 'card' }, h('div', { class: 'card-h' }, '示波器', h('span', { class: 'norm', style: 'color:#9fd38a' }, 'L'), h('span', { class: 'norm', style: 'color:#6cc4c4' }, 'R'), h('span', { class: 'grow' }), scopeGain), scope)),
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, '电平', h('span', { class: 'norm' }, 'dBFS · 峰值 / RMS')),
      h('div', { class: 'card-b' }, ml.el, mr.el, scale)));
}

// 输出页音量卡里的小电平表
function miniMeters() {
  const mk = ch => { const rms = h('div', { class: 'm-rms' }), pk = h('div', { class: 'm-pk' }), hold = h('div', { class: 'm-hold' }), num = h('span', { class: 'm-num' }, '-∞');
    return { el: h('div', { class: 'mrow mini' }, h('span', { class: 'm-ch' }, ch), h('div', { class: 'mbar' }, pk, rms, hold), num), rms, pk, hold, num, ph: -120, pt: 0 }; };
  const l = mk('L'), r = mk('R');
  ANA.mini = [l, r];
  return h('div', { class: 'minimeters', title: '输出电平（dBFS，来自 Loopback）' }, l.el, r.el);
}
function drawMini(m) {
  const now = performance.now(), pos = d => Math.max(0, Math.min(100, (d + 60) / 60 * 100));
  ANA.mini.forEach((e, c) => {
    if (m.pk[c] >= e.ph || now - e.pt > 2000) { e.ph = m.pk[c]; e.pt = now; }
    e.rms.style.width = pos(m.rms[c]) + '%'; e.pk.style.width = pos(m.pk[c]) + '%'; e.hold.style.left = pos(e.ph) + '%';
    e.num.textContent = e.ph <= -119 ? '-∞' : e.ph.toFixed(1); e.num.classList.toggle('over', e.ph > -0.1);
  });
}
