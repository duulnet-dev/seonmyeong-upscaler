// 선명 AI 배경화면 업스케일러 v2 — 웹앱판 화면 (윈도우 v2와 같은 배치·규칙)
import * as C from './core.js';
import * as U from './upscale.js';
import * as Q from './quote.js';
import * as FX from './fx.js';
import * as S from './sync.js';

const $ = id => document.getElementById(id);
const P = 'w4kup.';
const lsGet = (k, d) => { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) { } };
const EXT = /\.(jpe?g|png|webp|bmp|tiff?|gif|avif)$/i;
const qkey = name => name.toLowerCase();

// ---------------------------------------------------------------- 상태
const DEF = { targets: ['land4k', 'port4k'], customs: [], noise: 1, fmt: 'jpg', quality: 90, crop: 'auto', model: 'photo' };
let st = Object.assign({}, DEF, S.data.settings && S.data.settings.updatedAt ? S.data.settings : lsGet('settings', {}));
delete st.updatedAt;
let settingsAt = (S.data.settings && S.data.settings.updatedAt) || 0;
const local = Object.assign({ out: 'dl', tab: 'size', view: 'crop' }, lsGet('local', {}));
const items = []; let sel = null, cardKey = null, running = null, idSeq = 1;
let K = null; // 한→영 모듈 (처음 쓸 때 불러옴)
let kSel = null; // 선택된 글자 칸 id

function saveSettings() {
  lsSet('settings', st);
  const now = Date.now(); settingsAt = now;
  S.touch('settings', null, { ...st });
}
const saveLocal = () => lsSet('local', local);

// ---------------------------------------------------------------- 작은 도우미
let toastT = 0;
function toast(msg, ms = 3200) { const t = $('toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', ms); }
function seg(id, attr, val, onPick) {
  const el = $(id);
  const set = v => el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset[attr] == v));
  set(val);
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; set(b.dataset[attr]); onPick(b.dataset[attr]); });
  return set;
}
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
const ctx2 = c => c.getContext('2d', { willReadFrequently: true });

// 고품질 크기 바꾸기 (줄일 때는 절반씩 나눠 줄여 계단 현상 방지)
function resizeTo(src, sx, sy, sw, sh, w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let cur = src, cx = sx, cy = sy, cw = sw, ch = sh;
  while (cw / 2 >= w * 1.02 && ch / 2 >= h * 1.02) {
    const nw = Math.round(cw / 2), nh = Math.round(ch / 2), c = canvas(nw, nh), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(cur, cx, cy, cw, ch, 0, 0, nw, nh);
    cur = c; cx = 0; cy = 0; cw = nw; ch = nh;
  }
  const c = canvas(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, cx, cy, cw, ch, 0, 0, w, h);
  return c;
}
// 노이즈 제거 (가장자리 지키는 양방향 필터 — v2 노이즈 약/중/강에 해당)
function denoise(c, level) {
  if (!level) return c;
  const w = c.width, h = c.height, g = ctx2(c), id = g.getImageData(0, 0, w, h), s = id.data, o = new Uint8ClampedArray(s);
  const r = level >= 3 ? 3 : 2, sr = [0, 14, 24, 38][level], ss = r * 0.8, inv = -1 / (2 * sr * sr), wsp = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) wsp.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * ss * ss))]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, R = s[i], G = s[i + 1], B = s[i + 2]; let a = 0, b = 0, cc = 0, ws = 0;
    for (const [dx, dy, sp] of wsp) {
      const xx = Math.min(w - 1, Math.max(0, x + dx)), yy = Math.min(h - 1, Math.max(0, y + dy)), j = (yy * w + xx) * 4;
      const d = (s[j] - R) ** 2 + (s[j + 1] - G) ** 2 + (s[j + 2] - B) ** 2, wt = sp * Math.exp(d * inv / 3);
      a += s[j] * wt; b += s[j + 1] * wt; cc += s[j + 2] * wt; ws += wt;
    }
    o[i] = a / ws; o[i + 1] = b / ws; o[i + 2] = cc / ws;
  }
  id.data.set(o); g.putImageData(id, 0, 0); return c;
}

// ---------------------------------------------------------------- 크기 목록
function allTargets() { return [...C.SIZES.map(s => s.key), ...st.customs]; }
function chosen() { return allTargets().filter(k => st.targets.includes(k)).map(C.sizeOf).filter(Boolean); }
function renderSizes() {
  const box = $('sizeList'); box.innerHTML = '';
  for (const k of allTargets()) {
    const s = C.sizeOf(k), l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" ${st.targets.includes(k) ? 'checked' : ''}> <span>${s.name}</span><small>${s.mul ? '×' + s.mul : s.w + '×' + s.h}</small>`;
    if (s.custom) { const d = document.createElement('button'); d.className = 'del'; d.title = '지우기'; d.textContent = '✕'; d.onclick = e => { e.preventDefault(); st.customs = st.customs.filter(x => x !== k); st.targets = st.targets.filter(x => x !== k); saveSettings(); renderSizes(); refresh(); }; l.append(d); }
    l.querySelector('input').onchange = e => { st.targets = e.target.checked ? [...new Set([...st.targets, k])] : st.targets.filter(x => x !== k); saveSettings(); refresh(); };
    box.append(l);
  }
}
$('addCustom').onclick = () => {
  const w = Math.min(16384, Math.max(64, +$('cw').value | 0)), h = Math.min(16384, Math.max(64, +$('ch').value | 0)), k = `custom_${w}x${h}`;
  if (!st.customs.includes(k)) st.customs.push(k);
  if (!st.targets.includes(k)) st.targets.push(k);
  saveSettings(); renderSizes(); refresh();
};

