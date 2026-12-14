'use strict';
// Music 页：遥控 Mac 上的 Music.app（经 R2S 转发给 music-agent），声音经 AirPlay 2 回到 R2S → ADI-2。

const MUSIC = { st: null, err: '', conf: null, timer: 0, tab: localStorage.getItem('adi2.mtab') || 'albums', sort: localStorage.getItem('adi2.msort') || 'added', playlists: null, albums: null, results: null, q: '', album: null, albumTracks: null, artId: '', busy: false, target: localStorage.getItem('adi2.airplay') || 'NanoPi-AirPlay', els: null };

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
  E.mTitle.textContent = t ? t.name : '没有在播放';
  E.mSub.textContent = t ? t.artist : '';
  E.artist.textContent = t ? [t.artist, t.album].filter(Boolean).join(' — ') : '';
  const playing = s && s.state === 'playing';
  E.mPlay.innerHTML = playing ? '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z"/></svg>';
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
    E.mArt.style.backgroundImage = id && t.arts ? `url(${artUrl(id, 120)})` : '';
    if (MUSIC.album || MUSIC.q) drawList(); // 更新“正在播放”的高亮
  }
  // 输出
  const outs = (s && s.airplay) || [];
  const ok = outs.length === 1 && outs[0] === MUSIC.target;
  E.out.textContent = outs.length ? outs.join(' + ') : '—';
  E.outState.className = 'outstate ' + (ok ? 'ok' : 'warn');
  E.outState.textContent = ok ? 'AirPlay 无损 → R2S → RME' : '没有只输出到 ' + MUSIC.target;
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

// ---------- 浏览：搜索 / 专辑 / 播放列表 ----------
const artUrl = (id, size) => `/api/music/art?id=${encodeURIComponent(id)}&s=${size}`;
const norm = x => (x || '').toLowerCase().normalize('NFKC');
function trackRow(t, onPlay, cur, lead) {
  return h('button', { class: 'trow' + (cur ? ' cur' : ''), onclick: onPlay },
    lead != null ? h('span', { class: 'tno' }, lead) : null,
    h('div', { class: 'tmain' }, h('div', { class: 'tname' }, t.name), t.sub !== '' ? h('div', { class: 'tsub' }, t.sub ?? [t.artist, t.album].filter(Boolean).join(' — ')) : null),
    h('span', { class: 'tdur' }, t.duration ? fmtT(t.duration) : (t.n || 0) + ' 首'));
}
function albumTile(a) {
  return h('button', { class: 'atile', onclick: () => openAlbum(a) },
    h('img', { class: 'acover', loading: 'lazy', src: artUrl(a.id, 300), alt: '', onerror: e => e.target.classList.add('none') }),
    h('div', { class: 'aname' }, a.album), h('div', { class: 'aartist' }, a.artist || '—'));
}
function sortedAlbums() {
  const list = (MUSIC.albums || []).slice();
  const cmp = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' }).compare;
  if (MUSIC.sort === 'added') list.sort((a, b) => b.added - a.added);
  else if (MUSIC.sort === 'artist') list.sort((a, b) => cmp(a.artist, b.artist) || cmp(a.album, b.album));
  else if (MUSIC.sort === 'year') list.sort((a, b) => (b.year - a.year) || cmp(a.album, b.album));
  else list.sort((a, b) => cmp(a.album, b.album));
  return list;
}
async function loadAlbums(force) {
  if (MUSIC.albums && !force) return;
  try { MUSIC.albums = await mApi('cmd', { cmd: 'albums' }); } catch (e) { MUSIC.albums = []; toast('读取专辑失败：' + e.message); }
  drawList();
}
async function loadPlaylists(force) {
  if (MUSIC.playlists && !force) return;
  try { MUSIC.playlists = await mApi('cmd', { cmd: 'playlists' }); } catch (e) { MUSIC.playlists = []; toast('读取播放列表失败：' + e.message); }
  drawList();
}
async function openAlbum(a) {
  MUSIC.album = a; MUSIC.albumTracks = null; drawList();
  MUSIC.els.list.scrollTop = 0;
  try { MUSIC.albumTracks = await mApi('cmd', { cmd: 'albumTracks', arg: { album: a.album, artist: a.artist } }); } catch (e) { MUSIC.albumTracks = []; toast('读取曲目失败：' + e.message); }
  if (MUSIC.album === a) drawList();
}
let searchSeq = 0;
async function doSearch(q) {
  MUSIC.q = q; MUSIC.album = null;
  if (!q.trim()) { MUSIC.results = null; drawList(); return; }
  const seq = ++searchSeq;
  MUSIC.results = 'loading'; drawList();
  let r = [];
  try { r = await mApi('cmd', { cmd: 'search', arg: { q } }); } catch (e) { toast('搜索失败：' + e.message); }
  if (seq === searchSeq) { MUSIC.results = r; drawList(); }
}
const playAlbum = (a, id, shuffle) => mPlay('playAlbum', { album: a.album, artist: a.artist, id, shuffle: !!shuffle });

