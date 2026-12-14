'use strict';
// Music 页：遥控 Mac 上的 Music.app（经 R2S 转发给 music-agent），声音经 AirPlay 2 回到 R2S → ADI-2。

const MUSIC = { st: null, err: '', conf: null, timer: 0, tab: localStorage.getItem('adi2.mtab') || 'playlists', playlists: null, results: null, q: '', artId: '', busy: false, target: localStorage.getItem('adi2.airplay') || 'NanoPi-AirPlay', els: null };

async function mApi(path, body) {
  const r = await fetch('/api/music/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const mCmd = (cmd, arg) => mApi('cmd', { cmd, arg }).then(r => { mPoll(true); return r; }).catch(e => toast('操作失败：' + e.message));
// 播放前确认输出是 R2S（NanoPi-AirPlay），不是就先切过去
async function ensureOutput() {
  const s = MUSIC.st;
  if (!s || !s.devices || !s.devices.some(d => d.name === MUSIC.target)) return;
  if (s.airplay && s.airplay.length === 1 && s.airplay[0] === MUSIC.target) return;
  await mApi('cmd', { cmd: 'airplay', arg: { names: [MUSIC.target] } });
}
async function mPlay(cmd, arg) { try { await ensureOutput(); } catch (e) {} return mCmd(cmd, arg); }

async function mPoll(now) {
  clearTimeout(MUSIC.timer);
  if (UI.page !== 'music') return;
  try { MUSIC.st = await mApi('state'); MUSIC.err = ''; } catch (e) { MUSIC.err = e.message; }
  drawMusic();
  MUSIC.timer = setTimeout(mPoll, document.hidden ? 5000 : 1000);
}
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function drawMusic() {
  const E = MUSIC.els; if (!E) return;
  const s = MUSIC.st, t = s && s.track;
  E.err.textContent = MUSIC.err ? 'Mac 连不上：' + MUSIC.err : (s && !s.running ? 'Music 没在运行，点播放会自动打开。' : '');
  E.title.textContent = t ? t.name : '没有在播放';
  E.artist.textContent = t ? [t.artist, t.album].filter(Boolean).join(' — ') : '';
  const playing = s && s.state === 'playing';
  E.play.innerHTML = playing ? '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z"/></svg>';
  const dur = t ? t.duration : 0, pos = s && s.pos || 0;
  if (!E.seeking) { E.seek.max = Math.max(1, dur); E.seek.value = pos; }
  E.pos.textContent = fmtT(pos); E.dur.textContent = fmtT(dur);
  E.shuffle.classList.toggle('on', !!(s && s.shuffle));
  E.repeat.classList.toggle('on', !!(s && s.repeat && s.repeat !== 'off'));
  E.repeat.textContent = s && s.repeat === 'one' ? '单曲循环' : '循环';
  // 封面
  const id = t ? t.id : '';
  if (id !== MUSIC.artId) {
    MUSIC.artId = id;
    E.art.style.backgroundImage = id && t.arts ? `url(/api/music/art?id=${encodeURIComponent(id)})` : '';
    E.art.classList.toggle('empty', !(id && t.arts));
  }
  // 输出
  const outs = (s && s.airplay) || [];
  const ok = outs.length === 1 && outs[0] === MUSIC.target;
  E.out.textContent = outs.length ? outs.join(' + ') : '—';
  E.outState.className = 'outstate ' + (ok ? 'ok' : 'warn');
  E.outState.textContent = ok ? 'AirPlay 2 → R2S → RME' : '没有只输出到 ' + MUSIC.target;
  E.outBtn.hidden = ok || !s || !s.running;
  // 设备列表
  const devs = (s && s.devices) || [];
  const sig = devs.map(d => d.name).join('|');
  if (E.devSel.dataset.sig !== sig) {
    E.devSel.dataset.sig = sig;
    E.devSel.replaceChildren(...devs.map(d => h('option', { value: d.name }, d.name)));
  }
  if (document.activeElement !== E.devSel && devs.length) E.devSel.value = MUSIC.target;
}

function trackRow(t, onPlay, cur) {
  return h('button', { class: 'trow' + (cur ? ' cur' : ''), onclick: onPlay },
    h('div', { class: 'tmain' }, h('div', { class: 'tname' }, t.name), h('div', { class: 'tsub' }, [t.artist, t.album].filter(Boolean).join(' — '))),
    t.duration ? h('span', { class: 'tdur' }, fmtT(t.duration)) : h('span', { class: 'tdur' }, (t.n || 0) + ' 首'));
}
function drawList() {
  const E = MUSIC.els; if (!E) return;
  E.tabP.classList.toggle('on', MUSIC.tab === 'playlists'); E.tabS.classList.toggle('on', MUSIC.tab === 'search');
  E.searchRow.hidden = MUSIC.tab !== 'search';
  const curId = MUSIC.st && MUSIC.st.track && MUSIC.st.track.id;
  if (MUSIC.tab === 'playlists') {
    if (!MUSIC.playlists) { E.list.replaceChildren(h('div', { class: 'hint' }, '读取中…')); loadPlaylists(); return; }
    E.list.replaceChildren(...MUSIC.playlists.filter(p => p.n > 0).map(p => trackRow(p, () => mPlay('playPlaylist', { id: p.id }))));
  } else {
    if (!MUSIC.results) { E.list.replaceChildren(h('div', { class: 'hint' }, '在资料库里搜歌名、歌手或专辑。Apple Music 上的歌先在手机上“添加到资料库”就能搜到。')); return; }
    if (!MUSIC.results.length) { E.list.replaceChildren(h('div', { class: 'hint' }, '资料库里没找到。')); return; }
    E.list.replaceChildren(...MUSIC.results.map(t => trackRow(t, () => mPlay('playAlbum', { album: t.album, artist: t.artist, id: t.id }), t.id === curId)));
  }
}
async function loadPlaylists() {
  try { MUSIC.playlists = await mApi('cmd', { cmd: 'playlists' }); } catch (e) { MUSIC.playlists = []; toast('读取播放列表失败：' + e.message); }
  drawList();
}
async function doSearch(q) {
  MUSIC.q = q; if (!q.trim()) { MUSIC.results = null; drawList(); return; }
  MUSIC.els.list.replaceChildren(h('div', { class: 'hint' }, '搜索中…'));
  try { MUSIC.results = await mApi('cmd', { cmd: 'search', arg: { q } }); } catch (e) { MUSIC.results = []; toast('搜索失败：' + e.message); }
  drawList();
}

function musicSetup() {
  const url = h('input', { type: 'text', placeholder: 'http://192.168.31.223:8203', value: MUSIC.conf?.url || '' });
  const tok = h('input', { type: 'text', placeholder: MUSIC.conf?.configured ? '（已设置，留空不改）' : 'Mac 上 token 文件里的内容' });
  modal(h('div', { class: 'dlg' }, h('h3', {}, '连接 Mac 上的 Music'),
    h('p', { class: 'small' }, '先在 Mac 上安装 music-agent（见 README）。'),
    h('div', { class: 'kv-list', style: 'margin-top:10px' }, h('span', { class: 'lbl' }, '地址'), url, h('span', { class: 'lbl' }, '密钥'), tok),
    h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: closeModal }, '取消'),
      h('button', { class: 'btn primary', onclick: async () => { MUSIC.conf = await mApi('config', { url: url.value, token: tok.value.trim() }); closeModal(); MUSIC.playlists = null; render(); mPoll(); } }, '保存'))));
}