// ---------------------------------------------------------------- 이미지 목록
async function addFiles(files) {
  const list = [...files].filter(f => f.type.startsWith('image/') || EXT.test(f.name));
  if (!list.length) return toast('이미지 파일이 없어요 (JPG·PNG·WebP·BMP)');
  for (const f of list) {
    if (items.some(it => it.name === f.name && it.size === f.size)) continue;
    const it = { id: idSeq++, file: f, name: f.name, size: f.size, base: f.name.replace(/\.[^.]+$/, ''), status: 'wait', prog: 0, manual: {}, results: {}, spec: Q.newSpec() };
    const saved = S.data.quotes[qkey(f.name)]; if (saved) Object.assign(it.spec, stripMeta(saved));
    items.push(it); renderList();
    try {
      it.bitmap = await createImageBitmap(f);
      it.w = it.bitmap.width; it.h = it.bitmap.height;
      const k = Math.min(1, 160 / Math.max(it.w, it.h)), tc = canvas(it.w * k, it.h * k); tc.getContext('2d').drawImage(it.bitmap, 0, 0, tc.width, tc.height);
      it.thumb = tc.toDataURL('image/jpeg', 0.8);
    } catch (e) { it.status = 'fail'; it.err = '열 수 없는 형식'; }
    renderList();
    if (!sel && it.bitmap) select(it.id);
  }
  refresh();
}
const stripMeta = o => { const c = { ...o }; delete c.updatedAt; return c; };
function statusOf(it) {
  if (it.status === 'run') return [`처리 중 ${Math.round(it.prog * 100)}%`, 'run'];
  if (it.status === 'done') return ['완료', 'done'];
  if (it.status === 'fail') return [it.err || '실패', 'fail'];
  if (it.bitmap) { const t = chosen(); if (t.some(s => { const tt = C.targetDims(s, it.w, it.h); return C.needScale(C.cropRect(s, it.w, it.h, 'center'), tt) > 8; })) return ['⚠ 원본 작음', 'warn']; }
  return ['대기', ''];
}
function renderList() {
  const ul = $('list'); ul.innerHTML = '';
  for (const it of items) {
    const li = document.createElement('li'); li.className = it.id === sel ? 'sel' : ''; li.dataset.id = it.id;
    const [s, cls] = statusOf(it);
    li.innerHTML = `<img alt="" src="${it.thumb || ''}"><div><div class="nm"></div><small>${it.w ? it.w + '×' + it.h : '읽는 중'}</small></div><div class="st ${cls}">${s}</div>`;
    li.querySelector('.nm').textContent = it.name;
    li.onclick = () => select(it.id);
    ul.append(li);
  }
  $('cnt').textContent = items.length + '개';
}
function select(id) {
  sel = id; renderList(); const it = cur(); kSel = null;
  if (it) loadSpecUI(it.spec);
  if (it && !it.sal && it.bitmap) C.saliency(it.bitmap).then(s => { it.sal = s; refresh(); }).catch(() => { });
  refresh(); renderK();
}
const cur = () => items.find(i => i.id === sel);
function removeSel() {
  if (running) return; const i = items.findIndex(x => x.id === sel); if (i < 0) return;
  const [it] = items.splice(i, 1); Object.values(it.results).forEach(r => URL.revokeObjectURL(r.url));
  sel = items[Math.min(i, items.length - 1)]?.id ?? null; renderList(); select(sel);
}
$('fileIn').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('dirIn').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('folderBtn').onclick = () => $('dirIn').click();
$('drop').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fileIn').click(); } };
['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); $('drop').classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) $('drop').classList.remove('over'); }));
document.addEventListener('drop', e => { if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });
document.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) addFiles(f); });
$('clearBtn').onclick = () => { if (running) return; items.splice(0).forEach(it => Object.values(it.results).forEach(r => URL.revokeObjectURL(r.url))); sel = null; renderList(); refresh(); renderK(); };

