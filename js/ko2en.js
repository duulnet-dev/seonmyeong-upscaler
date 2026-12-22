// 한→영 변환 — 윈도우 v2(ko2en.py)와 같은 순서: 글자 찾기(PP-OCRv4) → 읽기(한국어 인식) → 줄·칸 묶기
// → 글자 모양 마스크(Lab 2색 나누기) → 지우기(단색이면 주변색 채움, 아니면 LaMa) → 번역(opus-mt-ko-en) → 영어 다시 쓰기
// 모든 처리는 이 기기 브라우저 안에서만 해요 (사진을 서버로 보내지 않음)
import { ort, fetchModel, device } from './upscale.js';

const M = {
  det: 'models/ocr/det.onnx',
  rec: 'models/ocr/korean_rec.onnx',
  dict: 'models/ocr/korean_dict.txt',
  lama: 'https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx',
};
Object.assign(M, self.W4K_K2E_MODELS || {});   // 시험용 경로 바꾸기
const FAKE = self.W4K_K2E_FAKE || null;          // 시험용 (모델 없이 흐름만 확인)
const TF_URL = self.W4K_TF_URL || 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1';
const HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/;

export const FONTS = [
  { key: 'inter', family: 'Inter', label: 'Inter · 깔끔한 고딕 (본문)', weights: [300, 400, 500, 600, 700, 800], italic: true },
  { key: 'montserrat', family: 'Montserrat', label: 'Montserrat · 모던 고딕 (제목)', weights: [400, 500, 600, 700, 800, 900], italic: true },
  { key: 'raleway', family: 'Raleway', label: 'Raleway · 세련된 고딕', weights: [300, 400, 500, 600, 700, 800] },
  { key: 'oswald', family: 'Oswald', label: 'Oswald · 좁고 굵은 고딕', weights: [300, 400, 500, 600, 700] },
  { key: 'bebas', family: 'Bebas Neue', label: 'Bebas Neue · 포스터 대문자', weights: [400] },
  { key: 'playfair', family: 'Playfair Display', label: 'Playfair Display · 우아한 세리프 (제목)', weights: [400, 500, 600, 700, 800, 900], italic: true },
  { key: 'lora', family: 'Lora', label: 'Lora · 부드러운 세리프 (본문)', weights: [400, 500, 600, 700], italic: true },
  { key: 'cormorant', family: 'Cormorant Garamond', label: 'Cormorant · 클래식 세리프', weights: [300, 400, 500, 600, 700], italic: true },
  { key: 'caveat', family: 'Caveat', label: 'Caveat · 손글씨', weights: [400, 500, 600, 700] },
  { key: 'gochi', family: 'Gochi Hand', label: 'Gochi Hand · 굵은 손글씨', weights: [400] },
  { key: 'dancing', family: 'Dancing Script', label: 'Dancing Script · 필기체', weights: [400, 500, 600, 700] },
];
const FB = Object.fromEntries(FONTS.map(f => [f.key, f]));

// ---------------------------------------------------------------- 공용
function cnv(w, h) { const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(Math.max(1, w), Math.max(1, h)) : Object.assign(document.createElement('canvas'), { width: w, height: h }); return c; }
const gx = c => c.getContext('2d', { willReadFrequently: true });
const tick = () => new Promise(r => setTimeout(r, 0));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function abortIf(sig) { if (sig && sig.aborted) throw new DOMException('중지', 'AbortError'); }
const sessions = {};
async function sess(key, onP) {
  if (sessions[key]) return sessions[key];
  const o = await ort(), buf = await fetchModel(M[key], onP);
  const eps = device.gpu && key !== 'rec' ? ['webgpu', 'wasm'] : ['wasm'];
  try { sessions[key] = await o.InferenceSession.create(buf, { executionProviders: eps, graphOptimizationLevel: 'all' }); }
  catch (e) { sessions[key] = await o.InferenceSession.create(buf, { executionProviders: ['wasm'] }); }
  return sessions[key];
}
let dict = null;
async function getDict() { if (dict) return dict; const t = await (await fetch(M.dict)).text(); dict = ['', ...t.split(/\r?\n/).filter((l, i, a) => l.length || i < a.length - 1).map(l => l.replace(/\r$/, '')), ' ']; return dict; }