function drawList() {
  const E = MUSIC.els; if (!E) return;
  const curId = MUSIC.st && MUSIC.st.track && MUSIC.st.track.id;
  E.tabA.classList.toggle('on', MUSIC.tab === 'albums'); E.tabP.classList.toggle('on', MUSIC.tab === 'playlists');
  E.sortSel.hidden = !(MUSIC.tab === 'albums' && !MUSIC.q && !MUSIC.album);
  E.clear.hidden = !MUSIC.q;
  const L = E.list, put = (...k) => L.replaceChildren(...k.flat(Infinity).filter(Boolean));
  // 专辑详情
  if (MUSIC.album) {
    const a = MUSIC.album, tr = MUSIC.albumTracks;
    const discs = tr ? new Set(tr.map(t => t.disc)).size : 1;
    const year = a.year || (tr && tr[0] && tr[0].year);
    put(h('div', { class: 'adetail' },
        h('button', { class: 'btn sm aback', onclick: () => { MUSIC.album = null; drawList(); } }, '‹ 返回'),
        h('img', { class: 'acover big', src: artUrl(a.id, 600), alt: '', onerror: e => e.target.classList.add('none') }),
        h('div', { class: 'ainfo' },
          h('div', { class: 'atitle' }, a.album), h('div', { class: 'aartist' }, a.artist),
          h('div', { class: 'small' }, [year || null, a.n + ' 首'].filter(Boolean).join(' · ')),
          h('div', { class: 'row', style: 'margin-top:10px' },
            h('button', { class: 'btn primary', onclick: () => playAlbum(a) }, '▶ 播放'),
            h('button', { class: 'btn', onclick: () => playAlbum(a, null, true) }, '随机播放')))),
      !tr ? h('div', { class: 'hint' }, '读取曲目…') : tr.map(t => [
        discs > 1 && t.no === (tr.find(x => x.disc === t.disc) || {}).no ? h('div', { class: 'msection' }, 'Disc ' + t.disc) : null,
        trackRow({ ...t, sub: t.artist !== a.artist ? t.artist : '' }, () => playAlbum(a, t.id), t.id === curId, t.no || '·')]));
    return;
  }
  // 搜索
  if (MUSIC.q) {
    const q = norm(MUSIC.q);
    const albums = (MUSIC.albums || []).filter(a => norm(a.album).includes(q) || norm(a.artist).includes(q)).slice(0, 24);
    const res = MUSIC.results;
    put(
      h('div', { class: 'msection' }, '专辑', h('span', { class: 'small' }, albums.length ? albums.length + (albums.length === 24 ? '+' : '') : '')),
      albums.length ? h('div', { class: 'agrid' }, albums.map(albumTile)) : h('div', { class: 'hint' }, MUSIC.albums ? '没有匹配的专辑' : '读取专辑中…'),
      h('div', { class: 'msection' }, '歌曲'),
      res === 'loading' ? h('div', { class: 'hint' }, '搜索中…') : !res || !res.length ? h('div', { class: 'hint' }, '资料库里没找到这首歌') :
        res.map(t => trackRow(t, () => playAlbum({ album: t.album, artist: t.artist }, t.id), t.id === curId)));
    return;
  }
  if (MUSIC.tab === 'playlists') {
    if (!MUSIC.playlists) { put(h('div', { class: 'hint' }, '读取中…')); loadPlaylists(); return; }
    put(MUSIC.playlists.filter(p => p.n > 0).map(p => trackRow({ ...p, sub: '' }, () => mPlay('playPlaylist', { id: p.id }))));
    return;
  }
  if (!MUSIC.albums) { put(h('div', { class: 'hint' }, '读取专辑中…')); loadAlbums(); return; }
  put(h('div', { class: 'agrid' }, sortedAlbums().map(albumTile)));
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
  const tab = t => () => { MUSIC.tab = t; MUSIC.album = null; localStorage.setItem('adi2.mtab', t); if (MUSIC.q) { MUSIC.q = ''; E.q.value = ''; MUSIC.results = null; } drawList(); E.list.scrollTop = 0; };
  E.tabA = h('button', { class: 'btn sm', onclick: tab('albums') }, '专辑');
  E.tabP = h('button', { class: 'btn sm', onclick: tab('playlists') }, '播放列表');
  E.sortSel = h('select', { class: 'field', style: 'min-width:0;height:28px' },
    ...[['added', '最近添加'], ['name', '专辑名'], ['artist', '艺人'], ['year', '年份']].map(([v, t]) => h('option', { value: v }, t)));
  E.sortSel.value = MUSIC.sort;
  E.sortSel.onchange = () => { MUSIC.sort = E.sortSel.value; localStorage.setItem('adi2.msort', MUSIC.sort); drawList(); };
  E.q = h('input', { type: 'search', class: 'msearch', placeholder: '搜索专辑、歌曲、艺人', value: MUSIC.q, enterkeyhint: 'search' });
  let deb;
  E.q.addEventListener('input', () => { MUSIC.q = E.q.value; MUSIC.album = null; drawList(); clearTimeout(deb); deb = setTimeout(() => doSearch(E.q.value), 400); });
  E.clear = h('button', { class: 'mclear', title: '清除', onclick: () => { E.q.value = ''; doSearch(''); E.q.focus(); } }, '×');
  E.list = h('div', { class: 'mlist' });
  const browse = h('div', { class: 'card mbrowse' },
    h('div', { class: 'card-h' }, '资料库', h('span', { class: 'grow' }), E.sortSel, h('div', { class: 'seg' }, E.tabA, E.tabP),
      h('button', { class: 'btn sm', title: '重新读取资料库', onclick: () => { MUSIC.playlists = null; MUSIC.albums = null; loadAlbums(true); loadPlaylists(true); } }, '刷新')),
    h('div', { class: 'msearchrow' }, h('div', { class: 'msearchbox' }, h('span', { class: 'mglass' }, '⌕'), E.q, E.clear)),
    E.list);
  E.mArt = h('div', { class: 'mmart' }); E.mTitle = h('div', { class: 'tname' }); E.mSub = h('div', { class: 'tsub' });
  E.mPlay = h('button', { class: 'mbtn', onclick: e => { e.stopPropagation(); MUSIC.st && MUSIC.st.state === 'playing' ? mCmd('pause') : mPlay('play'); } });
  const mNext = h('button', { class: 'mbtn', onclick: e => { e.stopPropagation(); mCmd('next'); } }); mNext.innerHTML = next.innerHTML;
  E.mini = h('div', { class: 'miniplayer', onclick: () => now.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
    E.mArt, h('div', { class: 'tmain' }, E.mTitle, E.mSub), E.mPlay, mNext);
  MUSIC.els = E;
  requestAnimationFrame(() => { drawMusic(); drawList(); });
  loadAlbums();
  if (!MUSIC.conf) mApi('config').then(c => { MUSIC.conf = c; if (!c.configured) musicSetup(); }).catch(() => {});
  mPoll();
  return h('div', { class: 'grid2 musicgrid' }, ...(mobile() ? [browse, now, E.mini] : [now, browse]));
}