// ---------------------------------------------------------------- 탭·설정 UI
function setTab(t) {
  local.tab = t; saveLocal();
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t));
  if (t === 'quote') renderStyleGrid();
  drawStage();
}
document.querySelector('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.t); };
let setView = seg('viewSeg', 'v', local.view, v => { local.view = v; saveLocal(); drawStage(); });
let setCrop = seg('cropSeg', 'c', st.crop, v => { st.crop = v; saveSettings(); refresh(); });
let setNoise = seg('noiseSeg', 'n', st.noise, v => { st.noise = +v; saveSettings(); });
let setFmt = seg('fmtSeg', 'f', st.fmt, v => { st.fmt = v; saveSettings(); $('qRow').style.display = v === 'jpg' ? '' : 'none'; refresh(); });
$('quality').value = st.quality; $('qv').textContent = st.quality;
$('quality').oninput = e => { st.quality = +e.target.value; $('qv').textContent = st.quality; };
$('quality').onchange = () => { saveSettings(); estimate(); };
$('model').value = st.model; $('model').onchange = e => { st.model = e.target.value; saveSettings(); };
$('outSel').value = local.out;
$('outSel').onchange = async e => {
  local.out = e.target.value; saveLocal();
  if (local.out === 'dir') await pickDir();
  if (local.out === 'drive' && !S.isOn()) { toast('구글 드라이브에 연결할게요. 결과는 드라이브 「선명업스케일러/결과」 폴더에 올라가요.'); S.connect().catch(() => { }); }
};
$('outBtn').onclick = () => { $('outSel').value = 'dir'; $('outSel').onchange({ target: $('outSel') }); };
function applySettingsUI() {
  setCrop(st.crop); setNoise(st.noise); setFmt(st.fmt); $('qRow').style.display = st.fmt === 'jpg' ? '' : 'none';
  $('quality').value = st.quality; $('qv').textContent = st.quality; $('model').value = st.model; renderSizes();
}

// ---------------------------------------------------------------- 저장 폴더 (PC 크롬·엣지)
let dirHandle = null;
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('w4kup', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function kvGet(k) { const db = await idb(); return new Promise(res => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }); }
async function kvSet(k, v) { const db = await idb(); return new Promise(res => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = res; }); }
async function pickDir() {
  if (self.W4K_DESK) {   // EXE판: 윈도우 폴더 고르기 창
    const d = await W4K_DESK.pickDir();
    if (d) toast('저장 폴더: ' + d); else if (!(await W4K_DESK.outDir())) { local.out = 'dl'; $('outSel').value = 'dl'; saveLocal(); }
    return;
  }
  if (!self.showDirectoryPicker) { toast('이 기기 브라우저는 폴더 고르기를 지원하지 않아요. 다운로드 폴더에 저장할게요.'); local.out = 'dl'; $('outSel').value = 'dl'; saveLocal(); return; }
  try { dirHandle = await showDirectoryPicker({ id: 'w4kup-out', mode: 'readwrite' }); await kvSet('dir', dirHandle); toast('저장 폴더: ' + dirHandle.name); }
  catch (e) { if (!dirHandle) { local.out = 'dl'; $('outSel').value = 'dl'; saveLocal(); } }
}
kvGet('dir').then(h => { if (h) dirHandle = h; }).catch(() => { });
async function fileExists(name) { if (!dirHandle) return false; try { await dirHandle.getFileHandle(name); return true; } catch (e) { return false; } }
async function saveBlob(blob, name, used) {
  if (self.W4K_DESK && local.out !== 'drive') return W4K_DESK.save(blob, name, local.out === 'dir');   // 겹치는 이름은 프로그램이 _2, _3 을 붙임
  // 같은 이름이 있으면 _2, _3 … 을 붙인다 (원본·기존 결과는 덮어쓰지 않음)
  const m = /^(.*)(\.[^.]+)$/.exec(name); let n = name, i = 2;
  while (used.has(n.toLowerCase()) || (local.out === 'dir' && await fileExists(n))) n = `${m[1]}_${i++}${m[2]}`;
  used.add(n.toLowerCase());
  if (local.out === 'dir' && dirHandle) {
    if ((await dirHandle.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await dirHandle.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('폴더 쓰기 허락이 필요해요');
    const fh = await dirHandle.getFileHandle(n, { create: true }), w = await fh.createWritable(); await w.write(blob); await w.close();
  } else if (local.out === 'drive') {
    await S.uploadImage(blob, n);
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = n; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  return n;
}

// ---------------------------------------------------------------- 미리보기
const cv = $('cv'), stage = $('stage');
let view = null; // 그린 위치 정보 (끌기용)
function targetsFor(it) {
  if (it && it.k2e && it.k2e.on) return [C.ko2enSize(it.w, it.h)];
  return chosen();
}
function curSize(it) { const ts = targetsFor(it); return ts.find(s => s.key === cardKey) || ts[0]; }
function cropOf(it, s) { return C.cropRect(s, it.w, it.h, st.crop, it.sal, it.manual[s.key]); }
function renderCards() {
  const it = cur(), box = $('cards'); box.innerHTML = '';
  if (!it || !it.bitmap) return;
  const ts = targetsFor(it); if (!ts.find(s => s.key === cardKey)) cardKey = ts[0]?.key;
  for (const s of ts) {
    const t = C.targetDims(s, it.w, it.h), need = C.needScale(cropOf(it, s), t), [ql, qc] = C.quality(need), k = 40 / Math.max(t.w, t.h);
    const d = document.createElement('button'); d.className = 'card' + (s.key === cardKey ? ' on' : '');
    d.innerHTML = `<div class="sh" style="width:${Math.max(8, t.w * k)}px;height:${Math.max(8, t.h * k)}px"></div><b>${s.name}</b><small>${t.w}×${t.h}</small><small class="q-${qc}">${ql} · ${need.toFixed(1)}배</small>`;
    d.onclick = () => { cardKey = s.key; renderCards(); drawStage(); info(); };
    box.append(d);
  }
}
function info() {
  const it = cur(), el = $('info');
  if (!it) { el.textContent = '원본 이미지를 추가하세요'; return; }
  if (!it.bitmap) { el.textContent = it.err || '읽는 중…'; return; }
  const s = curSize(it); if (!s) { el.textContent = '오른쪽에서 크기를 하나 이상 고르세요'; return; }
  const t = C.targetDims(s, it.w, it.h), c = cropOf(it, s), need = C.needScale(c, t);
  el.innerHTML = `원본 ${it.w}×${it.h} → 크롭 ${c.w}×${c.h} → ${need > 1 ? 'AI 확대' : '줄이기'} → 최종 <b style="color:var(--ink)">${t.w}×${t.h}</b> (필요 배율 ${need.toFixed(2)}배)`;
}
function fitStage() {
  const r = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
  cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
  return dpr;
}
let drawSeq = 0;
async function drawStage() {
  const my = ++drawSeq, it = cur(), dpr = fitStage(), g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H); view = null;
  $('empty').style.display = it && it.bitmap ? 'none' : '';
  if (!it || !it.bitmap) return;
  // 한→영 탭: 이미지 전체 + 글자 칸
  if (local.tab === 'k2e') return drawK(g, W, H, it, dpr);
  const s = curSize(it); if (!s) { $('empty').style.display = ''; $('empty').textContent = '오른쪽에서 크기를 하나 이상 고르세요'; return; }
  const c = cropOf(it, s), t = C.targetDims(s, it.w, it.h), pad = 16 * dpr;
  const res = it.results[s.key];
  if (local.view === 'cmp' && res) {
    // 전후 비교: 왼쪽 = 원본을 그냥 늘린 것, 오른쪽 = 결과
    const k = Math.min((W - pad * 2) / t.w, (H - pad * 2) / t.h), w = t.w * k, h = t.h * k, x = (W - w) / 2, y = (H - h) / 2;
    if (!res.img) { res.img = new Image(); res.img.src = res.url; await res.img.decode().catch(() => { }); if (my !== drawSeq) return; }
    const split = x + w * (it.cmp ?? 0.5);
    g.save(); g.imageSmoothingEnabled = false; g.drawImage(it.bitmap, c.x, c.y, c.w, c.h, x, y, w, h); g.restore();
    g.save(); g.beginPath(); g.rect(split, y, x + w - split, h); g.clip(); g.drawImage(res.img, x, y, w, h); g.restore();
    g.fillStyle = '#fff'; g.fillRect(split - dpr, y, 2 * dpr, h);
    g.font = `${12 * dpr}px Pretendard`; g.fillStyle = '#000a'; g.fillRect(x + 8 * dpr, y + 8 * dpr, 60 * dpr, 22 * dpr); g.fillRect(x + w - 68 * dpr, y + 8 * dpr, 60 * dpr, 22 * dpr);
    g.fillStyle = '#fff'; g.fillText('원본', x + 16 * dpr, y + 23 * dpr); g.fillText('AI 결과', x + w - 60 * dpr, y + 23 * dpr);
    view = { mode: 'cmp', x, y, w, h };
    return;
  }
  const showQuote = local.tab === 'quote' && Q.hasText(it.spec);
  if (showQuote) {
    // 문구 미리보기: 크롭한 화면에 글자를 실제처럼 얹어 보여 줌
    const k = Math.min((W - pad * 2) / t.w, (H - pad * 2) / t.h), w = Math.round(t.w * k), h = Math.round(t.h * k), x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
    const fr = resizeTo(it.bitmap, c.x, c.y, c.w, c.h, w, h);
    Q.ensurePlace(it.spec, s.key, fr);
    await Q.renderQuote(ctx2(fr), w, h, it.spec, s.key);
    if (my !== drawSeq) return;
    g.drawImage(fr, x, y);
    const bb = it.spec.style ? Q.styleBox(it.spec, s.key) : (() => { const b = Q.textBBox(Q.blocksFor(it.spec, s.key, w, h)); return b && [b[0] / w, b[1] / h, b[2] / w, b[3] / h]; })();
    if (bb) { g.setLineDash([5 * dpr, 4 * dpr]); g.strokeStyle = '#2ad1ff'; g.lineWidth = dpr; g.strokeRect(x + bb[0] * w, y + bb[1] * h, bb[2] * w, bb[3] * h); g.setLineDash([]); }
    view = { mode: 'quote', x, y, w, h, key: s.key };
    return;
  }
  // 크롭 미리보기: 전체 이미지 + 잘릴 곳 어둡게
  const k = Math.min((W - pad * 2) / it.w, (H - pad * 2) / it.h), w = it.w * k, h = it.h * k, x = (W - w) / 2, y = (H - h) / 2;
  g.imageSmoothingQuality = 'high'; g.drawImage(it.bitmap, x, y, w, h);
  const rx = x + c.x * k, ry = y + c.y * k, rw = c.w * k, rh = c.h * k;
  g.fillStyle = 'rgba(0,0,0,.58)';
  g.fillRect(x, y, w, ry - y); g.fillRect(x, ry + rh, w, y + h - ry - rh); g.fillRect(x, ry, rx - x, rh); g.fillRect(rx + rw, ry, x + w - rx - rw, rh);
  g.setLineDash([6 * dpr, 4 * dpr]); g.strokeStyle = '#2ad1ff'; g.lineWidth = 1.5 * dpr; g.strokeRect(rx, ry, rw, rh); g.setLineDash([]);
  g.font = `600 ${12 * dpr}px Pretendard`; const lab = `${s.name} ${t.w}×${t.h}`, lw = g.measureText(lab).width + 14 * dpr;
  g.fillStyle = '#2ad1ff'; g.fillRect(rx, Math.max(0, ry - 22 * dpr), lw, 20 * dpr); g.fillStyle = '#04121a'; g.fillText(lab, rx + 7 * dpr, Math.max(0, ry - 22 * dpr) + 14 * dpr);
  if (st.crop === 'manual' && !s.mul && !s.nocrop) { g.fillStyle = '#fff'; g.font = `${12 * dpr}px Pretendard`; g.fillText('끌어서 위치 조정', rx + 8 * dpr, ry + rh - 10 * dpr); }
  view = { mode: 'crop', x, y, k, key: s.key, c };
  if (local.view === 'cmp' && !res) { g.fillStyle = '#000a'; g.fillRect(W / 2 - 150 * dpr, H - 46 * dpr, 300 * dpr, 30 * dpr); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText('배경화면을 만든 뒤 전후 비교를 볼 수 있어요', W / 2, H - 26 * dpr); g.textAlign = 'start'; }
}
new ResizeObserver(debounce(() => drawStage(), 60)).observe(stage);

// 끌기: 크롭 직접 조정 / 문구 옮기기 / 전후 비교 선 / 한→영 글자 칸
let drag = null;
function stagePt(e) { const r = cv.getBoundingClientRect(), dpr = cv.width / r.width; return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]; }
cv.addEventListener('pointerdown', e => {
  const it = cur(); if (!it || !view) return; const [px, py] = stagePt(e);
  if (view.mode === 'k2e') return kDown(e, px, py);
  if (view.mode === 'crop' && st.crop !== 'manual') { toast('크롭 위치를 직접 옮기려면 위에서 「직접 조정」을 누르세요', 2200); return; }
  drag = { px, py, it, key: view.key, start: view.mode === 'crop' ? { ...view.c } : null };
  cv.setPointerCapture(e.pointerId);
  if (view.mode === 'cmp') { it.cmp = Math.min(1, Math.max(0, (px - view.x) / view.w)); drawStage(); }
});
cv.addEventListener('pointermove', e => {
  if (!drag) { if (view && view.mode === 'k2e') kHover(e); return; }
  const [px, py] = stagePt(e), it = drag.it;
  if (view.mode === 'cmp') { it.cmp = Math.min(1, Math.max(0, (px - view.x) / view.w)); drawStage(); return; }
  if (view.mode === 'k2e') return kMove(px, py);
  if (view.mode === 'crop') {
    const dx = (px - drag.px) / view.k, dy = (py - drag.py) / view.k, c = drag.start;
    it.manual[drag.key] = { x: Math.max(0, Math.min(it.w - c.w, c.x + dx)) / it.w, y: Math.max(0, Math.min(it.h - c.h, c.y + dy)) / it.h };
    drawStageSoon(); return;
  }
  if (view.mode === 'quote') {
    Q.movePlace(it.spec, drag.key, (px - drag.px) / view.w, (py - drag.py) / view.h); drag.px = px; drag.py = py; drawStageSoon();
  }
});
cv.addEventListener('pointerup', () => { if (drag) { const it = drag.it, m = view && view.mode; drag = null; if (m === 'crop') refresh(); if (m === 'quote') saveSpec(it); if (m === 'k2e') kUp(); } });
cv.addEventListener('dblclick', e => { if (view && view.mode === 'k2e') kDbl(e); });
let rafP = 0; function drawStageSoon() { if (rafP) return; rafP = requestAnimationFrame(() => { rafP = 0; drawStage(); }); }

// ---------------------------------------------------------------- 문구 넣기
const qf = id => $(id);
function fillFontSel(sel, list) { sel.innerHTML = list.map(f => `<option value="${f.key}">${f.label}</option>`).join(''); }
function fillWeights(sel, fi, w) { sel.innerHTML = fi.weights.map(x => `<option value="${x}">${Q.WEIGHT_NAMES[x] || x}</option>`).join(''); sel.value = fi.weights.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a); }
fillFontSel(qf('qFont'), Q.FONTS); fillFontSel(qf('qSubFont'), Q.FONTS);
qf('qGroup').innerHTML += FX.GROUPS.map(g => `<option>${g}</option>`).join('');
let setQAlign = seg('qAlign', 'a', 'auto', v => editSpec(s => { s.align = v; s.places = {}; }));
function loadSpecUI(s) {
  qf('qMain').value = s.main; qf('qSub').value = s.sub; qf('qAdapt').checked = s.adapt !== false;
  qf('qFont').value = s.font; fillWeights(qf('qWeight'), Q.FONT_BY_KEY[s.font], s.weight); qf('qItalic').checked = s.italic; qf('qUpper').checked = s.upper;
  qf('qSubFont').value = s.sub_font; fillWeights(qf('qSubWeight'), Q.FONT_BY_KEY[s.sub_font], s.sub_weight); qf('qSubItalic').checked = s.sub_italic; qf('qSubUpper').checked = s.sub_upper;
  setQAlign(s.align);
  if (s.color) qf('qColor').value = s.color; if (s.sub_color) qf('qSubColor').value = s.sub_color; qf('qOutColor').value = s.outline_color || '#000000';
  const sl = (id, v, txt) => { qf(id).value = v; qf(id + 'V').textContent = txt; };
  sl('qSize', Math.round(s.size * 1000), Math.round(s.size * 1000)); sl('qRatio', Math.round(s.sub_ratio * 100), Math.round(s.sub_ratio * 100) + '%');
  sl('qLine', Math.round(s.line_h * 100), Math.round(s.line_h * 100) + '%'); sl('qTrack', Math.round(s.tracking * 100), Math.round(s.tracking * 100) + '%');
  sl('qShadow', s.shadow < 0 ? 40 : Math.round(s.shadow * 100), s.shadow < 0 ? '자동' : Math.round(s.shadow * 100));
  sl('qOutline', Math.round(s.outline * 100), Math.round(s.outline * 100) + '%');
  markStyle();
}
const saveSpec = debounce(it => { S.touch('quotes', qkey(it.name), Q.hasText(it.spec) ? it.spec : null); }, 700);
function editSpec(f, redrawGrid) { const it = cur(); if (!it) return; f(it.spec); saveSpec(it); drawStageSoon(); if (redrawGrid) gridSoon(); }
const textChanged = debounce(() => editSpec(s => { s.places = {}; }, true), 250);
qf('qMain').oninput = () => { const it = cur(); if (it) it.spec.main = qf('qMain').value; textChanged(); };
qf('qSub').oninput = () => { const it = cur(); if (it) it.spec.sub = qf('qSub').value; textChanged(); };
qf('qAdapt').onchange = e => editSpec(s => s.adapt = e.target.checked);
qf('qFont').onchange = e => editSpec(s => { s.font = e.target.value; s.style = ''; fillWeights(qf('qWeight'), Q.FONT_BY_KEY[s.font], s.weight); s.weight = +qf('qWeight').value; s.places = {}; markStyle(); });
qf('qSubFont').onchange = e => editSpec(s => { s.sub_font = e.target.value; s.style = ''; fillWeights(qf('qSubWeight'), Q.FONT_BY_KEY[s.sub_font], s.sub_weight); s.sub_weight = +qf('qSubWeight').value; s.places = {}; markStyle(); });
qf('qWeight').onchange = e => editSpec(s => s.weight = +e.target.value);
qf('qSubWeight').onchange = e => editSpec(s => s.sub_weight = +e.target.value);
for (const [id, k] of [['qItalic', 'italic'], ['qUpper', 'upper'], ['qSubItalic', 'sub_italic'], ['qSubUpper', 'sub_upper']]) qf(id).onchange = e => editSpec(s => { s[k] = e.target.checked; s.places = {}; });
qf('qColor').oninput = e => editSpec(s => s.color = e.target.value);
qf('qSubColor').oninput = e => editSpec(s => s.sub_color = e.target.value);
qf('qOutColor').oninput = e => editSpec(s => s.outline_color = e.target.value);
qf('qAutoColor').onclick = () => editSpec(s => { s.color = ''; s.sub_color = ''; s.shadow = -1; loadSpecUI(s); });
for (const [id, k, div, fmt, replace] of [['qSize', 'size', 1000, v => v, 1], ['qRatio', 'sub_ratio', 100, v => v + '%', 1], ['qLine', 'line_h', 100, v => v + '%', 1], ['qTrack', 'tracking', 100, v => v + '%', 1], ['qShadow', 'shadow', 100, v => v, 0], ['qOutline', 'outline', 100, v => v + '%', 0]]) {
  qf(id).oninput = e => { const v = +e.target.value; qf(id + 'V').textContent = fmt(v); editSpec(s => { s[k] = v / div; if (replace && !s.style) s.places = {}; }); };
}
qf('qShadowV').ondblclick = () => editSpec(s => { s.shadow = -1; qf('qShadowV').textContent = '자동'; });
qf('qReset').onclick = () => editSpec(s => { s.places = {}; });
qf('qClear').onclick = () => editSpec(s => { s.main = ''; s.sub = ''; s.places = {}; loadSpecUI(s); }, true);
qf('qAll').onclick = () => {
  const it = cur(); if (!it) return;
  for (const o of items) if (o !== it) { o.spec = JSON.parse(JSON.stringify(it.spec)); o.spec.places = {}; saveSpec.call(null, o); S.touch('quotes', qkey(o.name), Q.hasText(o.spec) ? o.spec : null); }
  toast(`문구를 ${items.length - 1}장에 똑같이 넣었어요 (자리는 사진마다 다시 골라요)`);
};
function frameOf(it, w = 480) {
  const s = curSize(it) || C.sizeOf('land4k'), c = cropOf(it, s), k = w / Math.max(c.w, c.h);
  return resizeTo(it.bitmap, c.x, c.y, c.w, c.h, c.w * k, c.h * k);
}
// 자동 디자인: 사진 분위기에 맞는 스타일 + 글꼴 짝 + 빈 자리
let sugg = [], suggI = 0;
async function autoDesign(next) {
  const it = cur(); if (!it || !it.bitmap) return toast('먼저 이미지를 추가하세요');
  if (!Q.hasText(it.spec)) { it.spec.main = qf('qMain').value || "You don't have to bloom all at once"; qf('qMain').value = it.spec.main; }
  const fr = frameOf(it, 320), d = ctx2(fr).getImageData(0, 0, fr.width, fr.height).data;
  if (!next || !sugg.length) { sugg = FX.suggest(d, fr.width, fr.height); suggI = 0; } else suggI++;
  editSpec(s => {
    s.style = sugg[suggI % sugg.length]; s.variant = next ? (s.variant || 0) + 1 : 0;
    if (!s.style) Q.applyTheme(s, (s.theme || 0) + (next ? 1 : 0));
    s.color = ''; s.sub_color = ''; s.shadow = -1; s.places = {};
  }, true);
  loadSpecUI(it.spec);
}
qf('qAuto').onclick = () => autoDesign(false);
qf('qNext').onclick = () => autoDesign(true);
qf('qGroup').onchange = () => renderStyleGrid();
function markStyle() { const it = cur(), k = it ? it.spec.style || '' : ''; $('styleGrid').querySelectorAll('.stb').forEach(b => b.classList.toggle('on', b.dataset.k === k)); }
let gridSeq = 0;
const gridSoon = debounce(() => { if (local.tab === 'quote') renderStyleGrid(); }, 600);
async function renderStyleGrid() {
  const my = ++gridSeq, grid = $('styleGrid'), grp = qf('qGroup').value, it = cur();
  const list = [{ key: '', label: '기본 (글꼴 짝)' }, ...FX.STYLES.filter(s => !grp || s.group === grp)];
  grid.innerHTML = '';
  const W = 192, H = 108, bg = it && it.bitmap ? frameOf(it, 192) : null;
  const main = (it && it.spec.main.trim()) || 'Hello there', sub = (it && it.spec.sub.trim()) || '';
  for (const s of list) {
    const b = document.createElement('button'); b.className = 'stb'; b.dataset.k = s.key; b.title = s.note || s.label;
    const c = canvas(W, H); b.append(c); const sp = document.createElement('span'); sp.textContent = s.label; b.append(sp);
    b.onclick = () => editSpec(sp2 => { sp2.style = s.key; if (!sp2.main.trim() && !sp2.sub.trim()) { sp2.main = main; qf('qMain').value = main; } sp2.places = {}; markStyle(); });
    grid.append(b);
  }
  markStyle();
  for (const b of grid.querySelectorAll('.stb')) {
    if (my !== gridSeq) return;
    const c = b.querySelector('canvas'), g = ctx2(c);
    if (bg) g.drawImage(bg, 0, 0, W, H); else { const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#2b3a55'); gr.addColorStop(1, '#a5677a'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
    try {
      if (b.dataset.k) await FX.render(g, W, H, b.dataset.k, main, sub, [W * .08, H * .14, W * .84, H * .72], 0, '', true);
      else { const sp = { ...(it ? it.spec : Q.newSpec()), main, sub, style: '', places: {}, color: '', sub_color: '' }; sp.places.t = { box: [.08, .12, .84, .76], align: 'center', valign: 'center', color: '#ffffff', sub_color: '#f3e9d2', shadow: .4 }; sp.size = .12; await Q.renderQuote(g, W, H, sp, 't'); }
    } catch (e) { }
    await new Promise(r => setTimeout(r, 0));
  }
}

// ---------------------------------------------------------------- 한→영 변환
async function loadK() { if (!K) { K = await import('./ko2en.js'); $('kFont').innerHTML = K.FONTS.map(f => `<option value="${f.key}">${f.label}</option>`).join(''); } return K; }
function kState(it) { return it && it.k2e && it.k2e.st; }
function kBox(it) { const s = kState(it); return s && s.boxes.find(b => b.id === kSel); }
$('kRun').onclick = async () => {
  const it = cur(); if (!it || !it.bitmap) return toast('먼저 한글 인포그래픽 이미지를 추가하세요');
  if (running) return;
  const btn = $('kRun'); btn.disabled = true; const old = btn.textContent;
  try {
    await loadK();
    running = { k2e: true, ctl: new AbortController() };
    const s = await K.analyze(it.bitmap, (msg, f) => { btn.textContent = msg; setProg(f); }, running.ctl.signal);
    const saved = S.data.k2e[qkey(it.name)]; if (saved && saved.edits) K.applyEdits(s, saved.edits);
    it.k2e = { st: s, on: true }; kSel = null;
    toast(s.boxes.length ? `글자 칸 ${s.boxes.length}개를 찾아 영어로 바꿨어요. 칸을 눌러 고칠 수 있어요.` : '한글 글자를 찾지 못했어요');
  } catch (e) { if (e.name !== 'AbortError') { console.error(e); toast('한→영 변환 실패: ' + (e.message || e)); } }
  finally { running = null; btn.disabled = false; btn.textContent = it.k2e ? '↻ 처음부터 다시 분석' : old; setProg(0); renderK(); refresh(); }
};
const saveK = debounce(it => { if (kState(it)) S.touch('k2e', qkey(it.name), { edits: K.edits(it.k2e.st) }); }, 700);
function renderK() {
  const it = cur(), s = kState(it), ul = $('kList'); ul.innerHTML = '';
  $('kRun').textContent = s ? '↻ 처음부터 다시 분석' : '✦ 글자 찾아서 영어로 바꾸기';
  if (!s) { $('kEdit').classList.add('dis'); return; }
  for (const b of s.boxes) {
    const li = document.createElement('li'); li.className = b.id === kSel ? 'sel' : '';
    li.innerHTML = `<input type="checkbox" ${b.on ? 'checked' : ''}><span></span><small></small>`;
    li.querySelector('span').textContent = b.en || '(빈 칸)'; li.querySelector('small').textContent = b.ko.slice(0, 12);
    li.querySelector('input').onclick = e => { e.stopPropagation(); b.on = e.target.checked; saveK(it); drawStageSoon(); };
    li.onclick = () => { kSel = b.id; renderK(); drawStageSoon(); };
    ul.append(li);
  }
  const b = kBox(it); $('kEdit').classList.toggle('dis', !b);
  if (b) {
    $('kEn').value = b.en; $('kFont').value = b.font; fillKWeights(b); $('kItalic').checked = b.italic;
    $('kSize').value = Math.round(b.size * 100); $('kSizeV').textContent = Math.round(b.size * 100) + '%';
    $('kShadow').value = b.shadow; $('kShadowV').textContent = b.shadow; setKAlign(b.align);
    $('kColor').value = b.color; $('kGrad').checked = !!b.grad; $('kHl').value = b.hl || ''; $('kHlColor').value = b.hlColor || '#f5c518';
  }
}
let setKAlign = seg('kAlign', 'a', 'left', v => kEdit(b => b.align = v));
function fillKWeights(b) { const f = K.FONTS.find(f => f.key === b.font) || K.FONTS[0]; $('kWeight').innerHTML = f.weights.map(x => `<option value="${x}">${Q.WEIGHT_NAMES[x] || x}</option>`).join(''); $('kWeight').value = f.weights.reduce((a, c) => Math.abs(c - b.weight) < Math.abs(a - b.weight) ? c : a); }
function kEdit(f, list) { const it = cur(), b = kBox(it); if (!b) return; f(b); saveK(it); drawStageSoon(); if (list) { const li = $('kList').querySelector('li.sel span'); if (li) li.textContent = b.en || '(빈 칸)'; } }
$('kEn').oninput = e => kEdit(b => b.en = e.target.value, true);
$('kFont').onchange = e => kEdit(b => { b.font = e.target.value; fillKWeights(b); b.weight = +$('kWeight').value; });
$('kWeight').onchange = e => kEdit(b => b.weight = +e.target.value);
$('kItalic').onchange = e => kEdit(b => b.italic = e.target.checked);
$('kSize').oninput = e => { $('kSizeV').textContent = e.target.value + '%'; kEdit(b => b.size = e.target.value / 100); };
$('kShadow').oninput = e => { $('kShadowV').textContent = e.target.value; kEdit(b => b.shadow = +e.target.value); };
$('kColor').oninput = e => kEdit(b => b.color = e.target.value);
$('kGrad').onchange = e => kEdit(b => b.grad = e.target.checked);
$('kOrigColor').onclick = () => kEdit(b => { b.color = b.origColor; b.grad = !!b.origGrad; $('kColor').value = b.color; $('kGrad').checked = b.grad; });
$('kHl').oninput = e => kEdit(b => b.hl = e.target.value);
$('kHlColor').oninput = e => kEdit(b => b.hlColor = e.target.value);
$('kOrig').onchange = () => drawStage();
$('kGroup').onchange = e => { const it = cur(), s = kState(it); if (!s) return; K.unify(s, e.target.checked); drawStage(); };
async function drawK(g, W, H, it, dpr) {
  const pad = 16 * dpr, k = Math.min((W - pad * 2) / it.w, (H - pad * 2) / it.h), w = it.w * k, h = it.h * k, x = (W - w) / 2, y = (H - h) / 2, s = kState(it);
  if (!s || $('kOrig').checked) { g.imageSmoothingQuality = 'high'; g.drawImage(it.bitmap, x, y, w, h); }
  else {
    const c = canvas(w, h); await K.drawTo(c.getContext('2d'), s, k);
    g.drawImage(c, x, y);
    for (const b of s.boxes) {
      const r = K.boxBounds(s, b); if (!r) continue;
      g.setLineDash(b.id === kSel ? [] : [4 * dpr, 3 * dpr]); g.lineWidth = (b.id === kSel ? 2 : 1) * dpr;
      g.strokeStyle = b.id === kSel ? '#2ad1ff' : b.on ? 'rgba(42,209,255,.55)' : 'rgba(255,122,133,.6)';
      g.strokeRect(x + r[0] * k - 2, y + r[1] * k - 2, r[2] * k + 4, r[3] * k + 4);
    }
    g.setLineDash([]);
  }
  view = { mode: 'k2e', x, y, k };
  if (!s) { g.fillStyle = '#000a'; g.fillRect(W / 2 - 170 * dpr, H - 46 * dpr, 340 * dpr, 30 * dpr); g.fillStyle = '#fff'; g.font = `${12 * dpr}px Pretendard`; g.textAlign = 'center'; g.fillText('「글자 찾아서 영어로 바꾸기」를 누르세요', W / 2, H - 26 * dpr); g.textAlign = 'start'; }
}
function kHit(px, py) {
  const it = cur(), s = kState(it); if (!s || !view) return null; const ix = (px - view.x) / view.k, iy = (py - view.y) / view.k;
  let best = null, ba = Infinity;
  for (const b of s.boxes) { const r = K.boxBounds(s, b); if (r && ix >= r[0] - 6 && ix <= r[0] + r[2] + 6 && iy >= r[1] - 6 && iy <= r[1] + r[3] + 6 && r[2] * r[3] < ba) { best = b; ba = r[2] * r[3]; } }
  return best;
}
function kDown(e, px, py) { const b = kHit(px, py); kSel = b ? b.id : null; renderK(); drawStageSoon(); if (b) { drag = { px, py, it: cur(), b, dx: b.dx, dy: b.dy }; cv.setPointerCapture(e.pointerId); } }
function kMove(px, py) { const b = drag.b; b.dx = drag.dx + (px - drag.px) / view.k; b.dy = drag.dy + (py - drag.py) / view.k; drawStageSoon(); }
function kUp() { const it = cur(); saveK(it); }
function kHover(e) { const [px, py] = stagePt(e); cv.style.cursor = kHit(px, py) ? 'move' : 'default'; }
function kDbl(e) {
  const [px, py] = stagePt(e), b = kHit(px, py); if (!b) return; kSel = b.id; renderK();
  const it = cur(), r = K.boxBounds(kState(it), b), dpr = cv.width / cv.getBoundingClientRect().width, ed = $('inlineEd');
  ed.style.left = (view.x + r[0] * view.k) / dpr + 'px'; ed.style.top = (view.y + r[1] * view.k) / dpr + 'px';
  ed.style.width = Math.max(160, r[2] * view.k / dpr + 20) + 'px'; ed.style.height = Math.max(48, r[3] * view.k / dpr + 16) + 'px';
  ed.value = b.en; ed.style.display = 'block'; ed.focus(); ed.select();
  const done = ok => { ed.style.display = 'none'; ed.onkeydown = ed.onblur = null; if (ok) { b.en = ed.value; saveK(it); renderK(); } drawStage(); };
  ed.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); done(true); } else if (ev.key === 'Escape') { ev.preventDefault(); done(false); } };
  ed.onblur = () => done(true);
}