// sRGB → Lab
function lab(r, g, b) {
  const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; x = h(x); y = h(y); z = h(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const hex = c => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
function median(a) { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; }

// ---------------------------------------------------------------- 1) 글자 위치 찾기
async function detect(src, W, H, sig) {
  const s = await sess('det'), o = await ort();
  let k = Math.min(1, 1920 / Math.max(W, H)); if (Math.max(W, H) < 960) k = 960 / Math.max(W, H);
  const w = Math.max(32, Math.round(W * k / 32) * 32), h = Math.max(32, Math.round(H * k / 32) * 32);
  const c = cnv(w, h), g = gx(c); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, a = new Float32Array(3 * w * h), pl = w * h;
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  // PaddleOCR은 BGR 순서 그대로 정규화
  for (let i = 0; i < pl; i++) { const B = d[i * 4 + 2] / 255, G = d[i * 4 + 1] / 255, R = d[i * 4] / 255; a[i] = (B - mean[0]) / std[0]; a[pl + i] = (G - mean[1]) / std[1]; a[2 * pl + i] = (R - mean[2]) / std[2]; }
  abortIf(sig);
  const out = await s.run({ [s.inputNames[0]]: new o.Tensor('float32', a, [1, 3, h, w]) }), pm = out[s.outputNames[0]].data;
  // 0.3 넘는 점들을 덩어리로 묶기
  const lab2 = new Int32Array(pl).fill(-1), boxes = [], stack = [];
  for (let i = 0; i < pl; i++) {
    if (pm[i] <= 0.3 || lab2[i] >= 0) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, sum = 0, n = 0; stack.push(i); lab2[i] = boxes.length;
    while (stack.length) {
      const j = stack.pop(), x = j % w, y = (j / w) | 0; sum += pm[j]; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [j - 1, j + 1, j - w, j + w]) if (q >= 0 && q < pl && lab2[q] < 0 && pm[q] > 0.3 && Math.abs((q % w) - x) <= 1) { lab2[q] = boxes.length; stack.push(q); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < 3 || sum / n < 0.4) { boxes.push(null); continue; }
    const dd = bw * bh * 1.7 / (2 * (bw + bh)); // 테두리 넓히기 (unclip 1.7)
    boxes.push({ raw: [x0 - dd, y0 - dd, bw + 2 * dd, bh + 2 * dd], score: sum / n });
  }
  const sx = W / w, sy = H / h;
  return boxes.filter(Boolean).map(b => { const [x, y, bw, bh] = b.raw, X = clamp(x * sx, 0, W), Y = clamp(y * sy, 0, H); return { x: X, y: Y, w: clamp((x + bw) * sx, 0, W) - X, h: clamp((y + bh) * sy, 0, H) - Y, score: b.score }; });
}

// ---------------------------------------------------------------- 2) 글자 읽기
async function recognize(src, b) {
  if (FAKE && FAKE.rec) return { text: '한글 시험', score: 1 };
  const s = await sess('rec'), o = await ort(), D = await getDict();
  const H = 48, ratio = Math.max(320 / 48, b.w / b.h), Wt = Math.ceil(H * ratio), rw = Math.min(Wt, Math.ceil(H * b.w / b.h));
  const c = cnv(rw, H), g = gx(c); g.imageSmoothingQuality = 'high'; g.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, rw, H);
  const d = g.getImageData(0, 0, rw, H).data, a = new Float32Array(3 * H * Wt), pl = H * Wt;
  for (let y = 0; y < H; y++) for (let x = 0; x < rw; x++) { const i = (y * rw + x) * 4, j = y * Wt + x; a[j] = d[i + 2] / 127.5 - 1; a[pl + j] = d[i + 1] / 127.5 - 1; a[2 * pl + j] = d[i] / 127.5 - 1; }
  const out = await s.run({ [s.inputNames[0]]: new o.Tensor('float32', a, [1, 3, H, Wt]) }), t = out[s.outputNames[0]], [, T, C] = t.dims, p = t.data;
  const ch = [], at = []; let sc = 0, n = 0, last = 0;
  for (let i = 0; i < T; i++) {
    let m = 0, mi = 0; for (let j = 0; j < C; j++) { const v = p[i * C + j]; if (v > m) { m = v; mi = j; } }
    if (mi && mi !== last) { ch.push(D[mi] || ''); at.push(i); sc += m; n++; }
    last = mi;
  }
  // 한국어 인식 모델은 띄어쓰기를 자주 빠뜨려서, 글자 줄 그림에서 넓은 빈 세로 띠(단어 사이)를 찾아 띄어쓰기를 넣는다
  const gray = new Float32Array(rw * H); for (let i = 0; i < rw * H; i++) gray[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
  const hist = new Float64Array(256); for (const v of gray) hist[v | 0]++;
  let best = 0, th = 128, sum = 0, sB = 0, wB = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB || wB === gray.length) continue; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / (gray.length - wB), v = wB * (gray.length - wB) * (mB - mF) ** 2; if (v > best) { best = v; th = i; } }
  let edgeDark = 0, en = 0; for (let x = 0; x < rw; x++) for (const y of [0, H - 1]) { edgeDark += gray[y * rw + x] < th ? 1 : 0; en++; }
  const inkDark = edgeDark / en < 0.5, col = new Uint8Array(rw);
  for (let x = 0; x < rw; x++) { let c = 0; for (let y = 4; y < H - 4; y++) if ((gray[y * rw + x] < th) === inkDark) c++; col[x] = c > 1 ? 1 : 0; }
  const runs = []; for (let x = 0; x < rw;) { if (col[x]) { x++; continue; } let e = x; while (e < rw && !col[e]) e++; if (x > 0 && e < rw) runs.push([x, e]); x = e; }
  const rmed = runs.length ? Float64Array.from(runs.map(r => r[1] - r[0])).sort()[runs.length >> 1] : 0;
  const spaces = runs.filter(r => r[1] - r[0] >= Math.max(H * 0.2, rmed * 2.2)).map(r => (r[0] + r[1]) / 2);
  const cx = i => (at[i] + 0.5) * Wt / T;
  let txt = ch[0] || '';
  for (let i = 1; i < ch.length; i++) { if (ch[i] !== ' ' && ch[i - 1] !== ' ' && spaces.some(sx => sx > cx(i - 1) && sx < cx(i))) txt += ' '; txt += ch[i]; }
  txt = txt.replace(/\s+/g, ' ').trim().replace(/^[A-Za-z]\s?(?=[\uac00-\ud7a3])/, '');
  return { text: txt, score: n ? sc / n : 0 };
}

