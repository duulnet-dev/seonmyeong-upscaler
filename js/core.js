// 크기 프리셋, 크롭 계산(피사체 자동), 배율·화질 예상, 저장 이름 — 윈도우 v2(core.py)와 같은 규칙
export const SIZES = [
  { key: 'land4k', name: '가로 4K', tag: '가로4K', w: 3840, h: 2160, def: true },
  { key: 'land5k', name: '가로 5K', tag: '가로5K', w: 5120, h: 2880 },
  { key: 'port4k', name: '세로 4K', tag: '세로4K', w: 2160, h: 3840, def: true },
  { key: 'port5k', name: '세로 5K', tag: '세로5K', w: 2880, h: 5120 },
  { key: 'ebook', name: '이북 3:4', tag: '이북', w: 2400, h: 3200 },
  { key: 'ultra', name: '울트라와이드 21:9', tag: '울트라와이드', w: 5120, h: 2160 },
  { key: 'x1', name: '원본 크기 그대로', tag: '원본크기', mul: 1 },
  { key: 'x2', name: '원본 2배', tag: 'x2', mul: 2 },
  { key: 'x4', name: '원본 4배', tag: 'x4', mul: 4 },
];
export function sizeOf(key) {
  const s = SIZES.find(s => s.key === key);
  if (s) return s;
  const m = /^custom_(\d+)x(\d+)$/.exec(key);
  if (m) return { key, name: `직접 ${m[1]}×${m[2]}`, tag: `직접${m[1]}x${m[2]}`, w: +m[1], h: +m[2], custom: true };
  return null;
}
// 한→영(또는 변환 끝난) 이미지는 한 장만: 원본 비율, 긴 변 3840(더 크면 줄이지 않음)
export function ko2enSize(iw, ih) {
  const L = Math.max(iw, ih), k = L >= 3840 ? 1 : 3840 / L;
  const w = Math.round(iw * k), h = Math.round(ih * k);
  return { key: 'ko2en', name: iw >= ih ? '가로 4K' : '세로 4K', tag: iw >= ih ? '가로4K' : '세로4K', w, h, nocrop: true };
}
export function targetDims(s, iw, ih) {
  if (s.mul) return { w: iw * s.mul, h: ih * s.mul };
  return { w: s.w, h: s.h };
}
// 크롭 사각형(원본 좌표). s.mul / nocrop 은 전체
export function cropRect(s, iw, ih, mode, sal, manual) {
  if (s.mul || s.nocrop) return { x: 0, y: 0, w: iw, h: ih };
  const ar = s.w / s.h;
  let cw = iw, ch = iw / ar;
  if (ch > ih) { ch = ih; cw = ih * ar; }
  cw = Math.round(cw); ch = Math.round(ch);
  if (mode === 'manual' && manual) return clampRect({ x: manual.x * iw, y: manual.y * ih, w: cw, h: ch }, iw, ih);
  if (mode === 'auto' && sal) return clampRect(autoCrop(sal, iw, ih, cw, ch), iw, ih);
  return { x: Math.round((iw - cw) / 2), y: Math.round((ih - ch) / 2), w: cw, h: ch };
}
function clampRect(r, iw, ih) {
  r.x = Math.round(Math.max(0, Math.min(iw - r.w, r.x)));
  r.y = Math.round(Math.max(0, Math.min(ih - r.h, r.y)));
  return r;
}
export const needScale = (crop, t) => Math.max(t.w / crop.w, t.h / crop.h);
export function quality(need) { return need <= 4.2 ? ['좋음', 'ok'] : need <= 8 ? ['보통', 'warn'] : ['낮음', 'bad']; }