// ---------------------------------------------------------------- 예상 용량·버튼
const estimate = debounce(async () => {
  const it = cur(), el = $('est'); if (!it || !it.bitmap) { el.textContent = '—'; return; }
  const ts = targetsFor(it); if (!ts.length) { el.textContent = '크기를 고르세요'; return; }
  let sum = 0; const lines = [];
  for (const s of ts) { const t = C.targetDims(s, it.w, it.h), b = await C.estimateBytes(it.bitmap, cropOf(it, s), t, st.fmt, st.quality); sum += b; lines.push(`${s.name}  약 ${C.fmtBytes(b)}`); }
  const n = items.filter(i => i.bitmap).length;
  el.textContent = lines.join('\n') + `\n─\n이 사진 약 ${C.fmtBytes(sum)}${n > 1 ? ` · ${n}장이면 약 ${C.fmtBytes(sum * n)}` : ''}`;
}, 300);
function runLabel() {
  const ok = items.filter(i => i.bitmap), files = ok.reduce((a, it) => a + targetsFor(it).length, 0), m = chosen().length;
  const btn = $('runBtn');
  if (running && !running.k2e) { btn.textContent = '■ 중지'; btn.disabled = false; return; }
  btn.textContent = `▶ 배경화면 만들기 (${ok.length}장 · ${files}개 파일)`;
  btn.disabled = !ok.length || !files || !!running;
  const it = cur(), s = it && it.bitmap && curSize(it);
  $('nameEx').textContent = s ? C.outName(it.base, s, C.targetDims(s, it.w, it.h), st.fmt, suffixOf(it)) : '—';
}
const suffixOf = it => (it.k2e && it.k2e.on) ? '_EN' : Q.hasText(it.spec) ? '_quote' : '';
function refresh() { renderCards(); info(); drawStage(); runLabel(); estimate(); renderList(); }
function setProg(f) { $('prog').firstChild.style.width = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%'; }

// ---------------------------------------------------------------- 만들기
async function produce(it, s, signal, onP) {
  let src = it.bitmap;
  if (it.k2e && it.k2e.on) { const c = canvas(it.w, it.h); await K.drawTo(c.getContext('2d'), it.k2e.st, 1); src = c; }
  const t = C.targetDims(s, it.w, it.h), c = cropOf(it, s), need = C.needScale(c, t);
  let img;
  if (need <= 1.0001) img = resizeTo(src, c.x, c.y, c.w, c.h, t.w, t.h);
  else {
    const passes = need > 4 ? 2 : 1; let curC = null, cw = c.w, ch = c.h;
    for (let p = 0; p < passes; p++) {
      // 결과가 최종 크기를 넘지 않을 만큼만 입력을 줄여 넣는다 (메모리·시간 절약, 화질은 같음)
      const k = Math.min(1, t.w / 4 / cw), iw = Math.max(1, Math.round(cw * k)), ih = Math.max(1, Math.round(ch * k));
      let inC = p === 0 ? resizeTo(src, c.x, c.y, c.w, c.h, iw, ih) : resizeTo(curC, 0, 0, curC.width, curC.height, iw, ih);
      if (p === 0) inC = denoise(inC, st.noise);
      const id = ctx2(inC).getImageData(0, 0, iw, ih);
      const out = await U.upscale4(id, st.model, f => onP((p + f) / passes * 0.9), signal);
      curC = canvas(out.width, out.height); curC.getContext('2d').putImageData(out, 0, 0); cw = out.width; ch = out.height;
    }
    img = resizeTo(curC, 0, 0, curC.width, curC.height, t.w, t.h);
  }
  if (!(it.k2e && it.k2e.on) && Q.hasText(it.spec)) {
    Q.ensurePlace(it.spec, s.key, resizeTo(img, 0, 0, t.w, t.h, t.w * 480 / Math.max(t.w, t.h), t.h * 480 / Math.max(t.w, t.h)));
    await Q.renderQuote(ctx2(img), t.w, t.h, it.spec, s.key);
  }
  onP(0.97);
  const blob = await new Promise(r => img.toBlob(r, st.fmt === 'png' ? 'image/png' : 'image/jpeg', st.quality / 100));
  return { blob, name: C.outName(it.base, s, t, st.fmt, suffixOf(it)), w: t.w, h: t.h };
}
async function runAll() {
  if (running) { running.ctl.abort(); return; }
  const todo = items.filter(i => i.bitmap); if (!todo.length) return;
  if (local.out === 'dir' && !dirHandle) await pickDir();
  if (local.out === 'drive' && !S.isOn()) { try { await S.connect(); } catch (e) { return toast('구글 드라이브에 연결하지 못했어요'); } }
  running = { ctl: new AbortController() }; runLabel();
  const used = new Set(), jobs = todo.reduce((a, it) => a + targetsFor(it).length, 0); let done = 0, saved = [], fails = 0;
  try {
    if (chosen().length || todo.some(i => i.k2e && i.k2e.on)) {
      $('dev').lastChild.textContent = 'AI 모델 준비 중…';
      await U.session(st.model, (g, tt) => { $('dev').lastChild.textContent = `AI 모델 받는 중 ${tt ? Math.round(g / tt * 100) : Math.round(g / 1e6)}${tt ? '%' : 'MB'}`; });
      showDev();
    }
    for (const it of todo) {
      it.status = 'run'; it.prog = 0; renderList();
      const ts = targetsFor(it); let ok = true;
      for (let i = 0; i < ts.length; i++) {
        if (running.ctl.signal.aborted) throw new DOMException('중지', 'AbortError');
        try {
          const r = await produce(it, ts[i], running.ctl.signal, f => { it.prog = (i + f) / ts.length; setProg((done + f) / jobs); renderListSoon(); });
          const name = await saveBlob(r.blob, r.name, used); saved.push(name);
          if (it.results[ts[i].key]) URL.revokeObjectURL(it.results[ts[i].key].url);
          it.results[ts[i].key] = { url: URL.createObjectURL(r.blob), name };
        } catch (e) { if (e.name === 'AbortError') throw e; console.error(e); ok = false; fails++; it.err = '실패: ' + (e.message || e).toString().slice(0, 40); }
        done++; setProg(done / jobs);
      }
      it.status = ok ? 'done' : 'fail'; it.prog = 1; renderList(); if (it.id === sel) drawStage();
    }
    toast(`완료! ${saved.length}개 파일을 ${local.out === 'drive' ? '구글 드라이브 「선명업스케일러/결과」에' : local.out === 'dir' ? `「${dirHandle?.name || '고른 폴더'}」에` : '다운로드 폴더에'} 저장했어요${fails ? ` (실패 ${fails}개)` : ''}`, 6000);
    if (saved.length && local.view !== 'cmp') { local.view = 'cmp'; setView('cmp'); saveLocal(); drawStage(); }
  } catch (e) {
    if (e.name === 'AbortError') toast(`중지했어요. 그때까지 ${saved.length}개 저장됨`);
    else { console.error(e); toast('만들기 실패: ' + (e.message || e)); }
    items.forEach(i => { if (i.status === 'run') i.status = 'wait'; });
  } finally { running = null; setProg(0); runLabel(); renderList(); showDev(); }
}
let rlT = 0; function renderListSoon() { if (rlT) return; rlT = setTimeout(() => { rlT = 0; renderList(); }, 250); }
$('runBtn').onclick = runAll;

// ---------------------------------------------------------------- 단축키
document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select')) return;
  if (e.key === 'Delete') { e.preventDefault(); removeSel(); }
  else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runAll(); }
  else if (e.key.toLowerCase() === 'o' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('fileIn').click(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const i = items.findIndex(x => x.id === sel), j = i + (e.key === 'ArrowDown' ? 1 : -1); if (items[j]) { e.preventDefault(); select(items[j].id); } }
});