// ---------------------------------------------------------------- 3) 줄 · 칸 묶기
function mergeLines(bs) {
  bs.sort((a, b) => a.y - b.y || a.x - b.x);
  const out = [];
  for (const b of bs) {
    const m = out.find(l => { const ov = Math.min(l.y + l.h, b.y + b.h) - Math.max(l.y, b.y), mh = Math.min(l.h, b.h), r = b.h / l.h, gap = Math.max(b.x - (l.x + l.w), l.x - (b.x + b.w)); return ov > mh * 0.6 && r > 0.75 && r < 1.33 && gap < Math.max(l.h, b.h) * 1.0; });
    if (m) { const x0 = Math.min(m.x, b.x), y0 = Math.min(m.y, b.y), x1 = Math.max(m.x + m.w, b.x + b.w), y1 = Math.max(m.y + m.h, b.y + b.h); m.parts.push(b); Object.assign(m, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); }
    else out.push({ ...b, parts: [b] });
  }
  for (const l of out) { l.parts.sort((a, b) => a.x - b.x); l.text = l.parts.map(p => p.text).join(' '); }
  return out;
}
function groupLines(lines) {
  lines.sort((a, b) => a.y - b.y);
  const groups = [];
  for (const l of lines) {
    const g = groups.find(g => {
      const p = g.lines[g.lines.length - 1], r = l.ink / p.ink, gap = l.y - (p.y + p.h), ov = Math.min(p.x + p.w, l.x + l.w) - Math.max(p.x, l.x);
      const aligned = Math.abs(l.x - p.x) < p.h * 0.6 || Math.abs((l.x + l.w / 2) - (p.x + p.w / 2)) < p.h * 0.6 || ov > Math.min(p.w, l.w) * 0.5;
      return r >= 0.8 && r <= 1.25 && gap < p.h * 0.9 && gap > -p.h * 0.3 && ov > 0 && aligned && sameColor(p.color, l.color);
    });
    if (g) g.lines.push(l); else groups.push({ lines: [l] });
  }
  return groups;
}
function sameColor(a, b) { if (!a || !b) return true; const A = lab(...a), B = lab(...b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) < 38; }

