'use strict';
// 可视化：DA 滤波器响应、接口面板、信号流程。依赖 app.js 里的 h / bind / P / S / status 等（调用时才用到）。

// ---------- FFT ----------
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ur = re[i + j], ui = im[i + j], k = i + j + len / 2;
        const vr = re[k] * cr - im[k] * ci, vi = re[k] * ci + im[k] * cr;
        re[i + j] = ur + vr; im[i + j] = ui + vi; re[k] = ur - vr; im[k] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// ---------- DA 滤波器模型 ----------
// 幅频按 RME 说明书 31.4 的实测曲线建模（u = f / fs）。
// Sharp/Slow 是线性相位 FIR，SD（Short Delay）是 IIR、按最小相位计算；NOS 是零阶保持（不做过采样滤波）。
const steep = (u, uc, n) => -10 * Math.log10(1 + Math.pow(u / uc, 2 * n));
const gentle = (u, ug, n) => -10 * Math.log10(1 + Math.pow(u / ug, 2 * n));
const sincdB = u => { if (u < 1e-9) return 0; const x = Math.PI * u; return 20 * Math.log10(Math.abs(Math.sin(x) / x) + 1e-12); };
const DA_FILTERS = [
  { name: 'SD Sharp', short: 'SD Sharp', mag: u => steep(u, 0.468, 35), phase: 'min', delay: 0.28, color: '#4fd1a5' },
  { name: 'SD Slow', short: 'SD Slow', mag: u => gentle(u, 0.42, 3) + steep(u, 0.468, 35), phase: 'min', delay: 0.24, color: '#e8c75a' },
  { name: 'Sharp', short: 'Sharp', mag: u => steep(u, 0.4706, 35), phase: 'lin', delay: 0.80, color: '#2f9e6b' },
  { name: 'Slow', short: 'Slow', mag: u => gentle(u, 0.412, 3) + steep(u, 0.47, 35), phase: 'lin', delay: 0.30, color: '#ef6b6b' },
  { name: 'NOS', short: 'NOS', mag: u => sincdB(u), phase: 'zoh', delay: 0.18, color: '#a78bfa' },
  { name: 'SD LD', short: 'SD LD', mag: u => gentle(u, 0.445, 4) + steep(u, 0.475, 30), phase: 'min', delay: 0.26, color: '#6cc4c4' },
];
const OS = 32, NFFT = 8192; // 32 倍过采样画出“模拟输出”
const irCache = {};
function filterIR(idx) {
  if (irCache[idx]) return irCache[idx];
  const F = DA_FILTERS[idx];
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  if (F.phase === 'zoh') { // NOS：一个采样宽的矩形脉冲
    for (let i = 0; i < OS; i++) re[i] = 1;
    return irCache[idx] = Array.from(re);
  }
  // 幅度谱（只到过采样后的奈奎斯特），超过 0.6 fs 视为完全滤掉
  const mag = k => { const u = (k <= NFFT / 2 ? k : NFFT - k) * OS / NFFT; return u > 0.62 ? 1e-6 : Math.pow(10, F.mag(u) / 20); };
  if (F.phase === 'lin') {
    for (let k = 0; k < NFFT; k++) re[k] = mag(k);
    fft(re, im, true);
    const out = new Array(NFFT); for (let i = 0; i < NFFT; i++) out[i] = re[(i + NFFT / 2) % NFFT]; // 居中
    return irCache[idx] = out.slice(NFFT / 2 - 40 * OS); // 起点在峰值前 40 个采样
  }
  // 最小相位：倒谱法
  for (let k = 0; k < NFFT; k++) re[k] = Math.log(Math.max(mag(k), 1e-6));
  fft(re, im, true);
  for (let i = 1; i < NFFT / 2; i++) { re[i] *= 2; im[i] *= 2; }
  for (let i = NFFT / 2 + 1; i < NFFT; i++) { re[i] = 0; im[i] = 0; }
  fft(re, im, false);
  for (let k = 0; k < NFFT; k++) { const e = Math.exp(re[k]), p = im[k]; re[k] = e * Math.cos(p); im[k] = e * Math.sin(p); }
  fft(re, im, true);
  return irCache[idx] = Array.from(re);
}