// ---------------------------------------------------------------- 그래픽카드 표시
function showDev() { const d = U.device, el = $('dev'); el.className = 'dev' + (d.gpu ? '' : ' cpu'); el.title = d.name; el.lastChild.textContent = d.gpu ? 'GPU 사용 (' + (d.name.length > 26 ? d.name.slice(0, 26) + '…' : d.name) + ')' : 'CPU로 처리 (느릴 수 있어요)'; }
U.detectDevice().then(showDev);

// ---------------------------------------------------------------- 동기화 표시
function showSync(stt) {
  const b = $('syncBtn'); b.className = 'sync ' + ({ off: 'off', idle: 'on', on: 'on', busy: 'busy', err: 'err', login: 'login' }[stt.state] || '');
  b.lastChild.textContent = stt.msg;
}
S.onChange((stt, data) => {
  showSync(stt);
  // 다른 기기(윈도우 v2 포함)에서 바뀐 설정·문구·번역 수정 반영
  if (data.settings && data.settings.updatedAt > settingsAt) { settingsAt = data.settings.updatedAt; st = Object.assign({}, DEF, data.settings); delete st.updatedAt; lsSet('settings', st); applySettingsUI(); refresh(); }
  let changed = false;
  for (const it of items) {
    const q = data.quotes[qkey(it.name)];
    if (q && q.updatedAt > (it.qAt || 0)) { it.qAt = q.updatedAt; const keep = it.spec.places; it.spec = Object.assign(Q.newSpec(), stripMeta(q)); if (!q.places) it.spec.places = keep; changed = true; }
    const kk = data.k2e[qkey(it.name)];
    if (kk && kState(it) && kk.updatedAt > (it.kAt || 0)) { it.kAt = kk.updatedAt; K.applyEdits(it.k2e.st, kk.edits); changed = true; }
  }
  if (changed) { const it = cur(); if (it) loadSpecUI(it.spec); renderK(); drawStage(); }
});
showSync(S.getStatus());
$('syncBtn').onclick = async () => {
  const s = S.getStatus();
  if (s.state === 'off' || s.state === 'login' || s.state === 'err') { try { await S.connect(); toast('구글 드라이브와 동기화를 시작했어요.\n설정·문구·번역 수정은 자동으로, 사진 결과는 저장 위치를 「구글 드라이브」로 골랐을 때만 올라가요.', 6000); } catch (e) { } }
  else if (confirm('이 기기에서 드라이브 동기화를 끌까요? (드라이브에 있는 내용은 그대로 남아요)')) S.disconnect();
};
if (S.isOn()) S.sync();

// ---------------------------------------------------------------- 시작
renderSizes(); applySettingsUI(); setTab(local.tab); refresh();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
self.W4K = { items, addFiles, select, runAll, st, setTab, Q, C };
