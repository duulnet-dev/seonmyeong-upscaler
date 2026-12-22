// 문구 넣기 — 윈도우 v2 quote.py / typo.py 와 같은 규칙 (글꼴 짝, 자리 후보, 자동 색, 줄바꿈·크기 맞춤)
import * as FX from './fx.js';

export const FONTS = [
  { key: 'playfair', family: 'Playfair Display', label: 'Playfair Display · 우아한 세리프', cat: 'serif', weights: [400, 500, 600, 700, 800, 900], italic: true },
  { key: 'cormorant', family: 'Cormorant Garamond', label: 'Cormorant Garamond · 클래식 세리프', cat: 'serif', weights: [300, 400, 500, 600, 700], italic: true },
  { key: 'lora', family: 'Lora', label: 'Lora · 부드러운 세리프', cat: 'serif', weights: [400, 500, 600, 700], italic: true },
  { key: 'greatvibes', family: 'Great Vibes', label: 'Great Vibes · 우아한 필기체', cat: 'script', weights: [400] },
  { key: 'dancing', family: 'Dancing Script', label: 'Dancing Script · 경쾌한 필기체', cat: 'script', weights: [400, 500, 600, 700] },
  { key: 'allura', family: 'Allura', label: 'Allura · 가는 필기체', cat: 'script', weights: [400] },
  { key: 'caveat', family: 'Caveat', label: 'Caveat · 손글씨', cat: 'script', weights: [400, 500, 600, 700] },
  { key: 'gochi', family: 'Gochi Hand', label: 'Gochi Hand · 굵은 손글씨', cat: 'script', weights: [400] },
  { key: 'montserrat', family: 'Montserrat', label: 'Montserrat · 모던 고딕', cat: 'sans', weights: [300, 400, 500, 600, 700, 800, 900], italic: true },
  { key: 'raleway', family: 'Raleway', label: 'Raleway · 세련된 고딕', cat: 'sans', weights: [300, 400, 500, 600, 700, 800, 900] },
  { key: 'inter', family: 'Inter', label: 'Inter · 본문용 고딕', cat: 'sans', weights: [300, 400, 500, 600, 700, 800, 900], italic: true },
];
export const FONT_BY_KEY = Object.fromEntries(FONTS.map(f => [f.key, f]));
export const WEIGHT_NAMES = { 300: '가늘게', 400: '보통', 500: '중간', 600: '약간 굵게', 700: '굵게', 800: '아주 굵게', 900: '가장 굵게' };
export const THEMES = [
  { name: '우아한 명언', font: 'playfair', weight: 600, italic: false, sub_font: 'montserrat', sub_weight: 500, sub_upper: true, sub_tracking: 0.22, tracking: 0, line_h: 1.12 },
  { name: '감성 필기체', font: 'greatvibes', weight: 400, italic: false, sub_font: 'lora', sub_weight: 400, sub_upper: false, sub_tracking: 0.02, tracking: 0, line_h: 1.05, sub_italic: true },
  { name: '모던 굵은 고딕', font: 'montserrat', weight: 800, italic: false, sub_font: 'inter', sub_weight: 400, sub_upper: false, sub_tracking: 0.01, tracking: -0.01, line_h: 1.08 },
  { name: '클래식 이탤릭', font: 'cormorant', weight: 500, italic: true, sub_font: 'raleway', sub_weight: 500, sub_upper: true, sub_tracking: 0.25, tracking: 0, line_h: 1.08 },
  { name: '경쾌한 손글씨', font: 'dancing', weight: 600, italic: false, sub_font: 'montserrat', sub_weight: 400, sub_upper: true, sub_tracking: 0.18, tracking: 0, line_h: 1.1 },
  { name: '담백한 대문자', font: 'raleway', weight: 300, italic: false, upper: true, sub_font: 'playfair', sub_weight: 400, sub_italic: true, sub_upper: false, sub_tracking: 0, tracking: 0.12, line_h: 1.2 },
  { name: '부드러운 세리프', font: 'lora', weight: 500, italic: false, sub_font: 'caveat', sub_weight: 500, sub_upper: false, sub_tracking: 0, tracking: 0, line_h: 1.15 },
  { name: '가는 필기체', font: 'allura', weight: 400, italic: false, sub_font: 'cormorant', sub_weight: 500, sub_upper: true, sub_tracking: 0.2, tracking: 0, line_h: 1.0 },
];
export const SLOTS_LAND = [
  ['가운데', .14, .24, .72, .52, 'center', 'center'], ['왼쪽', .06, .16, .44, .68, 'left', 'center'], ['오른쪽', .50, .16, .44, .68, 'right', 'center'],
  ['위쪽', .12, .06, .76, .34, 'center', 'top'], ['아래 자막', .12, .64, .76, .28, 'center', 'bottom'], ['왼쪽 위', .06, .07, .52, .42, 'left', 'top'],
  ['왼쪽 아래', .06, .54, .52, .38, 'left', 'bottom'], ['오른쪽 위', .44, .07, .50, .42, 'right', 'top'],
];
export const SLOTS_PORT = [
  ['가운데', .09, .38, .82, .30, 'center', 'center'], ['아래', .09, .62, .82, .28, 'center', 'bottom'], ['가운데 왼쪽', .08, .40, .74, .30, 'left', 'center'],
  ['아래 왼쪽', .08, .64, .74, .26, 'left', 'bottom'], ['가운데 위', .09, .37, .82, .22, 'center', 'top'],
];
export function newSpec() {
  return { main: '', sub: '', font: 'playfair', weight: 600, italic: false, upper: false, tracking: 0, line_h: 1.12, sub_font: 'montserrat', sub_weight: 500, sub_italic: false, sub_upper: true, sub_tracking: 0.22, size: 0.075, sub_ratio: 0.36, align: 'auto', color: '', sub_color: '', shadow: -1, outline: 0, outline_color: '#000000', variant: 0, theme: 0, style: '', adapt: true, places: {} };
}
export const hasText = s => !!(s && ((s.main || '').trim() || (s.sub || '').trim()));
export function applyTheme(s, i) {
  const th = THEMES[((i % THEMES.length) + THEMES.length) % THEMES.length];
  s.theme = THEMES.indexOf(th); s.font = th.font; s.weight = th.weight; s.italic = !!th.italic; s.upper = !!th.upper;
  s.tracking = th.tracking || 0; s.line_h = th.line_h || 1.12; s.sub_font = th.sub_font; s.sub_weight = th.sub_weight;
  s.sub_italic = !!th.sub_italic; s.sub_upper = !!th.sub_upper; s.sub_tracking = th.sub_tracking || 0;
}