function drawFilters(cv, { cur, fs, mode }) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, W, H);
  g.font = '10px -apple-system, sans-serif';
  const L = 34, R = 8, T = 8, B = 18, pw = W - L - R, ph = H - T - B;
  const order = DA_FILTERS.map((_, i) => i).filter(i => i !== cur).concat(cur);
  if (mode === 'freq') {
    const f0 = fs * 0.02, f1 = fs * 0.55;
    const x = f => L + pw * Math.log(f / f0) / Math.log(f1 / f0), y = db => T + ph * (2 - db) / 20; // +2..-18 dB
    g.strokeStyle = '#26292e'; g.fillStyle = '#8d939b';
    for (let db = 2; db >= -18; db -= 2) { g.beginPath(); g.moveTo(L, y(db) + .5); g.lineTo(W - R, y(db) + .5); g.stroke(); if (db % 4 === 0) g.fillText(db, 4, y(db) + 3); }
    const ticks = [1, 2, 5, 10, 20, 50, 100, 200, 500].map(k => k * 1000).filter(f => f >= f0 && f <= f1);
    for (const f of ticks) { g.beginPath(); g.moveTo(x(f) + .5, T); g.lineTo(x(f) + .5, T + ph); g.stroke(); g.fillText(f / 1000 + 'k', x(f) + 2, H - 4); }
    g.strokeStyle = '#555'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x(fs / 2), T); g.lineTo(x(fs / 2), T + ph); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#777'; g.fillText('fs/2', x(fs / 2) + 3, T + 10);
    for (const i of order) {
      const F = DA_FILTERS[i]; g.strokeStyle = F.color; g.globalAlpha = i === cur ? 1 : .3; g.lineWidth = i === cur ? 2.4 : 1.4;
      g.beginPath();
      for (let px = 0; px <= pw; px += 1.5) { const f = f0 * Math.pow(f1 / f0, px / pw); const db = Math.max(-19, F.mag(f / fs)); px ? g.lineTo(L + px, y(db)) : g.moveTo(L, y(db)); }
      g.stroke();
    }
  } else {
    // 冲激响应：横轴 ms，跨度按 44.1k 时 2 ms 缩放
    const span = 2 * 44100 / fs, ms = n => n / (fs * OS) * 1000;
    const x = t => L + pw * t / span, y = v => T + ph * (0.62 - v * 0.55);
    g.strokeStyle = '#26292e'; g.fillStyle = '#8d939b';
    for (let i = 0; i <= 10; i++) { const t = span * i / 10; g.beginPath(); g.moveTo(x(t) + .5, T); g.lineTo(x(t) + .5, T + ph); g.stroke(); if (i % 2 === 0) g.fillText(t.toFixed(span < 1 ? 2 : 1), x(t) + 2, H - 4); }
    g.beginPath(); g.moveTo(L, y(0) + .5); g.lineTo(W - R, y(0) + .5); g.stroke();
    g.fillText('ms', W - R - 16, T + 10);
    for (const i of order) {
      const F = DA_FILTERS[i], ir = filterIR(i);
      let pk = 0; for (const v of ir) pk = Math.max(pk, Math.abs(v));
      const shift = F.delay * 44100 / fs; // 峰值位置（按 44.1k 实测图的延迟）
      let p0 = 0; for (let n = 0; n < ir.length; n++) if (Math.abs(ir[n]) === pk) { p0 = n; break; }
      g.strokeStyle = F.color; g.globalAlpha = i === cur ? 1 : .22; g.lineWidth = i === cur ? 2 : 1.2;
      g.beginPath();
      let started = false;
      for (let n = 0; n < ir.length; n++) {
        const t = ms(n - p0) + shift; if (t < 0) continue; if (t > span) break;
        const px = x(t), py = y(ir[n] / pk);
        if (!started) { g.moveTo(px, y(0)); started = true; }
        g.lineTo(px, py);
      }
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

function filterCard(out) {
  const color = OUTS[out].color;
  let mode = localStorage.getItem('adi2.fmode') || 'freq';
  const cv = h('canvas', { class: 'fgraph' });
  const fsOf = () => [44100, 48000, 88200, 96000, 176400, 192000, 352800, 384000, 705600, 768000][P(12, 16, 0)] || 44100;
  bind(() => requestAnimationFrame(() => drawFilters(cv, { cur: P(out, 9, 0), fs: fsOf(), mode })));
  const bF = h('button', { class: 'btn sm', onclick: () => { mode = 'freq'; localStorage.setItem('adi2.fmode', mode); render(); } }, '频响');
  const bI = h('button', { class: 'btn sm', onclick: () => { mode = 'imp'; localStorage.setItem('adi2.fmode', mode); render(); } }, '冲激响应');
  bind(() => { bF.classList.toggle('on', mode === 'freq'); bI.classList.toggle('on', mode === 'imp'); });
  const legend = h('div', { class: 'flegend' }, ...DA_FILTERS.map((F, i) => {
    const b = h('button', { class: 'fchip', style: `--fc:${F.color}`, onclick: () => setP([[out, 9, i]]) }, h('i'), F.short);
    bind(() => b.classList.toggle('on', P(out, 9, 0) === i));
    return b;
  }));
  const note = h('div', { class: 'hint', style: 'padding:8px 16px 14px' });
  bind(() => {
    const i = P(out, 9, 0), F = DA_FILTERS[i] || DA_FILTERS[0];
    note.textContent = `当前 ${F.name} · ${(fsOf() / 1000).toFixed(1)} kHz。` + FILTER_NOTES[i] + ' 曲线按 RME 说明书的实测图建模计算，是示意，不是设备的原始数据。';
  });
  return h('div', { class: 'card', style: `--acc:${color}` },
    h('div', { class: 'card-h' }, 'DA Filter', info('filter'), h('span', { class: 'grow' }), h('div', { class: 'seg' }, bF, bI)),
    cv, legend, note);
}
const FILTER_NOTES = [
  '默认值。高频最平直、延迟最小；没有前振铃，后面有振铃。',
  '高频轻微衰减（约 15 kHz 起），滤波更平缓，振铃更少，延迟小。',
  '和 SD Sharp 幅频一样，但是线性相位 FIR：峰值前后对称振铃，延迟较大。',
  '和 SD Slow 幅频相似的线性相位版本：冲激响应最短最干净，但 15 kHz 已掉约 1.2 dB。',
  '不做过采样滤波（芯片里叫 Super Slow）：冲激响应完美，但高频衰减最多（fs/2 处约 -4 dB），镜像和带外噪声最多。开 NOS 时 De-Emphasis 失效。',
  'Short Delay Low Dispersion：短延迟、低色散的折中，新固件才有。',
];

// ---------- 接口面板 ----------
function inputInUse() { // 返回 'usb' | 'coax' | 'opt'
  const src = P(3, 1, 0), st = status();
  if (src === 1) return 'coax'; if (src === 2) return 'opt'; if (src >= 3) return 'usb';
  if (st && st.spdifLock) return st.spdifOpt ? 'opt' : 'coax'; // Auto：有 SPDIF 信号优先
  return 'usb';
}
function panelCard() {
  const NS = 'http://www.w3.org/2000/svg';
  const box = h('div', { class: 'panelwrap' });
  const sv = (w, hgt) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', `0 0 ${w} ${hgt}`); s.setAttribute('class', 'panelsvg'); return s; };
  const el = (p, tag, at, text) => { const e = document.createElementNS(NS, tag); for (const a in at) e.setAttribute(a, at[a]); if (text != null) e.textContent = text; p.append(e); return e; };
  // 前面板
  const front = sv(640, 150);
  el(front, 'rect', { x: 4, y: 14, width: 632, height: 122, rx: 10, class: 'chassis' });
  el(front, 'text', { x: 16, y: 10, class: 'ptitle' }, '前面板');
  const stby = el(front, 'circle', { cx: 34, cy: 46, r: 9, class: 'btnc' });
  el(front, 'text', { x: 34, y: 70, class: 'plabel', 'text-anchor': 'middle' }, 'STANDBY');
  el(front, 'rect', { x: 60, y: 30, width: 170, height: 92, rx: 4, class: 'lcd' });
  const lcd1 = el(front, 'text', { x: 145, y: 66, class: 'lcdbig', 'text-anchor': 'middle' });
  const lcd2 = el(front, 'text', { x: 145, y: 88, class: 'lcdsmall', 'text-anchor': 'middle' });
  const lcd3 = el(front, 'text', { x: 145, y: 108, class: 'lcdsmall', 'text-anchor': 'middle' });
  ['VOL', 'I/O', 'EQ', 'SETUP'].forEach((t, i) => {
    el(front, 'rect', { x: 246 + (i % 2) * 50, y: 36 + Math.floor(i / 2) * 44, width: 42, height: 22, rx: 4, class: 'key' });
    el(front, 'text', { x: 267 + (i % 2) * 50, y: 51 + Math.floor(i / 2) * 44, class: 'plabel', 'text-anchor': 'middle' }, t);
  });
  [[372, 50, '1'], [372, 104, '2']].forEach(([x, y, t]) => { el(front, 'circle', { cx: x, cy: y, r: 15, class: 'enc' }); el(front, 'text', { x: x + 24, y: y + 4, class: 'plabel' }, t); });
  el(front, 'circle', { cx: 460, cy: 76, r: 42, class: 'enc big' });
  el(front, 'text', { x: 460, y: 132, class: 'plabel', 'text-anchor': 'middle' }, 'VOLUME');
  const ph = el(front, 'g', {}); el(ph, 'circle', { cx: 548, cy: 76, r: 16, class: 'jack' }); el(ph, 'circle', { cx: 548, cy: 76, r: 6, class: 'hole' });
  el(front, 'text', { x: 548, y: 112, class: 'plabel', 'text-anchor': 'middle' }, 'PHONES');
  const iem = el(front, 'g', {}); el(iem, 'circle', { cx: 604, cy: 76, r: 11, class: 'jack' }); el(iem, 'circle', { cx: 604, cy: 76, r: 4, class: 'hole' });
  el(front, 'text', { x: 604, y: 112, class: 'plabel', 'text-anchor': 'middle' }, 'IEM');
  // 后面板
  const rear = sv(640, 160);
  el(rear, 'rect', { x: 4, y: 14, width: 632, height: 112, rx: 10, class: 'chassis' });
  el(rear, 'text', { x: 16, y: 10, class: 'ptitle' }, '后面板');
  const xlr = [0, 1].map(i => { const g = el(rear, 'g', {}); el(g, 'circle', { cx: 50 + i * 66, cy: 62, r: 24, class: 'jack' }); [[-8, -6], [8, -6], [0, 9]].forEach(([dx, dy]) => el(g, 'circle', { cx: 50 + i * 66 + dx, cy: 62 + dy, r: 3, class: 'hole' })); el(rear, 'text', { x: 50 + i * 66, y: 104, class: 'plabel', 'text-anchor': 'middle' }, i ? 'XLR R' : 'XLR L'); return g; });
  const rca = [0, 1].map(i => { const g = el(rear, 'g', {}); el(g, 'circle', { cx: 196 + i * 48, cy: 62, r: 15, class: 'jack' }); el(g, 'circle', { cx: 196 + i * 48, cy: 62, r: 4, class: 'hole' }); el(rear, 'text', { x: 196 + i * 48, y: 104, class: 'plabel', 'text-anchor': 'middle' }, i ? 'RCA R' : 'RCA L'); return g; });
  const coax = el(rear, 'g', {}); el(coax, 'circle', { cx: 314, cy: 62, r: 15, class: 'jack' }); el(coax, 'circle', { cx: 314, cy: 62, r: 4, class: 'hole' });
  el(rear, 'text', { x: 314, y: 104, class: 'plabel', 'text-anchor': 'middle' }, 'SPDIF IN');
  const opt = el(rear, 'g', {}); el(opt, 'rect', { x: 362, y: 48, width: 30, height: 28, rx: 4, class: 'jack' }); el(opt, 'rect', { x: 370, y: 56, width: 14, height: 12, rx: 2, class: 'hole' });
  el(rear, 'text', { x: 377, y: 104, class: 'plabel', 'text-anchor': 'middle' }, 'OPTICAL IN');
  const usb = el(rear, 'g', {}); el(usb, 'rect', { x: 432, y: 46, width: 32, height: 30, rx: 3, class: 'jack' }); el(usb, 'path', { d: 'M440 54h16v10l-4 4h-8l-4-4z', class: 'hole' });
  el(rear, 'text', { x: 448, y: 104, class: 'plabel', 'text-anchor': 'middle' }, 'USB 2.0');
  const pwr = el(rear, 'g', {}); el(pwr, 'circle', { cx: 540, cy: 62, r: 18, class: 'jack' }); el(pwr, 'circle', { cx: 540, cy: 62, r: 5, class: 'hole' });
  el(rear, 'text', { x: 540, y: 104, class: 'plabel', 'text-anchor': 'middle' }, 'DC 12V');
  const anno = el(rear, 'g', {});
  box.append(front, rear);

  const lit = (g, on, color, dim) => { g.classList.toggle('lit', !!on); g.classList.toggle('dimmed', !!dim); g.style.setProperty('--lc', color); };
  bind(() => {
    const st = status(), act = activeOutAddr(), conn = S.conn === 'connected';
    const inp = inputInUse(), sr = OPT.srate[P(12, 16, 0)] || '';
    const muteLineVsPh = P(12, 1, 1) === 1 && (act === 6 || act === 9);
    lit(stby, conn, '#9fd38a');
    xlr.concat(rca).forEach(g => lit(g, act === 3 || (P(12, 1, 1) === 0 && act !== null), 'var(--line)', act !== 3 && muteLineVsPh));
    lit(ph, act === 6, 'var(--phones)'); lit(iem, act === 9, 'var(--iem)');
    lit(usb, inp === 'usb', '#6f82f0'); lit(coax, inp === 'coax', '#e8c75a'); lit(opt, inp === 'opt', '#ef6b6b');
    lit(pwr, conn, '#9fd38a');
    const o = act || 3, v = P(o, 12, -300) / 10;
    lcd1.textContent = P(o, 15, 0) ? 'MUTE' : v.toFixed(1) + (o === 9 ? ' dB' : ' dBr');
    lcd2.textContent = OUTS[o].short + ' · ' + OPT.source[P(o, 1, 0)];
    lcd3.textContent = sr + (st && (st.dsdUSB || st.dsdSPDIF) ? ' · DSD' : '') + (P(o + 1, 2, 0) ? ' · EQ' : '') + (P(o, 20, 0) ? ' · LD' : '');
    anno.replaceChildren();
    const tag = (x, text, color) => { el(anno, 'text', { x, y: 146, class: 'pnote', 'text-anchor': 'middle', fill: color }, text); };
    const refL = [-5, 1, 7, 13][P(3, 2, 2)];
    const autoRef = !!P(3, 3, 1), sgn = v => (v > 0 ? '+' : '') + v;
    tag(83, act === 3 ? (autoRef ? 'Auto Ref（+6 dB）' : `满幅 ${sgn(refL + 6)} dBu`) : muteLineVsPh ? '已静音（插着耳机）' : '', 'var(--line)');
    tag(220, act === 3 ? (autoRef ? 'Auto Ref' : `满幅 ${sgn(refL)} dBu`) : '', 'var(--line)');
    const spdifTxt = st && st.spdifLock ? OPT.inSR[st.spdifSR] + (st.spdifSync ? ' Sync' : ' Lock') : '无信号';
    tag(314, st && !st.spdifOpt ? spdifTxt : '', '#e8c75a');
    tag(377, st && st.spdifOpt ? spdifTxt : '', '#ef6b6b');
    tag(448, inp === 'usb' ? sr + ' 播放中' : '', '#6f82f0');
  });
  const legend = h('div', { class: 'hint', style: 'padding:6px 16px 14px' }, '亮起的是正在使用的接口：后面板输入按 Source 和信号锁定判断，输出按设备报告的活动输出。外形是示意图。');
  return h('div', { class: 'card' }, h('div', { class: 'card-h' }, '接口', info('panel')), h('div', { class: 'card-b' }, box), legend);
}

// ---------- 信号流程 ----------
function flowCard(outFn) {
  const wrap = h('div', { class: 'flow' });
  const hint = h('div', { class: 'hint', style: 'padding:4px 16px 14px' });
  bind(() => {
    const out = outFn(), L = out + 1, st = status();
    const srIdx = P(12, 16, 0), dsd = st && (st.dsdUSB || st.dsdSPDIF || st.dsdLine || st.dsdPh);
    const high = srIdx >= 8; // 705.6k 及以上
    const inp = inputInUse(), sr = OPT.srate[srIdx] || '';
    const steps = [];
    const add = (name, sub, on, why, key) => steps.push({ name, sub, on, why, key });
    add('输入', { usb: 'USB', coax: 'SPDIF 同轴', opt: '光纤' }[inp] + ' · ' + sr + (dsd ? ' · DSD' : ''), true, null, 'source');
    if (P(out, 17, 0) === 1) add('Loopback', '处理前送回 USB', true, null, 'loopback');
    const eqOn = !!P(L, 2, 0), cfOn = !!P(out, 8, 0);
    add('参数 EQ', eqOn ? (P(out, 11, 0) ? 'Dual · ' : '') + (S.eqNames[P(L, 28, 0) - 2] || (P(L, 28, 0) === 0 ? 'Manual' : P(L, 28, 0) === 1 ? 'Temp' : '')) : '关', eqOn && !dsd, dsd ? 'DSD 时不能处理' : (high && eqOn && cfOn ? '705.6k 以上 EQ 和 Crossfeed 只能二选一' : null), 'eq');
    const bt = !!P(L, 20, 1);
    add('Bass / Treble', bt ? `B ${(P(L, 21, 0) / 2).toFixed(1)} · T ${(P(L, 24, 0) / 2).toFixed(1)} dB` : '关', bt && !dsd && !high, dsd ? 'DSD 时不能处理' : high ? '705.6k 以上不可用' : null, 'bt');
    const ld = !!P(out, 20, 0);
    add('Loudness', ld ? `参考 ${(P(out, 23, -60) / 2).toFixed(1)} dB` : '关', ld && !dsd && !high, dsd ? 'DSD 时不能处理' : high ? '705.6k 以上不可用' : null, 'loudness');
    add('Crossfeed', cfOn ? '强度 ' + P(out, 8, 0) : '关', cfOn && !dsd, dsd ? 'DSD 时不能处理' : null, 'crossfeed');
    const stereo = [P(out, 4, 0) && ('Mono ' + OPT.mono[P(out, 4, 0)]), P(out, 5, 100) !== 100 && ('Width ' + (P(out, 5, 100) / 100).toFixed(2)), P(out, 6, 0) && 'M/S', P(out, 7, 0) && ('极性 ' + ['', '双声道', '左', '右'][P(out, 7, 0)]), P(out, 14, 0) && ('平衡 ' + P(out, 14, 0))].filter(Boolean);
    add('声像处理', stereo.join(' · ') || '无', stereo.length > 0 && !dsd, null, 'width');
    const v = P(out, 12, -300) / 10;
    add('音量', P(out, 15, 0) ? '静音' : (v.toFixed(1) + (out === 9 ? ' dB' : ' dBr')) + (P(out, 16, 0) ? ' · Dim' : '') + (P(out, 13, 0) ? ' · 锁定' : ''), !P(out, 15, 0), null, 'volume');
    if (P(out, 17, 0) >= 2) add('Loopback', P(out, 17, 0) === 3 ? '处理后 -6 dB 送回 USB' : '处理后送回 USB', true, null, 'loopback');
    add('DA 滤波器', (DA_FILTERS[P(out, 9, 0)] || {}).name + (P(out, 10, 0) === 1 ? ' · De-Emph' : ''), true, null, 'filter');
    const ref = out === 3 ? (P(out, 3, 1) ? 'Auto Ref' : OPT.refLine[P(out, 2, 2)]) : out === 6 ? OPT.refPhones[P(out, 2, 0)] : '-3 dBu 固定';
    add('输出级', OUTS[out].short + ' · ' + ref, activeOutAddr() === out, activeOutAddr() !== null && activeOutAddr() !== out ? '这个输出现在没在用' : null, out === 3 ? 'ref' : out === 6 ? 'hipower' : 'iem');
    wrap.replaceChildren(...steps.flatMap((s, i) => [
      i ? h('div', { class: 'farrow' }, '›') : null,
      h('div', { class: 'fstep' + (s.on ? ' on' : '') + (s.why ? ' warn' : ''), title: s.why || '', onclick: () => s.key && showHelp(s.key) },
        h('div', { class: 'fname' }, s.name), h('div', { class: 'fsub' }, s.sub), s.why ? h('div', { class: 'fwhy' }, s.why) : null),
    ]).filter(Boolean));
    hint.textContent = '亮的环节正在起作用，灰的是关着或被跳过。顺序是大致示意；点任一环节看说明。' + (dsd ? ' 现在是 DSD 信号：所有 DSP 都被跳过，音量由 DAC 芯片控制。' : '');
  });
  return h('div', { class: 'card' }, h('div', { class: 'card-h' }, '信号流程', h('span', { class: 'norm', id: 'flowout' })), wrap, hint);
}