// ---------- 피사체 지도: 폭 128 축소 → 스펙트럼 잔차 + 채도×0.25 (+ 얼굴은 브라우저 FaceDetector가 있을 때만) ----------
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = 2 * Math.PI / len * (inv ? 1 : -1), wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
function fft2(re, im, N, inv) {
  const r = new Float64Array(N), i2 = new Float64Array(N);
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { r[x] = re[y * N + x]; i2[x] = im[y * N + x]; } fft(r, i2, inv); for (let x = 0; x < N; x++) { re[y * N + x] = r[x]; im[y * N + x] = i2[x]; } }
  for (let x = 0; x < N; x++) { for (let y = 0; y < N; y++) { r[y] = re[y * N + x]; i2[y] = im[y * N + x]; } fft(r, i2, inv); for (let y = 0; y < N; y++) { re[y * N + x] = r[y]; im[y * N + x] = i2[y]; } }
}
function boxBlur(a, w, h, r) {
  const o = new Float64Array(a.length), t = new Float64Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; c++; } } t[y * w + x] = s / c; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; c++; } } o[y * w + x] = s / c; }
  return o;
}
export async function saliency(bitmap) {
  const W = 128, H = Math.max(8, Math.round(128 * bitmap.height / bitmap.width));
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
  g.drawImage(bitmap, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const N = 128, re = new Float64Array(N * N), im = new Float64Array(N * N), sat = new Float64Array(W * H);
  // 스펙트럼 잔차는 128×128 정사각에서 계산 후 원래 비율로
  const sq = new OffscreenCanvas(N, N), sg = sq.getContext('2d'); sg.drawImage(bitmap, 0, 0, N, N);
  const sd = sg.getImageData(0, 0, N, N).data;
  for (let i = 0; i < N * N; i++) re[i] = (sd[i * 4] * .299 + sd[i * 4 + 1] * .587 + sd[i * 4 + 2] * .114) / 255;
  fft2(re, im, N, false);
  const logA = new Float64Array(N * N), ph = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) { logA[i] = Math.log(Math.hypot(re[i], im[i]) + 1e-9); ph[i] = Math.atan2(im[i], re[i]); }
  const avg = boxBlur(logA, N, N, 1);
  for (let i = 0; i < N * N; i++) { const a = Math.exp(logA[i] - avg[i]); re[i] = a * Math.cos(ph[i]); im[i] = a * Math.sin(ph[i]); }
  fft2(re, im, N, true);
  let sm = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) sm[i] = re[i] * re[i] + im[i] * im[i];
  sm = boxBlur(sm, N, N, 3);
  let mx = 0; for (const v of sm) mx = Math.max(mx, v);
  const map = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, r = d[i * 4] / 255, gg = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255, M = Math.max(r, gg, b), m = Math.min(r, gg, b);
    sat[i] = M ? (M - m) / M : 0;
    const sx = Math.min(N - 1, Math.floor(x * N / W)), sy = Math.min(N - 1, Math.floor(y * N / H));
    map[i] = sm[sy * N + sx] / (mx || 1) + sat[i] * 0.25;
  }
  // 얼굴 (+3.0): 크롬 계열 FaceDetector가 있으면 사용
  try {
    if ('FaceDetector' in self) {
      const fd = new self.FaceDetector({ fastMode: true });
      const faces = await fd.detect(bitmap);
      for (const f of faces) { const b = f.boundingBox; for (let y = Math.floor(b.y / bitmap.height * H); y < Math.ceil((b.y + b.height) / bitmap.height * H); y++) for (let x = Math.floor(b.x / bitmap.width * W); x < Math.ceil((b.x + b.width) / bitmap.width * W); x++) if (x >= 0 && y >= 0 && x < W && y < H) map[y * W + x] += 3; }
    }
  } catch (e) { }
  // 가장 큰 피사체(최대값의 0.55 이상 영역)의 상자
  let mm = 0; for (const v of map) mm = Math.max(mm, v);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (map[y * W + x] >= mm * 0.55) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const subj = x1 >= 0 ? { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H } : null;
  return { W, H, map, subj };
}
function autoCrop(sal, iw, ih, cw, ch) {
  const { W, H, map, subj } = sal;
  const horiz = cw < iw - 1;            // 한 방향으로만 민다
  const span = horiz ? W : H, win = Math.round((horiz ? cw / iw : ch / ih) * span);
  const prof = new Float64Array(span);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) prof[horiz ? x : y] += map[y * W + x];
  let best = -1, bi = 0, tot = 0; for (const v of prof) tot += v;
  for (let i = 0; i + win <= span; i++) {
    let s = 0; for (let k = i; k < i + win; k++) s += prof[k];
    const c = (i + win / 2) / span, pref = horiz ? 0.5 : 0.4;
    const pen = 1 - 0.15 * Math.min(1, Math.abs(c - pref) / 0.5);
    let sc = (s / (tot || 1)) * pen;
    if (subj) { const a = horiz ? subj.x : subj.y, b = a + (horiz ? subj.w : subj.h); if (a * span >= i && b * span <= i + win) sc += 0.05; }
    if (sc > best) { best = sc; bi = i; }
  }
  return horiz ? { x: bi / W * iw, y: (ih - ch) / 2, w: cw, h: ch } : { x: (iw - cw) / 2, y: bi / H * ih, w: cw, h: ch };
}

// ---------- 저장 이름 ----------
export function outName(base, s, t, fmt, suffix) {
  return `${base}${suffix || ''}_${s.tag}_${t.w}x${t.h}.${fmt}`;
}
// 예상 용량: 약 900×900 축소본을 실제로 인코딩 → 바이트 × 면적비^0.78(JPG)/^0.85(PNG) × 1.2
export async function estimateBytes(bitmap, crop, t, fmt, q) {
  const k = Math.min(1, 900 / Math.max(crop.w, crop.h));
  const w = Math.max(16, Math.round(crop.w * k)), h = Math.max(16, Math.round(crop.h * k));
  const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(bitmap, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
  const b = await c.convertToBlob(fmt === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: q / 100 });
  return b.size * Math.pow((t.w * t.h) / (w * h), fmt === 'png' ? 0.85 : 0.78) * 1.2;
}
export const fmtBytes = b => b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.round(b / 1024) + 'KB';