// ---------------------------------------------------------------- 글자 배치
const mc = new OffscreenCanvas(8, 8).getContext('2d');
const nearestW = (fi, w) => fi.weights.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a);
export function fontCss(key, px, weight = 400, italic = false) {
  const fi = FONT_BY_KEY[key] || FONTS[0];
  return `${italic && fi.italic ? 'italic ' : ''}${nearestW(fi, weight)} ${Math.max(1, px)}px "${fi.family}"`;
}
function measure(font, ls, s) { mc.font = font; mc.letterSpacing = ls + 'px'; return mc.measureText(s); }
function wordsLines(text, font, ls, maxW, wrap) {
  const out = [];
  for (const para of text.split('\n')) {
    if (!wrap || maxW <= 0) { out.push(para); continue; }
    let line = '';
    for (const w of para.split(' ')) { const cand = line ? line + ' ' + w : w; if (line && measure(font, ls, cand).width > maxW) { out.push(line); line = w; } else line = cand; }
    out.push(line);
  }
  return out;
}
function balanced(lines, font, ls) {
  if (lines.length < 2) return lines;
  const text = lines.join(' '); let best = lines, w = Math.max(...lines.map(l => measure(font, ls, l).width));
  for (let i = 0; i < 12; i++) { w *= 0.94; const c = wordsLines(text, font, ls, w, true); if (c.length > lines.length) break; best = c; }
  return best;
}
// st: {font, weight, italic, size, line_h, tracking, upper}
export function layout(text, st, maxW, maxH, wrap = true, fit = true, minSize = 6, balance = true) {
  if (st.upper) text = text.toUpperCase();
  let size = st.size;
  for (; ;) {
    const font = fontCss(st.font, size, st.weight, st.italic), ls = (st.tracking || 0) * size;
    let lines = wordsLines(text, font, ls, maxW, wrap);
    if (wrap && balance && lines.length > 1 && !text.includes('\n')) lines = balanced(lines, font, ls);
    const widths = lines.map(l => measure(font, ls, l).width), m = measure(font, ls, 'Hg');
    const asc = m.fontBoundingBoxAscent ?? size * 0.9, desc = m.fontBoundingBoxDescent ?? size * 0.25, lp = size * (st.line_h || 1.18);
    const laid = { font, ls, lines, widths, line_px: lp, ascent: asc, descent: desc, size, get height() { return this.line_px * (this.lines.length - 1) + this.ascent + this.descent; }, get width() { return Math.max(0, ...this.widths); } };
    const tooW = maxW > 0 && laid.width > maxW * 1.001, tooH = maxH > 0 && laid.height > maxH * 1.001;
    if (!fit || !(tooW || tooH) || size <= minSize) return laid;
    size *= 0.95;
  }
}
// 블록 하나 그리기 (그림자·외곽선·그라데이션·강조 단어). 그려진 사각형을 돌려준다
export function drawBlock(g, b) {
  const st = b.style; if (!(b.text || '').trim()) return null;
  const [x, y, w, h] = b.rect, laid = layout(b.text, st, w, h, b.wrap !== false, b.fit !== false);
  const ty = b.valign === 'top' ? y : b.valign === 'bottom' ? y + h - laid.height : y + (h - laid.height) / 2;
  const hl = {}; for (const [k, v] of Object.entries(st.highlights || {})) hl[k.toLowerCase().replace(/^[.,!?;:"']+|[.,!?;:"']+$/g, '')] = v;
  const words = []; let x0 = Infinity, x1 = -Infinity;
  g.save();
  if (b.angle) { g.translate(x + w / 2, y + h / 2); g.rotate(b.angle * Math.PI / 180); g.translate(-(x + w / 2), -(y + h / 2)); }
  g.font = laid.font; g.letterSpacing = laid.ls + 'px'; g.textBaseline = 'alphabetic';
  const space = g.measureText(' ').width;
  laid.lines.forEach((line, i) => {
    const lw = laid.widths[i]; let lx = st.align === 'left' ? x : st.align === 'right' ? x + w - lw : x + (w - lw) / 2;
    x0 = Math.min(x0, lx); x1 = Math.max(x1, lx + lw);
    const base = ty + laid.ascent + i * laid.line_px;
    for (const word of line.split(' ')) { const key = word.toLowerCase().replace(/^[.,!?;:"'“”‘’]+|[.,!?;:"'“”‘’]+$/g, ''); words.push([word, lx, base, hl[key]]); lx += g.measureText(word).width + space; }
  });
  const size = laid.size;
  if (st.shadow > 0) {
    g.save(); g.shadowColor = `rgba(0,0,0,${Math.min(1, st.shadow)})`; g.shadowBlur = Math.max(1, (st.shadow_blur ?? 0.08) * size); g.shadowOffsetX = g.shadowOffsetY = (st.shadow_off ?? 0.04) * size;
    g.fillStyle = '#000'; for (const [wd, wx, wy] of words) g.fillText(wd, wx, wy); g.restore();
    // 그림자만 남기려고 같은 자리에 글자를 다시 그린다 (아래에서 덮임)
  }
  if (st.outline > 0) { g.lineJoin = 'round'; g.strokeStyle = st.outline_color || '#000'; g.lineWidth = st.outline * size * 2; for (const [wd, wx, wy] of words) g.strokeText(wd, wx, wy); }
  let brush = st.color;
  if (st.gradient && st.gradient.length > 1) { const top = ty + laid.ascent - size * 0.72, bot = ty + laid.height - laid.descent, gr = g.createLinearGradient(0, top, 0, bot); st.gradient.forEach((c, i) => gr.addColorStop(i / (st.gradient.length - 1), c)); brush = gr; }
  for (const [wd, wx, wy, col] of words) { g.fillStyle = col || brush; g.fillText(wd, wx, wy); }
  g.restore();
  return [x0, ty, x1 - x0, laid.height];
}

// ---------------------------------------------------------------- 색
const luma = (d, n) => { let s = 0; for (let i = 0; i < n; i++) s += 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]; return s / n / 255; };
function rgb2hsv(r, g, b) { const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; let h = 0; if (d) { h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 30; if (h < 0) h += 180; } return [h, M ? d / M * 255 : 0, M]; }
function hsv2hex(h, s, v) { h = h * 2; s /= 255; v /= 255; const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c; let [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return '#' + [r, g, b].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join(''); }
function accent(d, n, darkText) {
  const hsv = []; for (let i = 0; i < n; i++) hsv.push(rgb2hsv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]));
  const sats = hsv.map(v => v[1]).sort((a, b) => a - b);
  if (!sats.length || sats[sats.length - 1] < 60) return darkText ? '#3a3a40' : '#f3e9d2';
  const p85 = sats[Math.floor(sats.length * 0.85)], pick = hsv.filter(v => v[1] >= p85);
  const med = a => { a = a.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  let h = med(pick.map(v => v[0])), s = Math.min(200, med(pick.map(v => v[1])));
  if (!darkText) s = Math.min(s, 110);
  return hsv2hex(h, s, darkText ? 95 : 245);
}
export function colorsFor(d, w, h) {
  const n = w * h; if (!n) return ['#ffffff', '#f3e9d2', 0.35];
  const L = luma(d, n);
  // 복잡도 (라플라시안 표준편차/40)
  let s = 0, s2 = 0, k = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const g = i => d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114, i = y * w + x; const v = g(i - 1) + g(i + 1) + g(i - w) + g(i + w) - 4 * g(i); s += v; s2 += v * v; k++; }
  const busy = k ? Math.sqrt(Math.max(0, s2 / k - (s / k) ** 2)) / 40 : 0;
  const dark = L > 0.62, main = dark ? '#1d1c22' : '#fffdf8', sub = accent(d, n, dark);
  let shadow = (dark ? 0.18 : 0.42) + Math.min(0.25, busy * 0.1); if (dark) shadow = Math.min(shadow, 0.22);
  return [main, sub, Math.round(shadow * 100) / 100];
}

// ---------------------------------------------------------------- 자리 고르기
function mstyle(spec, msize, align, col, shadow) { return { font: spec.font, weight: spec.weight, italic: spec.italic, size: msize, color: col, align, line_h: spec.line_h, tracking: spec.tracking, upper: spec.upper, shadow, outline: spec.outline, outline_color: spec.outline_color }; }
function sstyle(spec, msize, align, col, shadow) { return { font: spec.sub_font, weight: spec.sub_weight, italic: spec.sub_italic, size: msize * spec.sub_ratio, color: col, align, line_h: 1.35, tracking: spec.sub_tracking, upper: spec.sub_upper, shadow: shadow * 0.9, outline: spec.outline * 0.7, outline_color: spec.outline_color }; }
export function blocksInBox(spec, W, H, box, align, valign, mainCol, subCol, shadow) {
  const bx = box[0] * W, by = box[1] * H, bw = box[2] * W, bh = box[3] * H, msize = spec.size * Math.min(W, H);
  const ms = mstyle(spec, msize, align, mainCol, shadow), ss = sstyle(spec, msize, align, subCol, shadow);
  const mt = (spec.main || '').trim(), stx = (spec.sub || '').trim(), gap = msize * 0.55;
  let scale = 1, lm, ls, hm, hs, total;
  for (let i = 0; i < 40; i++) {
    lm = mt ? layout(mt, { ...ms, size: ms.size * scale }, bw, 0) : null; ls = stx ? layout(stx, { ...ss, size: ss.size * scale }, bw, 0) : null;
    hm = lm ? lm.height : 0; hs = ls ? ls.height : 0; total = hm + hs + (lm && ls ? gap * scale : 0);
    if (total <= bh || scale < 0.2) break; scale *= 0.94;
  }
  let y = valign === 'top' ? by : valign === 'bottom' ? by + bh - total : by + (bh - total) / 2;
  const out = [];
  if (lm) { out.push({ text: mt, style: { ...ms, size: lm.size }, rect: [bx, y, bw, hm], valign: 'top' }); y += hm + gap * scale; }
  if (ls) out.push({ text: stx, style: { ...ss, size: ls.size }, rect: [bx, y, bw, hs], valign: 'top' });
  return out;
}
export function textBBox(blocks) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of blocks) { const [x, y, w, h] = b.rect, lw = layout(b.text, b.style, w, 0, true, false).width; const lx = b.style.align === 'left' ? x : b.style.align === 'right' ? x + w - lw : x + (w - lw) / 2; x0 = Math.min(x0, lx); x1 = Math.max(x1, lx + lw); y0 = Math.min(y0, y); y1 = Math.max(y1, y + h); }
  return x0 === Infinity ? null : [x0, y0, x1 - x0, y1 - y0];
}
// frame: 크롭된 배경 (canvas/bitmap). 결과는 정규화 값
export function autoPlace(spec, frame, variant = 0) {
  const W = frame.width, H = frame.height, k = 480 / Math.max(W, H), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(frame, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h); for (let i = 0; i < w * h; i++) gray[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
  // 눈길(간이: 주변과 다른 정도 + 채도) & 가장자리
  const sal = new Float32Array(w * h), edge = new Float32Array(w * h);
  const mean = blurF(gray, w, h, 12);
  for (let i = 0; i < w * h; i++) { const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], M = Math.max(r, gg, b), m = Math.min(r, gg, b); sal[i] = Math.abs(gray[i] - mean[i]) / 255 * 2 + 0.25 * (M ? (M - m) / M : 0); }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; edge[i] = Math.abs(gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i]); }
  const eb = blurF(edge, w, h, 4); const sorted = Array.from(eb).sort((a, b) => a - b), p98 = sorted[Math.floor(sorted.length * 0.98)] + 1e-6;
  const salS = blurF(sal, w, h, 3); let smax = 1e-6; for (const v of salS) smax = Math.max(smax, v);
  const portrait = H > W * 1.1, slots = portrait ? SLOTS_PORT : SLOTS_LAND, scored = [];
  slots.forEach(([name, x, y, bw, bh, al, va], i) => {
    const al2 = spec.align === 'auto' ? al : spec.align, bb = textBBox(blocksInBox(spec, w, h, [x, y, bw, bh], al2, va, '#fff', '#fff', 0)); if (!bb) return;
    const x0 = Math.max(0, Math.floor(bb[0] - 4)), y0 = Math.max(0, Math.floor(bb[1] - 4)), x1 = Math.min(w, Math.floor(bb[0] + bb[2] + 4)), y1 = Math.min(h, Math.floor(bb[1] + bb[3] + 4));
    if (x1 <= x0 || y1 <= y0) return;
    let s1 = 0, s2 = 0, n = 0; for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s1 += salS[yy * w + xx] / smax; s2 += Math.min(2, eb[yy * w + xx] / p98); n++; }
    scored.push([s1 / n * 2.2 + s2 / n * 0.8 + 0.04 * i, i]);
  });
  scored.sort((a, b) => a[0] - b[0]); if (!scored.length) scored.push([0, 0]);
  const pick = scored[variant % Math.min(scored.length, 4)][1], [name, x, y, bw, bh, al, va] = slots[pick];
  const al2 = spec.align === 'auto' ? al : spec.align, bb = textBBox(blocksInBox(spec, w, h, [x, y, bw, bh], al2, va, '#fff', '#fff', 0)) || [x * w, y * h, bw * w, bh * h];
  const rx0 = Math.max(0, Math.floor(bb[0])), ry0 = Math.max(0, Math.floor(bb[1])), rx1 = Math.min(w, Math.floor(bb[0] + bb[2])), ry1 = Math.min(h, Math.floor(bb[1] + bb[3]));
  const rw = Math.max(1, rx1 - rx0), rh = Math.max(1, ry1 - ry0), reg = g.getImageData(rx0, ry0, rw, rh).data;
  const [main, sub, shadow] = colorsFor(reg, rw, rh);
  return { slot: name, box: [x, y, bw, bh], align: al, valign: va, color: main, sub_color: sub, shadow };
}
function blurF(a, w, h, r) { const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, n = 0; for (let x = -r; x <= r; x++) if (x >= 0 && x < w) { s += a[y * w + x]; n++; } for (let x = 0; x < w; x++) { t[y * w + x] = s / n; const xa = x + r + 1, xr = x - r; if (xa < w) { s += a[y * w + xa]; n++; } if (xr >= 0) { s -= a[y * w + xr]; n--; } } }
  for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = -r; y <= r; y++) if (y >= 0 && y < h) { s += t[y * w + x]; n++; } for (let y = 0; y < h; y++) { o[y * w + x] = s / n; const ya = y + r + 1, yr = y - r; if (ya < h) { s += t[ya * w + x]; n++; } if (yr >= 0) { s -= t[yr * w + x]; n--; } } }
  return o; }