// ---------------------------------------------------------------- 4) 글자 모양 마스크 · 색
function analyzeLine(D, W, H, l) {
  const x0 = Math.floor(l.x), y0 = Math.floor(l.y), x1 = Math.min(W, Math.ceil(l.x + l.w)), y1 = Math.min(H, Math.ceil(l.y + l.h)), w = x1 - x0, h = y1 - y0;
  const L = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y0 + y) * W + x0 + x) * 4, v = lab(D[i], D[i + 1], D[i + 2]); L.set(v, (y * w + x) * 3); }
  // k=2 나누기 (밝기 양 끝에서 시작)
  let lo = 0, hi = 0; for (let i = 1; i < w * h; i++) { if (L[i * 3] < L[lo * 3]) lo = i; if (L[i * 3] > L[hi * 3]) hi = i; }
  let c0 = [L[lo * 3], L[lo * 3 + 1], L[lo * 3 + 2]], c1 = [L[hi * 3], L[hi * 3 + 1], L[hi * 3 + 2]];
  const asg = new Uint8Array(w * h);
  for (let it = 0; it < 7; it++) {
    const s = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let i = 0; i < w * h; i++) {
      const a = (L[i * 3] - c0[0]) ** 2 + (L[i * 3 + 1] - c0[1]) ** 2 + (L[i * 3 + 2] - c0[2]) ** 2, b = (L[i * 3] - c1[0]) ** 2 + (L[i * 3 + 1] - c1[1]) ** 2 + (L[i * 3 + 2] - c1[2]) ** 2, k = a <= b ? 0 : 1;
      asg[i] = k; s[k][0] += L[i * 3]; s[k][1] += L[i * 3 + 1]; s[k][2] += L[i * 3 + 2]; s[k][3]++;
    }
    if (s[0][3]) c0 = s[0].slice(0, 3).map(v => v / s[0][3]); if (s[1][3]) c1 = s[1].slice(0, 3).map(v => v / s[1][3]);
  }
  // 테두리에 많은 쪽 = 바탕
  let e0 = 0, e1 = 0; for (let x = 0; x < w; x++) for (const y of [0, h - 1]) asg[y * w + x] ? e1++ : e0++; for (let y = 0; y < h; y++) for (const x of [0, w - 1]) asg[y * w + x] ? e1++ : e0++;
  const ink = e0 >= e1 ? 1 : 0, sep = Math.hypot(c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]);
  const mask = new Uint8Array(w * h); let n = 0;
  for (let i = 0; i < w * h; i++) if (sep < 15 || asg[i] === ink) { mask[i] = 1; n++; }
  // 글자 색 (위·아래 1/3씩 → 그라데이션인지)
  const top = [[], [], []], bot = [[], [], []], all = [[], [], []];
  let iy0 = h, iy1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (asg[y * w + x] === ink) { const i = ((y0 + y) * W + x0 + x) * 4; for (let c = 0; c < 3; c++) all[c].push(D[i + c]); if (y < iy0) iy0 = y; if (y > iy1) iy1 = y; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (asg[y * w + x] === ink) { const i = ((y0 + y) * W + x0 + x) * 4, f = (y - iy0) / Math.max(1, iy1 - iy0); for (let c = 0; c < 3; c++) { if (f < 0.33) top[c].push(D[i + c]); else if (f > 0.67) bot[c].push(D[i + c]); } }
  const color = all.map(median), ct = top.map(median), cb = bot.map(median), gradD = Math.hypot(ct[0] - cb[0], ct[1] - cb[1], ct[2] - cb[2]);
  // 바탕 고른 정도 (주변 띠)
  return { x0, y0, w, h, mask, color, grad: gradD > 48 && top[0].length > 20 && bot[0].length > 20 ? [ct, cb] : null, ink: Math.max(4, iy1 - iy0 + 1), sep };
}

