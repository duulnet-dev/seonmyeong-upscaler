// 구글 드라이브 동기화 — 윈도우 v2와 같은 파일을 읽고 쓴다.
// 드라이브: 「선명업스케일러」/data.json (설정·문구·번역 수정), 「선명업스케일러/결과」 (사진은 버튼을 눌렀을 때만)
// 방식(정창실과 같음): 기기에 먼저 저장 → 고치면 1.5초 뒤 올림 → 화면이 켜진 동안 15초마다 version 만 확인, 바뀌면 내려받아 합침
const DESK = globalThis.W4K_DESK || null;     // EXE판이면 구글 로그인을 프로그램(Rust)이 맡음
export const CLIENT_ID = '479052168598-ma64d5d88lfq4rcjdci3j5pi0gajigp5.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const P = 'w4kup.';                     // 같은 github.io 주소의 다른 앱과 겹치지 않게
const FOLDER = '선명업스케일러', FILE = 'data.json', OUT = '결과';
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
const ls = { get(k, d) { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) { } } };

export function emptyData() { return { app: 'seonmyeong-upscaler', format: 'w4k-upscaler-sync', version: 1, savedAt: 0, settings: { updatedAt: 0 }, quotes: {}, k2e: {}, tombs: {} }; }
export let data = Object.assign(emptyData(), ls.get('data', {}));
let cfg = ls.get('sync', { on: false, fileId: null, folderId: null, outId: null, lastVersion: null });
let token = ls.get('token', null);   // {t, exp}
let tc = null, listeners = [], status = { state: cfg.on ? 'idle' : 'off', msg: cfg.on ? '드라이브 연결됨' : '이 기기에만 저장' };
export const onChange = f => listeners.push(f);
const emit = (state, msg) => { status = { state, msg }; listeners.forEach(f => f(status, data)); };
export const getStatus = () => status;
export const isOn = () => cfg.on;

// ---------- 기기에 저장 ----------
let pushT = 0;
export function touch(section, key, value) {
  const now = Date.now();
  if (section === 'settings') data.settings = { ...value, updatedAt: now };
  else if (value == null) { delete data[section][key]; data.tombs[section + ':' + key] = now; }
  else { data[section][key] = { ...value, updatedAt: now }; delete data.tombs[section + ':' + key]; }
  data.savedAt = now; ls.set('data', data);
  if (cfg.on) { clearTimeout(pushT); pushT = setTimeout(() => sync(), 1500); }
}