function pageMusic() {
  const E = {};
  E.art = h('div', { class: 'mart empty' });
  E.title = h('div', { class: 'mtitle' }); E.artist = h('div', { class: 'martist' });
  E.err = h('div', { class: 'anaerr' });
  E.seek = h('input', { type: 'range', class: 'mseek', min: 0, max: 1, step: 1, value: 0 });
  E.seek.addEventListener('pointerdown', () => E.seeking = true);
  E.seek.addEventListener('change', () => { E.seeking = false; mCmd('seek', { v: +E.seek.value }); });
  E.pos = h('span', { class: 'small' }); E.dur = h('span', { class: 'small' });
  const prev = h('button', { class: 'mbtn', onclick: () => mCmd('prev') }); prev.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zm3.5 7L19 5v14z"/></svg>';
  const next = h('button', { class: 'mbtn', onclick: () => mCmd('next') }); next.innerHTML = '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM5 5l9.5 7L5 19z"/></svg>';
  E.play = h('button', { class: 'mbtn big', onclick: () => MUSIC.st && MUSIC.st.state === 'playing' ? mCmd('pause') : mPlay('play') });
  E.shuffle = h('button', { class: 'btn sm', onclick: () => mCmd('shuffle', { v: !(MUSIC.st && MUSIC.st.shuffle) }) }, '随机');
  E.repeat = h('button', { class: 'btn sm', onclick: () => { const r = MUSIC.st && MUSIC.st.repeat; mCmd('repeat', { v: r === 'off' ? 'all' : r === 'all' ? 'one' : 'off' }); } }, '循环');
  // RME 音量（当前活动输出）
  const volOut = () => activeOutAddr() || 3;
  const vk = knob({ label: 'RME 音量', get: () => P(volOut(), 12, -300), set: v => setVolume(volOut(), v), min: -1145, max: 60, step: 5, fmt: v => fmt1(v / 10) + ' dB', size: 46, dis: () => !!P(volOut(), 13, 0), parse: x => parseFloat(x) * 10 });
  E.out = h('span', { class: 'mout' }); E.outState = h('span', { class: 'outstate' });
  E.outBtn = h('button', { class: 'btn sm', onclick: () => mCmd('airplay', { names: [MUSIC.target] }) }, '只输出到 R2S');
  E.devSel = h('select', { class: 'field', title: '默认输出设备' });
  E.devSel.onchange = () => { MUSIC.target = E.devSel.value; localStorage.setItem('adi2.airplay', MUSIC.target); drawMusic(); };
  const now = h('div', { class: 'card mnow' },
    h('div', { class: 'card-h' }, 'Now Playing', h('span', { class: 'norm' }, 'Mac Studio · Music'), h('span', { class: 'grow' }),
      h('button', { class: 'btn sm', onclick: musicSetup }, '连接设置')),
    h('div', { class: 'card-b mnowb' },
      E.art,
      h('div', { class: 'minfo' }, E.title, E.artist),
      h('div', { class: 'mprog' }, E.pos, E.seek, E.dur),
      h('div', { class: 'mctl' }, E.shuffle, prev, E.play, next, E.repeat),
      h('div', { class: 'mfoot' },
        vk,
        h('div', { class: 'mouts' },
          h('div', { class: 'row' }, h('span', { class: 'lbl' }, '输出'), E.out, E.outState),
          h('div', { class: 'row' }, h('span', { class: 'lbl' }, '默认'), E.devSel, E.outBtn))),
      E.err));
  // 浏览
  E.tabP = h('button', { class: 'btn sm', onclick: () => { MUSIC.tab = 'playlists'; localStorage.setItem('adi2.mtab', 'playlists'); drawList(); } }, '播放列表');
  E.tabS = h('button', { class: 'btn sm', onclick: () => { MUSIC.tab = 'search'; localStorage.setItem('adi2.mtab', 'search'); drawList(); setTimeout(() => E.q.focus(), 0); } }, '搜索');
  E.q = h('input', { type: 'search', class: 'msearch', placeholder: '歌名 / 歌手 / 专辑', value: MUSIC.q });
  let deb; E.q.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => doSearch(E.q.value), 450); });
  E.searchRow = h('div', { class: 'msearchrow' }, E.q);
  E.list = h('div', { class: 'mlist' });
  const browse = h('div', { class: 'card mbrowse' },
    h('div', { class: 'card-h' }, '资料库', h('span', { class: 'grow' }), h('div', { class: 'seg' }, E.tabP, E.tabS),
      h('button', { class: 'btn sm', title: '重新读取播放列表', onclick: () => { MUSIC.playlists = null; drawList(); } }, '刷新')),
    E.searchRow, E.list);
  MUSIC.els = E;
  requestAnimationFrame(() => { drawMusic(); drawList(); });
  if (!MUSIC.conf) mApi('config').then(c => { MUSIC.conf = c; if (!c.configured) musicSetup(); }).catch(() => {});
  mPoll();
  return h('div', { class: 'grid2 musicgrid' }, now, browse);
}