// ---------------------------------------------------------------- 5) 지우기
function ringStats(D, W, H, x0, y0, w, h, pad) {
  const vals = [[], [], []];
  const X0 = Math.max(0, x0 - pad), Y0 = Math.max(0, y0 - pad), X1 = Math.min(W, x0 + w + pad), Y1 = Math.min(H, y0 + h + pad);
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { if (x >= x0 && x < x0 + w && y >= y0 && y < y0 + h) continue; const i = (y * W + x) * 4; vals[0].push(D[i]); vals[1].push(D[i + 1]); vals[2].push(D[i + 2]); }
  const med = vals.map(median); let ok = 0; const n = vals[0].length;
  for (let i = 0; i < n; i++) if (Math.abs(vals[0][i] - med[0]) <= 14 && Math.abs(vals[1][i] - med[1]) <= 14 && Math.abs(vals[2][i] - med[2]) <= 14) ok++;
  return { med, flat: n ? ok / n : 0 };
}
// 주변에서 안쪽으로 번지게 채우기 (단색·완만한 바탕용)
function diffuseFill(D, W, H, gm, X0, Y0, X1, Y1, init) {
  const w = X1 - X0, h = Y1 - Y0, idx = [];
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) if (gm[y * W + x]) { const i = (y * W + x) * 4; D[i] = init[0]; D[i + 1] = init[1]; D[i + 2] = init[2]; idx.push(y * W + x); }
  const iters = Math.min(400, Math.max(30, Math.round(Math.min(w, h) * 0.8)));
  for (let it = 0; it < iters; it++) for (const p of idx) {
    const x = p % W, y = (p / W) | 0; let r = 0, g = 0, b = 0, n = 0;
    for (const q of [p - 1, p + 1, p - W, p + W]) { const qx = q % W, qy = (q / W) | 0; if (q < 0 || q >= W * H || Math.abs(qx - x) > 1 || qx < X0 - 1 || qx > X1 || qy < Y0 - 1 || qy > Y1) continue; const i = q * 4; r += D[i]; g += D[i + 1]; b += D[i + 2]; n++; }
    if (n) { const i = p * 4; D[i] = r / n; D[i + 1] = g / n; D[i + 2] = b / n; }
  }
}
async function lamaFill(c, gm, W, H, rect, onP) {
  const s = await sess('lama', onP), o = await ort();
  const [rx, ry, rw, rh] = rect, side = Math.min(Math.max(W, H), Math.max(rw * 1.25, rh * 3, 128));
  const cx = rx + rw / 2, cy = ry + rh / 2, sw = Math.min(W, side), sh = Math.min(H, side);
  const X0 = Math.round(clamp(cx - sw / 2, 0, W - sw)), Y0 = Math.round(clamp(cy - sh / 2, 0, H - sh)), SW = Math.round(sw), SH = Math.round(sh), N = 512;
  const t = cnv(N, N), g = gx(t); g.imageSmoothingQuality = 'high'; g.drawImage(c, X0, Y0, SW, SH, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data, img = new Float32Array(3 * N * N), mk = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { img[i] = d[i * 4] / 255; img[N * N + i] = d[i * 4 + 1] / 255; img[2 * N * N + i] = d[i * 4 + 2] / 255; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const sx = Math.min(W - 1, X0 + Math.floor(x * SW / N)), sy = Math.min(H - 1, Y0 + Math.floor(y * SH / N)); mk[y * N + x] = gm[sy * W + sx] ? 1 : 0; }
  const feeds = {}; for (const nm of s.inputNames) feeds[nm] = /mask/i.test(nm) ? new o.Tensor('float32', mk, [1, 1, N, N]) : new o.Tensor('float32', img, [1, 3, N, N]);
  const out = (await s.run(feeds))[s.outputNames[0]].data;
  const big = Math.max(...out.slice(0, 2000)) > 2; // 0–255 또는 0–1
  const od = new ImageData(N, N); for (let i = 0; i < N * N; i++) { const f = big ? 1 : 255; od.data[i * 4] = out[i] * f; od.data[i * 4 + 1] = out[N * N + i] * f; od.data[i * 4 + 2] = out[2 * N * N + i] * f; od.data[i * 4 + 3] = 255; }
  const r = cnv(N, N); r.getContext('2d').putImageData(od, 0, 0);
  const back = cnv(SW, SH), bg = gx(back); bg.imageSmoothingQuality = 'high'; bg.drawImage(r, 0, 0, SW, SH);
  const bd = bg.getImageData(0, 0, SW, SH).data, cg = gx(c), cd = cg.getImageData(X0, Y0, SW, SH);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) if (gm[(Y0 + y) * W + X0 + x]) { const i = (y * SW + x) * 4; cd.data[i] = bd[i]; cd.data[i + 1] = bd[i + 1]; cd.data[i + 2] = bd[i + 2]; }
  cg.putImageData(cd, X0, Y0);
}

// ---------------------------------------------------------------- 6) 번역
let tr = null;
async function translator(onP) {
  if (tr) return tr;
  const T = await import(/* @vite-ignore */ TF_URL);
  T.env.allowLocalModels = false;
  if (self.W4K_TF_ENV) self.W4K_TF_ENV(T.env);     // EXE판: 같이 든 번역 모델 사용
  tr = await T.pipeline('translation', 'Xenova/opus-mt-ko-en', { progress_callback: p => { if (p.status === 'progress' && onP) onP(p.loaded, p.total); } });
  return tr;
}
async function translate(texts, onP, sig) {
  const out = [];
  if (FAKE && FAKE.tr) return texts.map((x, i) => FAKE.tr[i % FAKE.tr.length]);
  let t = null;
  try { t = await translator((a, b) => onP(-1, a, b)); } catch (e) { console.warn('번역 모델을 못 받음', e); return texts.map(() => ''); }
  for (let i = 0; i < texts.length; i++) {
    abortIf(sig);
    try { const r = await t(texts[i], { num_beams: 4, max_new_tokens: 96 }); out.push(cleanEn(texts[i], (r[0] && r[0].translation_text) || '')); } catch (e) { out.push(''); }
    onP(i + 1, texts.length);
  }
  return out;
}
function cleanEn(ko, en) {
  en = en.replace(/\s+/g, ' ').trim();
  if (!/[.!?。]$/.test(ko.trim()) && /\.$/.test(en)) en = en.slice(0, -1);
  return en;
}