export function ensurePlace(spec, key, frame) { if (!spec.places[key] && frame && hasText(spec)) spec.places[key] = autoPlace(spec, frame, spec.variant); return spec.places[key]; }
export function blocksFor(spec, key, W, H) {
  if (!hasText(spec)) return [];
  const pl = spec.places[key] || { box: [.14, .24, .72, .52], align: 'center', valign: 'center', color: '#ffffff', sub_color: '#f3e9d2', shadow: 0.4 };
  const al = spec.align === 'auto' ? pl.align : spec.align, sh = spec.shadow < 0 ? pl.shadow : spec.shadow;
  return blocksInBox(spec, W, H, pl.box, al, pl.valign, spec.color || pl.color, spec.sub_color || pl.sub_color, sh);
}
export function movePlace(spec, key, dx, dy) {
  const pl = spec.places[key]; if (!pl) return; let [x, y, w, h] = pl.box;
  x = Math.min(Math.max(-0.2, x + dx), 1.2 - w); y = Math.min(Math.max(-0.2, y + dy), 1.2 - h); pl.box = [x, y, w, h];
}
export function styleBox(spec, key) {
  const pl = spec.places[key]; if (!pl) return null; const [x, y, w, h] = pl.box, k = Math.min(1.6, Math.max(0.4, spec.size / 0.075)) * 0.92, cx = x + w / 2, cy = y + h / 2;
  return [cx - w * k / 2, cy - h * k / 2, w * k, h * k];
}
export async function ensureFonts(spec) {
  const fams = [FONT_BY_KEY[spec.font], FONT_BY_KEY[spec.sub_font]].filter(Boolean);
  await Promise.all(fams.flatMap(f => f.weights.map(w => document.fonts.load(`${w} 40px "${f.family}"`).catch(() => { })))
    .concat(fams.filter(f => f.italic).map(f => document.fonts.load(`italic 500 40px "${f.family}"`).catch(() => { }))));
}
// 캔버스 g(W×H, 이미 크롭된 배경이 그려진 상태)에 문구를 그린다
export async function renderQuote(g, W, H, spec, key) {
  if (!hasText(spec)) return;
  if (spec.style) {
    const b = styleBox(spec, key); if (!b) return;
    const main = (spec.main || '').trim() ? spec.main : spec.sub, sub = (spec.main || '').trim() ? spec.sub : '';
    await FX.render(g, W, H, spec.style, main, sub, [b[0] * W, b[1] * H, b[2] * W, b[3] * H], spec.variant, spec.color, spec.adapt);
    return;
  }
  await ensureFonts(spec);
  for (const b of blocksFor(spec, key, W, H)) drawBlock(g, b);
}