// ---------- 로그인 (GIS 토큰, 약 1시간) ----------
function loadGIS() {
  return new Promise((res, rej) => {
    if (self.google && google.accounts && google.accounts.oauth2) return res();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('구글 로그인 스크립트를 불러오지 못했어요')); document.head.append(s);
  });
}
async function deskToken(interactive) {
  if (token && token.exp > Date.now() + 60000) return token.t;
  let r;
  try { r = await DESK.invoke('google_token'); }
  catch (e) {
    if (String(e) !== 'login') throw new Error(String(e));
    if (!interactive) throw new Error('login');
    emit('login', '브라우저에서 로그인해 주세요');
    try { r = await DESK.invoke('google_login'); } catch (e2) { console.warn(String(e2)); throw new Error('login'); }
  }
  token = { t: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }; ls.set('token', token);
  return token.t;
}
function getToken(interactive) {
  if (DESK) return deskToken(interactive);
  return new Promise(async (res, rej) => {
    if (token && token.exp > Date.now() + 60000) return res(token.t);
    try { await loadGIS(); } catch (e) { return rej(e); }
    if (!tc) tc = google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE, callback: () => { } });
    tc.callback = r => { if (r.error) return rej(new Error(r.error)); token = { t: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }; ls.set('token', token); res(token.t); };
    tc.error_callback = e => rej(new Error(e && e.type === 'popup_closed' ? '로그인 창을 닫았어요' : '로그인하지 못했어요'));
    try { tc.requestAccessToken({ prompt: interactive ? 'consent' : '' }); } catch (e) { rej(e); }
  });
}
async function api(path, opt = {}, base = API, again = !!DESK) {
  const t = await getToken(false);
  const r = await fetch(base + path, { ...opt, headers: { Authorization: 'Bearer ' + t, ...(opt.headers || {}) } });
  if (r.status === 401) { token = null; ls.set('token', null); if (again) return api(path, opt, base, false); throw new Error('login'); }
  if (!r.ok) throw new Error('드라이브 오류 ' + r.status);
  return r;
}
const q = s => encodeURIComponent(s);
async function findOrCreateFolder(name, parent) {
  const cond = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false` + (parent ? ` and '${parent}' in parents` : '');
  const j = await (await api(`/files?q=${q(cond)}&fields=files(id)&spaces=drive`)).json();
  if (j.files && j.files[0]) return j.files[0].id;
  const c = await (await api('/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) }) })).json();
  return c.id;
}
async function ensureFile() {
  if (!cfg.folderId) cfg.folderId = await findOrCreateFolder(FOLDER);
  if (!cfg.fileId) {
    const j = await (await api(`/files?q=${q(`name='${FILE}' and '${cfg.folderId}' in parents and trashed=false`)}&fields=files(id,version)&orderBy=modifiedTime desc`)).json();
    if (j.files && j.files[0]) cfg.fileId = j.files[0].id;
  }
  ls.set('sync', cfg);
}
const version = async id => (await (await api(`/files/${id}?fields=version`)).json()).version;
function merge(a, b) {
  const out = emptyData(); out.tombs = { ...(a.tombs || {}) };
  for (const [k, v] of Object.entries(b.tombs || {})) out.tombs[k] = Math.max(out.tombs[k] || 0, v);
  const cut = Date.now() - 90 * 864e5; for (const k in out.tombs) if (out.tombs[k] < cut) delete out.tombs[k];
  out.settings = (b.settings?.updatedAt || 0) > (a.settings?.updatedAt || 0) ? b.settings : a.settings;
  for (const sec of ['quotes', 'k2e']) {
    out[sec] = {};
    for (const src of [a[sec] || {}, b[sec] || {}]) for (const [k, v] of Object.entries(src)) { const cur = out[sec][k]; if (!cur || (v.updatedAt || 0) > (cur.updatedAt || 0)) out[sec][k] = v; }
    for (const k of Object.keys(out[sec])) { const t = out.tombs[sec + ':' + k]; if (t && t >= (out[sec][k].updatedAt || 0)) delete out[sec][k]; }
  }
  out.savedAt = Math.max(a.savedAt || 0, b.savedAt || 0);
  return out;
}
let busy = false;
export async function sync(interactive = false) {
  if (!cfg.on || busy) return; busy = true; emit('busy', '드라이브 확인 중…');
  try {
    if (interactive) await getToken(true);
    await ensureFile();
    for (let tries = 0; tries < 3; tries++) {
      let remote = null, v = null, needUp = true, changedLocal = false, sentAt = data.savedAt || 0;
      if (cfg.fileId) {
        v = await version(cfg.fileId);
        if (v !== cfg.lastVersion || interactive) {
          const txt = await (await api(`/files/${cfg.fileId}?alt=media`)).text();
          try { remote = JSON.parse(txt); } catch (e) { throw new Error('badjson'); }   // 망가진 파일은 덮어쓰지 않음
          if (remote) {
            const before = JSON.stringify(data), merged = merge(data, remote);
            changedLocal = JSON.stringify(merged) !== before; data = merged; ls.set('data', data);
            const strip = o => JSON.stringify({ ...o, savedAt: 0 });
            needUp = strip(merged) !== strip(remote);
          }
        } else needUp = (data.savedAt || 0) > (cfg.pushedAt || 0);
      }
      if (needUp) {
        if (cfg.fileId && v != null && await version(cfg.fileId) !== v) continue;   // 그 사이 다른 기기가 먼저 올림 → 다시 받아 합치기
        sentAt = data.savedAt || 0; const body = JSON.stringify(data);
        let up;
        if (cfg.fileId) up = await (await api(`/files/${cfg.fileId}?uploadType=media&fields=id,version`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }, UP)).json();
        else {
          const meta = { name: FILE, parents: [cfg.folderId], mimeType: 'application/json' }, bd = 'w4k' + Math.random().toString(36).slice(2);
          const mp = `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${bd}--`;
          up = await (await api(`/files?uploadType=multipart&fields=id,version`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body: mp }, UP)).json();
          cfg.fileId = up.id;
        }
        cfg.lastVersion = up.version;
      } else cfg.lastVersion = v;
      cfg.pushedAt = sentAt;
      ls.set('sync', cfg);
      if (changedLocal) listeners.forEach(f => f(status, data, true));
      break;
    }
    emit('on', '드라이브 동기화됨 · ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }));
  } catch (e) {
    if (e.message === 'badjson') emit('err', '드라이브의 data.json이 망가져 있어요 · 이 기기에 저장 중');
    else if (e.message === 'login') emit('login', '드라이브 다시 로그인 필요 (눌러서 연결)');
    else emit('err', '드라이브 연결 안 됨 · 이 기기에 저장 중');
  } finally {
    busy = false;
    // 올리는 동안 또 고쳤으면 곧 다시 올림
    if (cfg.on && (data.savedAt || 0) > (cfg.pushedAt || 0) && status.state === 'on') { clearTimeout(pushT); pushT = setTimeout(() => sync(), 1500); }
  }
}
export async function connect() {
  if (DESK && busy) { await DESK.invoke('google_cancel'); while (busy) await new Promise(r => setTimeout(r, 100)); }   // 로그인 창을 닫았다가 다시 누른 경우
  cfg.on = true; ls.set('sync', cfg); await sync(true);
}
// 연결 끊기: 이 기기에서만 끊는다 (같은 클라이언트 ID를 쓰는 다른 앱 연결은 그대로 — revoke 하지 않음)
export function disconnect() { if (DESK) DESK.invoke('google_logout').catch(() => { }); cfg = { on: false, fileId: null, folderId: null, outId: null, lastVersion: null }; token = null; ls.set('sync', cfg); ls.set('token', null); emit('off', '이 기기에만 저장'); }
export async function uploadImage(blob, name) {
  await getToken(false); await ensureFile();
  if (!cfg.outId) { cfg.outId = await findOrCreateFolder(OUT, cfg.folderId); ls.set('sync', cfg); }
  const meta = { name, parents: [cfg.outId] }, bd = 'w4k' + Math.random().toString(36).slice(2);
  const body = new Blob([`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: ${blob.type}\r\n\r\n`, blob, `\r\n--${bd}--`]);
  return (await api('/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body }, UP)).json();
}
setInterval(() => { if (cfg.on && document.visibilityState === 'visible') sync(); }, 15000);
document.addEventListener('visibilitychange', () => { if (cfg.on && document.visibilityState === 'visible') sync(); });