// ---------------------------------------------------------------- 7) 영어 배치
const mc = cnv(8, 8).getContext('2d');
function fontOf(b, px) { const f = FB[b.font] || FONTS[0], w = f.weights.reduce((a, c) => Math.abs(c - b.weight) < Math.abs(a - b.weight) ? c : a); return `${b.italic && f.italic ? 'italic ' : ''}${w} ${Math.max(1, px)}px "${f.family}"`; }
function wrap(text, font, maxW) {
  mc.font = font; const lines = [];
  for (const para of (text || '').split('\n')) {
    const ws = para.split(' '); let cur = '';
    for (const w of ws) { const t = cur ? cur + ' ' + w : w; if (!cur || mc.measureText(t).width <= maxW) cur = t; else { lines.push(cur); cur = w; } }
    lines.push(cur);
  }
  return lines;
}
function capRatio(font) { mc.font = font.replace(/\d+px/, '100px'); const m = mc.measureText('H'); return (m.actualBoundingBoxAscent || 72) / 100; }
// 원래 칸 안에 들어가는 글자 크기 (한글 잉크 높이 × 0.78 ÷ 대문자 높이 비율, 안 들어가면 0.95배씩)
function fitSize(b) {
  const cr = capRatio(fontOf(b, 100)); let fs = b.ink * 0.78 / cr;
  const maxW = b.w * 1.04, maxH = b.h * 1.12;
  for (let i = 0; i < 40; i++) {
    const ls = wrap(b.en, fontOf(b, fs), maxW); mc.font = fontOf(b, fs);
    const tw = Math.max(...ls.map(l => mc.measureText(l).width)), th = fs * (ls.length - 1) * b.lineH + fs * cr * 1.25;
    if (tw <= maxW && th <= maxH && ls.length <= Math.max(b.nLines, 1) + (b.nLines >= 2 ? 1 : 1)) break;
    fs *= 0.95;
  }
  return fs;
}
export function layoutBox(b) {
  const fs = b.fs * b.size, font = fontOf(b, fs), ls = wrap(b.en, font, Math.max(b.w * 1.04 * Math.max(1, b.size), fs * 3));
  mc.font = font; const ws = ls.map(l => mc.measureText(l).width), tw = Math.max(1, ...ws), cr = capRatio(font), lh = fs * b.lineH;
  const th = lh * (ls.length - 1) + fs * cr * 1.25;
  const cy = b.y + b.h / 2 + b.dy, top = cy - th / 2;
  const left = b.align === 'center' ? b.x + b.w / 2 - tw / 2 : b.align === 'right' ? b.x + b.w - tw : b.x;
  return { fs, font, lines: ls, ws, tw, th, lh, cr, top, left: left + b.dx };
}
export function boxBounds(st, b) { if (!b.en) return [b.x + b.dx, b.y + b.dy, b.w, b.h]; const L = layoutBox(b); return [L.left, L.top, L.tw, L.th]; }
function drawBox(g, b, k) {
  const L = layoutBox(b); if (!b.en) return;
  g.save(); g.scale(k, k); g.font = L.font; g.textBaseline = 'alphabetic';
  const hl = new Set((b.hl || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
  const fill = () => { if (b.grad && b.grad2) { const gr = g.createLinearGradient(0, L.top, 0, L.top + L.th); gr.addColorStop(0, b.color); gr.addColorStop(1, b.grad2); return gr; } return b.color; };
  if (b.shadow > 0) { g.shadowColor = `rgba(0,0,0,${0.25 + b.shadow / 160})`; g.shadowBlur = L.fs * 0.06 + b.shadow / 100 * L.fs * 0.22; g.shadowOffsetY = L.fs * 0.04 * b.shadow / 100 * k; }
  L.lines.forEach((ln, i) => {
    const x0 = b.align === 'center' ? L.left + (L.tw - L.ws[i]) / 2 : b.align === 'right' ? L.left + L.tw - L.ws[i] : L.left, y = L.top + L.fs * L.cr * 1.1 + i * L.lh;
    if (!hl.size) { g.fillStyle = fill(); g.fillText(ln, x0, y); return; }
    let x = x0; const sp = g.measureText(' ').width;
    for (const w of ln.split(' ')) { g.fillStyle = hl.has(w.toLowerCase().replace(/[^a-z0-9']/g, '')) ? (b.hlColor || '#f5c518') : fill(); g.fillText(w, x, y); x += g.measureText(w).width + sp; }
  });
  g.restore();
}
export async function ensureFonts(st) {
  const fs = new Set(st.boxes.map(b => fontOf(b, 40)));
  await Promise.all([...fs].map(f => document.fonts.load(f, 'Ag').catch(() => { })));
}
// g에 (원본 크기 × k) 로 결과를 그린다
export async function drawTo(g, st, k) {
  await ensureFonts(st);
  g.imageSmoothingQuality = 'high';
  g.drawImage(st.clean, 0, 0, st.w * k, st.h * k);
  for (const b of st.boxes) if (!b.on) { const p = b.pad; g.drawImage(st.src, b.x - p, b.y - p, b.w + 2 * p, b.h + 2 * p, (b.x - p) * k, (b.y - p) * k, (b.w + 2 * p) * k, (b.h + 2 * p) * k); }
  for (const b of st.boxes) if (b.on) drawBox(g, b, k);
}

// ---------------------------------------------------------------- 같은 종류 칸 크기 맞추기
export function unify(st, on = true) {
  for (const b of st.boxes) b.fs = b.fsOwn;
  if (!on) return;
  const done = new Set();
  for (const a of st.boxes) {
    if (done.has(a)) continue;
    const same = st.boxes.filter(b => !done.has(b) && b.ink / a.ink >= 0.85 && b.ink / a.ink <= 1.18 && b.w / a.w >= 0.6 && b.w / a.w <= 1.6 && b.font === a.font);
    const m = Math.min(...same.map(b => b.fsOwn)); same.forEach(b => { b.fs = m; done.add(b); });
  }
}

// ---------------------------------------------------------------- 사용자 수정 저장·적용 (드라이브 동기화용)
const EK = ['en', 'font', 'weight', 'italic', 'size', 'shadow', 'align', 'color', 'grad', 'hl', 'hlColor', 'on', 'dx', 'dy'];
// 칸 이름 = 읽은 한글(띄어쓰기 없앰). 윈도우 v2도 같은 규칙으로 찾아 맞춘다
export const editKey = ko => (ko || '').replace(/\s+/g, '');
export function edits(st) { const o = {}; for (const b of st.boxes) { const e = {}; for (const k of EK) if (b[k] !== b.auto[k]) e[k] = b[k]; if (Object.keys(e).length) o[editKey(b.ko)] = e; } return o; }
export function applyEdits(st, e) { if (!e) return; for (const b of st.boxes) { Object.assign(b, b.auto); const x = e[editKey(b.ko)]; if (x) Object.assign(b, x); } }

// ---------------------------------------------------------------- 전체 순서
export async function analyze(bitmap, onP = () => { }, sig) {
  const W = bitmap.width, H = bitmap.height;
  const src = cnv(W, H); src.getContext('2d').drawImage(bitmap, 0, 0);
  const prog = (msg, f) => onP(msg, f);
  prog('AI 글자 모델 받는 중…', 0.02);
  await sess('det', (a, b) => prog(`글자 찾기 모델 받는 중 ${b ? Math.round(a / b * 100) + '%' : ''}`, 0.02));
  if (!(FAKE && FAKE.rec)) await sess('rec', (a, b) => prog(`글자 읽기 모델 받는 중 ${b ? Math.round(a / b * 100) + '%' : ''}`, 0.04));
  prog('글자 위치 찾는 중…', 0.08); await tick();
  const dets = await detect(src, W, H, sig);
  prog(`글자 읽는 중… (0/${dets.length})`, 0.12);
  const kept = [];
  for (let i = 0; i < dets.length; i++) {
    abortIf(sig); const b = dets[i];
    if (b.h > b.w * 1.5) continue; // 세로 글자는 건너뜀
    const r = await recognize(src, b);
    if (r.score > 0.3 && HANGUL.test(r.text)) kept.push({ ...b, text: r.text });
    if (i % 3 === 0) { prog(`글자 읽는 중… (${i + 1}/${dets.length})`, 0.12 + 0.25 * i / dets.length); await tick(); }
  }
  const D = gx(src).getImageData(0, 0, W, H).data;
  const lines = mergeLines(kept);
  for (const l of lines) Object.assign(l, analyzeLine(D, W, H, l));
  const groups = groupLines(lines);

  // 지우기
  prog('한글 지우는 중…', 0.4); await tick();
  const clean = cnv(W, H), cg = gx(clean); cg.drawImage(bitmap, 0, 0);
  const cd = cg.getImageData(0, 0, W, H), gm = new Uint8Array(W * H), hard = [];
  for (const l of lines) {
    const r = Math.max(2, Math.round(l.ink * 0.1));
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (l.mask[y * l.w + x]) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const X = l.x0 + x + dx, Y = l.y0 + y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) gm[Y * W + X] = 1; }
  }
  for (const l of lines) {
    const pad = Math.max(4, Math.round(l.ink * 0.25)), rs = ringStats(D, W, H, l.x0, l.y0, l.w, l.h, pad);
    if (rs.flat >= 0.8) diffuseFill(cd.data, W, H, gm, Math.max(0, l.x0 - pad), Math.max(0, l.y0 - pad), Math.min(W, l.x0 + l.w + pad), Math.min(H, l.y0 + l.h + pad), rs.med);
    else hard.push(l);
  }
  cg.putImageData(cd, 0, 0);
  let lamaOk = true;
  for (let i = 0; i < hard.length; i++) {
    abortIf(sig); const l = hard[i];
    prog(`복잡한 바탕 다시 그리는 중… (${i + 1}/${hard.length})`, 0.45 + 0.25 * i / hard.length);
    if (lamaOk) {
      try { await lamaFill(clean, gm, W, H, [l.x0, l.y0, l.w, l.h], (a, b) => prog(`바탕 그리기 모델 받는 중 (처음 한 번, 약 200MB) ${b ? Math.round(a / b * 100) + '%' : ''}`, 0.45)); continue; }
      catch (e) { if (e.name === 'AbortError') throw e; console.warn('LaMa 실패 → 주변색 채움', e); lamaOk = false; }
    }
    const cdd = cg.getImageData(0, 0, W, H), pad = Math.max(4, Math.round(l.ink * 0.25)), rs = ringStats(D, W, H, l.x0, l.y0, l.w, l.h, pad);
    diffuseFill(cdd.data, W, H, gm, Math.max(0, l.x0 - pad), Math.max(0, l.y0 - pad), Math.min(W, l.x0 + l.w + pad), Math.min(H, l.y0 + l.h + pad), rs.med);
    cg.putImageData(cdd, 0, 0);
    await tick();
  }

  // 번역
  prog('영어로 번역하는 중…', 0.72); await tick();
  const kos = groups.map(g => g.lines.map(l => l.text).join(' '));
  const ens = await translate(kos, (i, a, b) => { if (i < 0) prog(`번역 모델 받는 중 (처음 한 번, 약 80MB) ${b ? Math.round(a / b * 100) + '%' : ''}`, 0.72); else prog(`영어로 번역하는 중… (${i}/${a})`, 0.72 + 0.2 * i / a); }, sig);

  // 칸 만들기
  const allInk = lines.map(l => l.ink), medInk = median(allInk);
  const boxes = groups.map((g, i) => {
    const x0 = Math.min(...g.lines.map(l => l.x)), y0 = Math.min(...g.lines.map(l => l.y)), x1 = Math.max(...g.lines.map(l => l.x + l.w)), y1 = Math.max(...g.lines.map(l => l.y + l.h));
    const ink = median(g.lines.map(l => l.ink)), title = ink > medInk * 1.35 || (g.lines.length <= 2 && ink >= medInk * 1.2);
    const lefts = g.lines.map(l => l.x), centers = g.lines.map(l => l.x + l.w / 2), spread = a => Math.max(...a) - Math.min(...a);
    let align = g.lines.length > 1 ? (spread(centers) < spread(lefts) * 0.6 ? 'center' : 'left') : (Math.abs((x0 + x1) / 2 - W / 2) < W * 0.08 ? 'center' : 'left');
    const c = g.lines[0].color, gr = g.lines[0].grad;
    const b = {
      id: 'b' + i, ko: kos[i], en: ens[i] || '', x: x0, y: y0, w: x1 - x0, h: y1 - y0, ink, nLines: g.lines.length, pad: Math.max(4, Math.round(ink * 0.3)),
      font: title ? 'montserrat' : 'inter', weight: title ? 700 : 500, italic: false, size: 1, shadow: 0, align,
      color: hex(gr ? gr[0] : c), origColor: hex(gr ? gr[0] : c), grad: !!gr, origGrad: !!gr, grad2: gr ? hex(gr[1]) : '', hl: '', hlColor: '#f5c518', on: true, dx: 0, dy: 0,
      lineH: title ? 1.18 : 1.4,
    };
    b.fsOwn = b.fs = fitSize(b);
    return b;
  });
  const st = { w: W, h: H, src, clean, boxes };
  await ensureFonts(st);
  for (const b of boxes) b.fsOwn = b.fs = fitSize(b);
  unify(st, true);
  for (const b of boxes) b.auto = Object.fromEntries(EK.map(k => [k, b[k]]));
  prog('완료', 1);
  return st;
}
