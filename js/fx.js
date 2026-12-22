// 디자인 글자 30종 — 윈도우 v2 seonmyeong/fx.py 를 브라우저(캔버스)로 옮긴 것.
// 값(글꼴·비율·색·두께)은 원본과 같다. 질감 무늬는 난수 방식이 달라 모양까지 똑같지는 않다.
const HANGUL = /[가-힣ㄱ-ㆎ]/;
export const isKo = s => HANGUL.test(s || '');
const FAM = { 'Nanum Pen': 'Nanum Pen Script' };
const fam = f => FAM[f] || f;
const _fam = (t, en, ko) => isKo(t) ? ko : en;
const hex = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) / 255); };
function rngOf(seed) { let a = (seed * 2654435761 + 12345) >>> 0; const f = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; f.uniform = (lo, hi) => lo + (hi - lo) * f(); return f; }

// ---------------------------------------------------------------- 모양(shape) = 그리기 명령 목록 + 변환
const mc = new OffscreenCanvas(8, 8).getContext('2d');
function fontCss(family, px, weight = 400, italic = false) { return `${italic ? 'italic ' : ''}${weight} ${Math.max(1, Math.round(px * 100) / 100)}px "${fam(family)}"`; }
function setFont(g, op) { g.font = op.font; g.letterSpacing = (op.ls || 0) + 'px'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; }
function opLocalRect(op) {
  if (op.t === 'text') {
    setFont(mc, op); const m = mc.measureText(op.s);
    return [op.x - m.actualBoundingBoxLeft, op.y - m.actualBoundingBoxAscent, op.x + m.actualBoundingBoxRight, op.y + m.actualBoundingBoxDescent];
  }
  return op.r;
}
function rectOf(shape) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const op of shape.ops) {
    const [x0, y0, x1, y1] = opLocalRect(op);
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { const p = op.m.transformPoint({ x, y }); l = Math.min(l, p.x); t = Math.min(t, p.y); r = Math.max(r, p.x); b = Math.max(b, p.y); }
  }
  if (l === Infinity) return R(0, 0, 0, 0);
  return R(l, t, r - l, b - t);
}
const R = (x, y, w, h) => ({ x, y, w, h, get left() { return this.x; }, get top() { return this.y; }, get right() { return this.x + this.w; }, get bottom() { return this.y + this.h; }, get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; } });
const textShape = (s, font, ls = 0) => ({ ops: [{ t: 'text', s, font, ls, x: 0, y: 0, m: new DOMMatrix() }] });
// Path2D 모양: r = 로컬 경계 [x0,y0,x1,y1]
const pathShape = (p, r) => ({ ops: [{ t: 'path', p, r, m: new DOMMatrix() }] });
function mapShape(T, s) { return { ops: s.ops.map(o => ({ ...o, m: T.multiply(o.m) })) }; }
function union(parts, role) { const ops = []; for (const p of parts) if (role == null || p.role === role) ops.push(...p.shape.ops); return { ops }; }
const addShapes = (...ss) => ({ ops: ss.flatMap(s => s.ops) });
const rotAbout = (cx, cy, deg) => new DOMMatrix().translate(cx, cy).rotate(deg).translate(-cx, -cy);

class Part {
  constructor(text, family, size = 1, weight = 400, o = {}) { Object.assign(this, { text, family, size, weight, italic: false, tracking: 0, role: 'main', line: 0, color: '', dx: 0, rot: 0 }, o); this.shape = { ops: [] }; }
}
const P = (text, family, size, o = {}) => new Part(text, family, size, o.weight || 400, o);

function linePaths(parts, gap, align, ref = 100) {
  const lines = new Map(); for (const p of parts) { if (!lines.has(p.line)) lines.set(p.line, []); lines.get(p.line).push(p); }
  let y = 0, prevRole = null; const out = [], widths = [];
  for (const li of [...lines.keys()].sort((a, b) => a - b)) {
    const row = lines.get(li);
    if (prevRole === 'main' && row[0].role === 'sub') y += 0.28 * ref;
    prevRole = row[0].role;
    const paths = []; let x = 0, top = 0, bot = 0;
    for (const p of row) {
      const px = ref * p.size;
      let s = textShape(p.text, fontCss(p.family, px, p.weight, p.italic), p.tracking * px);
      let r = rectOf(s);
      if (p.rot) { s = mapShape(rotAbout(r.cx, r.cy, p.rot), s); r = rectOf(s); }
      s = mapShape(new DOMMatrix().translate(x - r.left + p.dx * ref, 0), s);
      x += r.w + (row.length > 1 ? 0.22 * ref * p.size : 0) + p.dx * ref;
      top = Math.min(top, r.top); bot = Math.max(bot, r.bottom);
      paths.push([p, s]);
    }
    if (row.length > 1) x -= 0.22 * ref * row[row.length - 1].size;
    const h = bot - top;
    for (const pr of paths) pr[1] = mapShape(new DOMMatrix().translate(0, y - top), pr[1]);
    out.push([paths, x, h]); widths.push(x);
    y += h + gap * ref * (row[0].role === 'main' ? row[0].size : 0.6);
  }
  const W = Math.max(1, ...widths);
  for (const [paths, w] of out) { const sx = align === 'left' ? 0 : align === 'right' ? W - w : (W - w) / 2; for (const [p, s] of paths) p.shape = mapShape(new DOMMatrix().translate(sx, 0), s); }
}
function fitParts(parts, box, gap = 0.18, align = 'center', valign = 'center', rot = 0) {
  linePaths(parts, gap, align);
  let r = rectOf(union(parts));
  if (rot) { const t = rotAbout(r.cx, r.cy, rot); for (const p of parts) p.shape = mapShape(t, p.shape); r = rectOf(union(parts)); }
  const [bx, by, bw, bh] = box;
  const s = Math.min(bw / Math.max(1, r.w), bh / Math.max(1, r.h));
  const ox = bx + (align === 'left' ? 0 : (bw - r.w * s) / (align === 'right' ? 1 : 2));
  const oy = by + (valign === 'top' ? 0 : valign === 'bottom' ? bh - r.h * s : (bh - r.h * s) / 2);
  const t = new DOMMatrix().translate(ox, oy).scale(s, s).translate(-r.left, -r.top);
  for (const p of parts) p.shape = mapShape(t, p.shape);
  return 100 * s;
}
export function splitLines(text, n) {
  text = text.trim();
  if (text.includes('\n')) return text.split('\n').map(t => t.trim()).filter(Boolean);
  const words = text.split(/\s+/);
  if (n == null) { const L = text.length * (isKo(text) ? 1.8 : 1); n = L <= 12 ? 1 : L <= 30 ? 2 : L <= 52 ? 3 : 4; }
  n = Math.max(1, Math.min(n, words.length));
  if (n === 1) return [text];
  let best = null;
  const rec = (start, k, acc) => {
    if (best && words.length > 14) return;
    if (k === 1) { const ls = [...acc, words.slice(start).join(' ')]; const sc = Math.max(...ls.map(s => s.length)) - 0.1 * ls[ls.length - 1].length; if (!best || sc < best[0]) best = [sc, ls]; return; }
    for (let c = start + 1; c <= words.length - k + 1; c++) rec(c, k - 1, [...acc, words.slice(start, c).join(' ')]);
  };
  rec(0, n, []);
  return best[1];
}

// ---------------------------------------------------------------- 마스크·효과 (Float32, 영역 크기)
let mcv = null, mg = null;
function canvasFor(W, H) { if (!mcv || mcv.width !== W || mcv.height !== H) { mcv = new OffscreenCanvas(W, H); mg = mcv.getContext('2d', { willReadFrequently: true }); } mg.setTransform(1, 0, 0, 1, 0, 0); mg.clearRect(0, 0, W, H); return mg; }
function drawOps(g, shape, stroke) {
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.lineCap = 'round';
  for (const op of shape.ops) {
    g.setTransform(op.m);
    if (op.t === 'text') { setFont(g, op); if (stroke) { g.lineWidth = stroke / (Math.hypot(op.m.a, op.m.b) || 1); g.strokeText(op.s, op.x, op.y); } else g.fillText(op.s, op.x, op.y); }
    else { if (stroke) { g.lineWidth = stroke / (Math.hypot(op.m.a, op.m.b) || 1); g.stroke(op.p); } else g.fill(op.p, 'nonzero'); }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}
function readAlpha(g, W, H) { const d = g.getImageData(0, 0, W, H).data, m = new Float32Array(W * H); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255; return m; }
const zeros = n => new Float32Array(n);
function maxArr(a, b) { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] > b[i] ? a[i] : b[i]; return o; }
function mulArr(a, b) { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] * b[i]; return o; }
function mapArr(a, f) { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i], i); return o; }
const harden = (m, lo = 0.35, hi = 0.65) => mapArr(m, v => { v = (v - lo) / (hi - lo); return v < 0 ? 0 : v > 1 ? 1 : v; });
const any = m => { for (let i = 0; i < m.length; i++) if (m[i] > 0) return true; return false; };

class Ctx {
  constructor(img, W, H, box, rng, dark, ink) { Object.assign(this, { img, W, H, box, rng, dark, ink }); }
  pick(onDark, onLight) { return this.ink || (this.dark ? onDark : onLight); }
  m(shape) { const g = canvasFor(this.W, this.H); drawOps(g, shape); return readAlpha(g, this.W, this.H); }
  strokeMask(shape, width) { const g = canvasFor(this.W, this.H); drawOps(g, shape, width); return readAlpha(g, this.W, this.H); }
  // 거리 변환(체임퍼) 기반 팽창 — 둥근 커널과 거의 같음
  grow(m, r) {
    r = Math.round(r); if (r <= 0) return m;
    const { W, H } = this, INF = 1e9, d = new Float32Array(W * H);
    for (let i = 0; i < d.length; i++) d[i] = m[i] > 0.5 ? 0 : INF;
    const a = 1, b = 1.4142;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let v = d[i]; if (v === 0) continue; if (x > 0) v = Math.min(v, d[i - 1] + a); if (y > 0) { v = Math.min(v, d[i - W] + a); if (x > 0) v = Math.min(v, d[i - W - 1] + b); if (x < W - 1) v = Math.min(v, d[i - W + 1] + b); } d[i] = v; }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; let v = d[i]; if (v === 0) continue; if (x < W - 1) v = Math.min(v, d[i + 1] + a); if (y < H - 1) { v = Math.min(v, d[i + W] + a); if (x < W - 1) v = Math.min(v, d[i + W + 1] + b); if (x > 0) v = Math.min(v, d[i + W - 1] + b); } d[i] = v; }
    const o = new Float32Array(W * H);
    for (let i = 0; i < o.length; i++) { const v = r + 0.5 - d[i]; o[i] = Math.max(m[i], v <= 0 ? 0 : v >= 1 ? 1 : v); }
    return o;
  }
  shrink(m, r) { if (Math.round(r) <= 0) return m; const inv = mapArr(m, v => 1 - v); const g = this.grow(inv, r); return mapArr(g, v => 1 - v); }
  shift(m, dx, dy) {
    const { W, H } = this, o = new Float32Array(W * H), ix = Math.floor(dx), iy = Math.floor(dy), fx = dx - ix, fy = dy - iy;
    for (let y = 0; y < H; y++) { const sy = y - iy; for (let x = 0; x < W; x++) { const sx = x - ix; const s = (xx, yy) => (xx >= 0 && yy >= 0 && xx < W && yy < H) ? m[yy * W + xx] : 0; o[y * W + x] = s(sx, sy) * (1 - fx) * (1 - fy) + s(sx - 1, sy) * fx * (1 - fy) + s(sx, sy - 1) * (1 - fx) * fy + s(sx - 1, sy - 1) * fx * fy; } }
    return o;
  }
  blur(m, r) {
    if (r <= 0.5) return m;
    const { W, H } = this; let a = Float32Array.from(m); const t = new Float32Array(W * H);
    const br = Math.max(1, Math.round(Math.sqrt(12 * r * r / 3 + 1) / 2 - 0.5)); // 3번 상자흐림 ≈ 가우시안
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < H; y++) { let s = 0; const row = y * W; for (let x = -br; x <= br; x++) s += a[row + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { t[row + x] = s / (2 * br + 1); s += a[row + Math.min(W - 1, x + br + 1)] - a[row + Math.max(0, x - br)]; } }
      for (let x = 0; x < W; x++) { let s = 0; for (let y = -br; y <= br; y++) s += t[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { a[y * W + x] = s / (2 * br + 1); s += t[Math.min(H - 1, y + br + 1) * W + x] - t[Math.max(0, y - br) * W + x]; } }
    }
    return a;
  }
  extrude(m, dx, dy) { const n = Math.max(1, Math.floor(Math.hypot(dx, dy))); let o = zeros(m.length); for (let i = 1; i <= n; i++) o = maxArr(o, this.shift(m, dx * i / n, dy * i / n)); return o; }
  noise(scale, sx = 1, sy = 1) {
    const { W, H, rng } = this, h = Math.max(2, Math.floor(H / (scale * sy)) + 2), w = Math.max(2, Math.floor(W / (scale * sx)) + 2);
    const g = new Float32Array(w * h); for (let i = 0; i < g.length; i++) g[i] = rng();
    const o = new Float32Array(W * H), kx = (w - 1) / Math.max(1, W - 1), ky = (h - 1) / Math.max(1, H - 1);
    for (let y = 0; y < H; y++) { const fy = y * ky, y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1); let ty = fy - y0; ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < W; x++) { const fx = x * kx, x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1); let tx = fx - x0; tx = tx * tx * (3 - 2 * tx);
        o[y * W + x] = (g[y0 * w + x0] * (1 - tx) + g[y0 * w + x1] * tx) * (1 - ty) + (g[y1 * w + x0] * (1 - tx) + g[y1 * w + x1] * tx) * ty; } }
    return o;
  }
  roughen(m, amp, scale) {
    const { W, H } = this, nx = this.noise(scale), ny = this.noise(scale), o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, sx = x + (nx[i] - 0.5) * 2 * amp, sy = y + (ny[i] - 0.5) * 2 * amp, x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      const s = (xx, yy) => (xx >= 0 && yy >= 0 && xx < W && yy < H) ? m[yy * W + xx] : 0;
      o[i] = (s(x0, y0) * (1 - fx) + s(x0 + 1, y0) * fx) * (1 - fy) + (s(x0, y0 + 1) * (1 - fx) + s(x0 + 1, y0 + 1) * fx) * fy;
    }
    return o;
  }
  fillV(rect, colors) { // 세로 그라데이션 → 줄마다 색 {rows}
    const { H } = this, cols = colors.map(hex), rows = new Float32Array(H * 3), n = cols.length;
    for (let y = 0; y < H; y++) { let t = (y - rect.top) / Math.max(1, rect.h); t = Math.min(1, Math.max(0, t)); const f = t * (n - 1), i = Math.min(n - 2, Math.floor(f)), k = f - i; for (let c = 0; c < 3; c++) rows[y * 3 + c] = cols[i][c] * (1 - k) + cols[i + 1][c] * k; }
    return { rows };
  }
  over(color, a, op = 1) {
    const { img, W, H } = this; let col = null, rows = null, full = null;
    if (typeof color === 'string') col = hex(color); else if (color.rows) rows = color.rows; else if (color.length === 3) col = color; else full = color;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, al = a[i] * op; if (al <= 0) continue;
      for (let c = 0; c < 3; c++) { const v = col ? col[c] : rows ? rows[y * 3 + c] : full[i * 3 + c]; img[i * 3 + c] = img[i * 3 + c] * (1 - al) + v * al; }
    }
  }
  addLight(color, a, k = 1) {
    const { img } = this, col = typeof color === 'string' ? hex(color) : color;
    for (let i = 0; i < a.length; i++) { let al = a[i] * k; if (al <= 0) continue; if (al > 1) al = 1; for (let c = 0; c < 3; c++) img[i * 3 + c] = 1 - (1 - img[i * 3 + c]) * (1 - al * col[c]); }
  }
}

// ---------------------------------------------------------------- 손그림 장식
function tapered(points, width, taper = 0.85, n = 80) {
  const P0 = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1); let x, y;
    if (points.length === 3) { const [a, b, c] = points; x = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * b[0] + t * t * c[0]; y = (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * b[1] + t * t * c[1]; }
    else { const [a, b, c, d] = points; x = (1 - t) ** 3 * a[0] + 3 * (1 - t) ** 2 * t * b[0] + 3 * (1 - t) * t * t * c[0] + t ** 3 * d[0]; y = (1 - t) ** 3 * a[1] + 3 * (1 - t) ** 2 * t * b[1] + 3 * (1 - t) * t * t * c[1] + t ** 3 * d[1]; }
    P0.push([x, y, t]);
  }
  const L = [], Rr = [];
  for (let i = 0; i < n; i++) {
    const a = P0[Math.max(0, i - 1)], b = P0[Math.min(n - 1, i + 1)], dx = (b[0] - a[0]) / (i === 0 || i === n - 1 ? 1 : 2), dy = (b[1] - a[1]) / (i === 0 || i === n - 1 ? 1 : 2);
    let nx = -dy, ny = dx; const nl = Math.hypot(nx, ny) + 1e-6; nx /= nl; ny /= nl;
    const t = P0[i][2], w = width * Math.pow(Math.sin(Math.PI * t), taper) * (0.55 + 0.45 * (1 - t)) + width * 0.04;
    L.push([P0[i][0] + nx * w / 2, P0[i][1] + ny * w / 2]); Rr.push([P0[i][0] - nx * w / 2, P0[i][1] - ny * w / 2]);
  }
  const p = new Path2D(); p.moveTo(...L[0]); for (const q of L.slice(1)) p.lineTo(...q); for (const q of Rr.reverse()) p.lineTo(...q); p.closePath();
  const xs = [...L, ...Rr].map(q => q[0]), ys = [...L, ...Rr].map(q => q[1]);
  return pathShape(p, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
}
function star4(cx, cy, r) { const p = new Path2D(); p.moveTo(cx, cy - r); for (const [x, y] of [[0.18, -0.18], [1, 0], [0.18, 0.18], [0, 1], [-0.18, 0.18], [-1, 0], [-0.18, -0.18], [0, -1]]) p.lineTo(cx + x * r, cy + y * r); p.closePath(); return pathShape(p, [cx - r, cy - r, cx + r, cy + r]); }
function star5(cx, cy, r) { const p = new Path2D(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 === 0 ? r : r * 0.45, x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a); i ? p.lineTo(x, y) : p.moveTo(x, y); } p.closePath(); return pathShape(p, [cx - r, cy - r, cx + r, cy + r]); }
function heart(cx, cy, r) { const p = new Path2D(); p.moveTo(cx, cy + r); p.bezierCurveTo(cx - r * 1.6, cy - r * 0.1, cx - r * 0.7, cy - r * 1.3, cx, cy - r * 0.45); p.bezierCurveTo(cx + r * 0.7, cy - r * 1.3, cx + r * 1.6, cy - r * 0.1, cx, cy + r); return pathShape(p, [cx - r * 1.6, cy - r * 1.3, cx + r * 1.6, cy + r]); }
function rrect(r, rad) { const p = new Path2D(); p.roundRect(r.x, r.y, r.w, r.h, Math.min(rad, r.w / 2, r.h / 2)); return pathShape(p, [r.left, r.top, r.right, r.bottom]); }
function rectP(x, y, w, h) { const p = new Path2D(); p.rect(x, y, w, h); return pathShape(p, [x, y, x + w, y + h]); }
function ellipseP(cx, cy, rx, ry) { const p = new Path2D(); p.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); return pathShape(p, [cx - rx, cy - ry, cx + rx, cy + ry]); }
const textPathAt = (s, family, px, weight = 400) => textShape(s, fontCss(family, px, weight));
function arcText(text, family, px, cx, cy, r, centerDeg, bottom = false, weight = 400, tracking = 0.08) {
  const font = fontCss(family, px, weight); mc.font = font; mc.letterSpacing = '0px';
  const chars = [...text], advs = chars.map(ch => mc.measureText(ch).width + tracking * px), total = advs.reduce((a, b) => a + b, 0);
  let ang = centerDeg * Math.PI / 180 + (total / 2 / r) * (bottom ? 1 : -1); const ops = [];
  chars.forEach((ch, k) => {
    const a = advs[k], step = a / r, mid = ang + (bottom ? -step / 2 : step / 2);
    const m = mc.measureText(ch), top = -m.actualBoundingBoxAscent;
    const x = cx + r * Math.cos(mid), y = cy + r * Math.sin(mid), rot = mid * 180 / Math.PI + (bottom ? -90 : 90);
    let M = new DOMMatrix().translate(x, y).rotate(rot); if (bottom) M = M.translate(0, px * 0.7);
    ops.push({ t: 'text', s: ch, font, ls: 0, x: -a / 2 + tracking * px / 2, y: bottom ? -top / 2 : 0, m: M });
    ang = bottom ? ang - step : ang + step;
  });
  return { ops };
}
function leafSprig(x, y, length, angDeg, n = 5, flip = 1) {
  const a = angDeg * Math.PI / 180, ex = x + length * Math.cos(a), ey = y + length * Math.sin(a);
  const mx = (x + ex) / 2 - flip * length * 0.12 * Math.sin(a), my = (y + ey) / 2 + flip * length * 0.12 * Math.cos(a);
  const ops = [...tapered([[x, y], [mx, my], [ex, ey]], length * 0.03, 0.2).ops];
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1), px = (1 - t) ** 2 * x + 2 * (1 - t) * t * mx + t * t * ex, py = (1 - t) ** 2 * y + 2 * (1 - t) * t * my + t * t * ey;
    for (const side of [-1, 1]) { const rx = length * 0.11 * (1.1 - t * 0.4), ry = length * 0.04; const lf = ellipseP(0, 0, rx, ry); ops.push(...mapShape(new DOMMatrix().translate(px, py).rotate(angDeg + side * 45).translate(length * 0.1, 0), lf).ops); }
  }
  return { ops };
}

// ================================================================== 스타일들 (fx.py 와 같은 순서·값)
const UP = s => isKo(s) ? s : s.toUpperCase();
function s_game(c, main, sub) {
  const lines = splitLines(main, main.split(/\s+/).length > 1 ? 2 : 1);
  const pal = [['#f4ff6a', '#a8e82a', '#59b51a'], ['#7ff3ff', '#35b8ff', '#1f6fe0'], ['#ffd36a', '#ff9b2a', '#f0541e']];
  const parts = lines.map((l, i) => P(l.toUpperCase(), _fam(l, 'Lilita One', 'Jua'), 1, { line: i, color: String(i) }));
  if (sub) parts.push(P(sub, _fam(sub, 'Montserrat', 'Jua'), 0.26, { weight: 800, role: 'sub', line: lines.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.1, by + bh * 0.04, bw * 0.8, bh * 0.92], 0.2, 'center', 'center', -3);
  const mp = parts.filter(p => p.role === 'main'), M = c.m(union(mp));
  const navy = '#1b2a6b', depth = u * 0.09;
  const ext = c.extrude(c.grow(M, u * 0.07), 0, depth);
  c.over('#000000', c.blur(c.shift(c.grow(M, u * 0.1), 0, depth * 1.6), u * 0.08), 0.45);
  c.over('#ffffff', c.grow(maxArr(M, ext), u * 0.035));
  c.over(navy, maxArr(c.grow(M, u * 0.07), ext));
  for (const p of mp) {
    const m = c.m(p.shape), r = rectOf(p.shape);
    c.over(c.fillV(r, pal[(+p.color) % pal.length]), m);
    const sm = c.shrink(m, u * 0.03), lim = r.top + r.h * 0.42, top = mapArr(sm, (v, i) => Math.floor(i / c.W) < lim ? v : 0);
    c.over('#ffffff', c.blur(top, u * 0.01), 0.42);
  }
  const r = rectOf(union(mp));
  for (const [fx, fy, s] of [[1.02, 0.05, 0.16], [-0.03, 0.75, 0.1], [0.93, -0.06, 0.08]]) c.over('#ffffff', c.m(star4(r.left + r.w * fx, r.top + r.h * fy, u * s)), 0.95);
  for (const p of parts.filter(p => p.role === 'sub')) {
    const q = rectOf(p.shape), pad = q.h * 1.9, rib = R(q.left - pad, q.top - u * 0.1, q.w + 2 * pad, q.h + u * 0.2);
    const Rm = c.m(rrect(rib, rib.h / 2));
    c.over('#000000', c.blur(c.shift(Rm, 0, u * 0.04), u * 0.04), 0.35);
    c.over('#ffffff', c.grow(Rm, u * 0.02));
    c.over(c.fillV(rib, ['#4f8dff', '#2453d8']), Rm);
    c.over('#ffffff', c.m(p.shape));
    for (const x of [rib.left + rib.h * 0.55, rib.right - rib.h * 0.55]) c.over('#ffd23a', c.m(star5(x, rib.cy, rib.h * 0.32)));
  }
}
function s_brushpen(c, main, sub) {
  const parts = splitLines(main, main.length < 16 ? 1 : 2).map((l, i) => P(l, _fam(l, 'Kaushan Script', 'Nanum Brush Script'), 1, { line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Mr Dafoe', 'Nanum Brush Script'), 0.48, { role: 'sub', line: parts.length, dx: 0.25 }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.05, by + bh * 0.05, bw * 0.86, bh * 0.85], 0.35, 'center', 'center', -4);
  const ink = c.pick('#f6efff', '#2d1f6e'), halo = c.dark ? '#000000' : '#ffffff';
  const mp = union(parts, 'main');
  const M = harden(c.roughen(c.m(mp), u * 0.012, u * 0.05), 0.4, 0.6);
  c.over(halo, c.blur(c.grow(M, u * 0.02), u * 0.05), 0.35);
  c.over(ink, M);
  const r = rectOf(mp), y = r.bottom + u * 0.08;
  c.over(ink, c.m(tapered([[r.left + r.w * 0.12, y + u * 0.06], [r.cx, y - u * 0.08], [r.right - r.w * 0.02, y + u * 0.01]], u * 0.07)), 0.92);
  for (const p of parts.filter(p => p.role === 'sub')) {
    const S = c.m(p.shape);
    c.over(halo, c.blur(c.grow(S, u * 0.02), u * 0.04), 0.3);
    c.over(c.dark ? '#ffd6ea' : '#5a1a4a', S);
    const q = rectOf(p.shape), hx = q.right + u * 0.3, hy = q.top + u * 0.05;
    c.over('#ff4f8b', c.strokeMask(heart(hx, hy, u * 0.18), u * 0.03));
    c.over('#ff4f8b', c.m(tapered([[hx - u * 0.05, hy + u * 0.2], [hx - u * 0.6, q.bottom + u * 0.1], [q.right - u * 0.6, q.bottom + u * 0.05]], u * 0.035)));
  }
}
function s_calli(c, main, sub) {
  const lines = splitLines(main), f = isKo(main) ? 'Nanum Brush Script' : 'Mr Dafoe';
  const parts = lines.map((l, i) => P(l, f, 1, { line: i, dx: 0.35 * i }));
  if (sub) parts.push(P(sub, isKo(sub) ? 'Nanum Brush Script' : 'Kaushan Script', 0.4, { role: 'sub', line: lines.length, dx: 0.35 * lines.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.04, by + bh * 0.06, bw * 0.92, bh * 0.86], 0.12, 'left', 'center', -2);
  let M = c.m(union(parts));
  M = harden(c.roughen(c.grow(M, u * 0.012), u * 0.008, u * 0.04), 0.3, 0.6);
  const dry = c.noise(u * 0.012, 5, 0.5), edge = mapArr(harden(c.blur(M, u * 0.02), 0.55, 0.95), v => 1 - v), hd = harden(dry, 0.3, 0.5);
  const M2 = mapArr(M, (v, i) => v * (1 - edge[i] * (1 - hd[i])));
  c.over(c.dark ? '#000000' : '#ffffff', c.blur(c.shift(M, u * 0.015, u * 0.02), u * 0.03), c.dark ? 0.6 : 0.4);
  c.over(c.pick('#efe0bd', '#2a2118'), M2);
}
function s_stamp(c, main, sub) {
  const lines = splitLines(main), parts = [];
  lines.forEach((l, i) => l.split(/\s+/).forEach((w, j) => { const k = (i + j) % 3 === 0 ? 1 : (i + j) % 3 === 1 ? 0.72 : 0.86; parts.push(P(UP(w), _fam(w, 'Anton', 'Black Han Sans'), k, { line: i, rot: c.rng.uniform(-2.5, 2.5) })); }));
  if (sub) parts.push(P(sub, _fam(sub, 'Montserrat', 'Do Hyeon'), 0.3, { weight: 700, role: 'sub', line: lines.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.06, by + bh * 0.06, bw * 0.88, bh * 0.88], 0.16);
  let M = c.m(union(parts)); M = harden(c.roughen(M, u * 0.008, u * 0.012), 0.45, 0.55);
  const h1 = harden(c.noise(u * 0.02), 0.74, 0.78), h2 = harden(c.noise(u * 0.2), 0.4, 0.7), dn = c.noise(u * 0.15);
  c.over(c.pick('#cfe39a', '#5f7f2a'), mapArr(M, (v, i) => v * (1 - h1[i] * h2[i]) * (0.82 + 0.18 * dn[i])));
}
function s_impact(c, main, sub) {
  const lines = splitLines(main, Math.max(2, Math.min(4, main.split(/\s+/).length))), cols = ['#ffffff', '#2fd15a', '#ffffff', '#f39a1f'];
  const parts = lines.map((l, i) => P(l, _fam(l, 'Kaushan Script', 'East Sea Dokdo'), i % 2 ? 1 : 0.78, { line: i, color: cols[i % 4] }));
  if (sub) parts.push(P(sub, _fam(sub, 'Montserrat', 'Do Hyeon'), 0.22, { weight: 700, role: 'sub', line: lines.length, color: '#ffffff' }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.05, by + bh * 0.02, bw * 0.9, bh * 0.96], 0.06, 'center', 'center', -6);
  for (const p of parts) {
    if (p.role !== 'main') continue;
    const r = rectOf(p.shape);
    const band = tapered([[r.left - u * 0.3, r.bottom - r.h * 0.2], [r.cx, r.cy + r.h * 0.1], [r.right + u * 0.4, r.top + r.h * 0.35]], r.h * 0.9, 0.3);
    const B = harden(c.roughen(c.m(band), u * 0.06, u * 0.04), 0.3, 0.7), nz = c.noise(u * 0.02, 8, 0.5);
    c.over('#101015', mapArr(B, (v, i) => v * (0.6 + 0.4 * nz[i])), 0.7);
  }
  for (const p of parts) {
    let m = c.m(p.shape);
    if (p.role === 'main') {
      m = c.grow(m, u * 0.018 * p.size); m = harden(c.roughen(m, u * 0.01, u * 0.05), 0.4, 0.6);
      const edge = mapArr(harden(c.blur(m, u * 0.02), 0.6, 0.95), v => 1 - v), nz = harden(c.noise(u * 0.012, 5, 0.6), 0.3, 0.5);
      m = mapArr(m, (v, i) => v * (1 - edge[i] * (1 - nz[i])));
    }
    c.over('#000000', c.blur(c.shift(m, u * 0.02, u * 0.03), u * 0.03), 0.6);
    c.over(p.color, m);
  }
}
function s_editorial(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Playfair Display', 'Song Myung'), 1, { weight: 500, italic: !isKo(l), line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Montserrat', 'Gowun Batang'), 0.17, { weight: 600, tracking: 0.45, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.1, bw * 0.84, bh * 0.8], 0.12);
  const M = c.m(union(parts, 'main')), ink = c.pick('#fbf7ef', '#1c1c1c');
  c.over(c.dark ? '#000000' : '#ffffff', c.blur(M, u * 0.06), 0.25);
  c.over(ink, M);
  for (const p of parts.filter(p => p.role === 'sub')) {
    const r = rectOf(p.shape); c.over(ink, c.m(p.shape));
    for (const [x0, x1] of [[r.left - u * 0.9, r.left - u * 0.25], [r.right + u * 0.25, r.right + u * 0.9]]) c.over(ink, c.m(rectP(x0, r.cy - u * 0.006, x1 - x0, u * 0.012)), 0.9);
  }
}
function s_neon(c, main, sub) {
  const parts = splitLines(main, main.length > 14 ? 2 : 1).map((l, i) => P(l, _fam(l, 'Pacifico', 'Jua'), 1, { line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Montserrat', 'Do Hyeon'), 0.24, { weight: 600, tracking: 0.25, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.1, by + bh * 0.1, bw * 0.8, bh * 0.8], 0.2, 'center', 'center', -4);
  for (const [role, col] of [['main', c.ink || '#ff3fb4'], ['sub', '#33e6ff']]) {
    const M = c.m(union(parts, role)); if (!any(M)) continue;
    for (const [r_, k] of [[u * 0.35, 0.55], [u * 0.12, 0.9], [u * 0.04, 1.0]]) c.addLight(col, c.blur(M, r_), k * (r_ > u * 0.2 ? 1.6 : 1.2));
    const cc = hex(col).map(v => 0.6 + v * 0.4);
    c.over(cc, M); c.over('#ffffff', c.shrink(M, u * 0.012), 0.9);
  }
}
function s_retro(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Shrikhand', 'Black Han Sans'), 1, { line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Montserrat', 'Do Hyeon'), 0.2, { weight: 800, tracking: 0.25, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.06, by + bh * 0.08, bw * 0.86, bh * 0.84], 0.15, 'center', 'center', -5);
  const M = c.m(union(parts, 'main')), d = u * 0.045, gM = c.grow(M, u * 0.01);
  const layers = ['#f2a23a', '#e2552b', '#8c2d1e'].map((col, k) => [k + 1, col]).reverse();
  for (const [k, col] of layers) c.over(col, c.extrude(c.shift(gM, d * (k - 1), d * (k - 1)), d, d));
  c.over('#5a1e12', c.grow(M, u * 0.012)); c.over('#fff2d6', M);
  for (const p of parts.filter(p => p.role === 'sub')) c.over('#5a1e12', c.m(p.shape));
}
function s_swiss(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(UP(l), _fam(l, 'Bebas Neue', 'Do Hyeon'), 1, { tracking: -0.005, line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Inter', 'Do Hyeon'), 0.16, { weight: 600, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.12, by + bh * 0.08, bw * 0.8, bh * 0.84], isKo(main) ? 0.08 : 0, 'left');
  const M = c.m(union(parts, 'main')), r = rectOf(union(parts, 'main'));
  c.over('#e1251b', c.m(rectP(r.left - u * 0.2, r.top + u * 0.06, u * 0.07, r.h - u * 0.08)));
  c.over(c.pick('#ffffff', '#111111'), M);
  for (const p of parts.filter(p => p.role === 'sub')) c.over(c.dark ? '#dddddd' : '#333333', c.m(p.shape));
}
function s_gold(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(UP(l), _fam(l, 'Cinzel', 'Gowun Batang'), 1, { weight: 600, tracking: 0.06, line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Cormorant Garamond', 'Gowun Batang'), 0.3, { weight: 500, italic: !isKo(sub), role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.12, bw * 0.84, bh * 0.76], 0.25);
  const gold = ['#8a6420', '#f6e3a2', '#c99a3e', '#fff4c8', '#a8772a', '#e9c977'];
  for (const p of parts) { const m = c.m(p.shape), r = rectOf(p.shape); c.over('#000000', c.blur(c.shift(m, 0, u * 0.03), u * 0.05), 0.5); c.over('#4a3108', c.grow(m, u * 0.012)); c.over(c.fillV(r, gold), m); }
  const r = rectOf(union(parts, 'main'));
  for (const [fx, fy, s] of [[0.97, 0.08, 0.12], [0.06, 0.9, 0.08]]) c.addLight('#fff1c0', c.blur(c.m(star4(r.left + r.w * fx, r.top + r.h * fy, u * s)), u * 0.01), 1.4);
}
function s_cute(c, main, sub) {
  const pal = ['#ff7eb3', '#7ec8ff', '#ffb347', '#8ee07a'], lines = splitLines(main);
  const parts = lines.map((l, i) => P(l, _fam(l, 'Gochi Hand', 'Jua'), 1, { line: i, color: pal[i % 4] }));
  if (sub) parts.push(P(sub, _fam(sub, 'Caveat', 'Gaegu'), 0.4, { weight: 700, role: 'sub', line: lines.length, color: '#8a6fd1' }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.1, by + bh * 0.1, bw * 0.8, bh * 0.8], 0.12, 'center', 'center', -3);
  const A = c.m(union(parts)), gA = c.grow(A, u * 0.08);
  c.over('#c9a6e8', c.blur(c.shift(gA, u * 0.03, u * 0.05), u * 0.03), 0.6);
  c.over('#ffffff', gA);
  for (const p of parts) c.over(p.color, c.m(p.shape));
  const r = rectOf(union(parts));
  for (const [f, fx, fy, s, col] of [[star5, -0.06, 0.1, 0.12, '#ffd23a'], [heart, 1.05, 0.2, 0.12, '#ff7eb3'], [star5, 1.0, 0.95, 0.09, '#7ec8ff']]) {
    const m = c.m(f(r.left + r.w * fx, r.top + r.h * fy, u * s)); c.over('#ffffff', c.grow(m, u * 0.03)); c.over(col, m);
  }
}
function s_outline(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(UP(l), _fam(l, 'Anton', 'Black Han Sans'), 1, { line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Montserrat', 'Do Hyeon'), 0.16, { weight: 700, tracking: 0.3, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.08, bw * 0.84, bh * 0.84], 0.05);
  const mp = union(parts, 'main'), M = c.m(mp);
  c.over('#ff5a3c', c.shift(M, u * 0.06, u * 0.06), 0.95);
  const ink = c.pick('#ffffff', '#111111');
  c.over(ink, c.strokeMask(mp, u * 0.03));
  for (const p of parts.filter(p => p.role === 'sub')) c.over(ink, c.m(p.shape));
}
function s_chalk(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Fredericka the Great', 'Nanum Pen'), 1, { line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Caveat', 'Nanum Pen'), 0.4, { weight: 600, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.06, by + bh * 0.08, bw * 0.88, bh * 0.82], 0.2, 'center', 'center', -2);
  const ink = c.pick('#f4f1e8', '#3a3a3a'), M = c.m(union(parts));
  const grain = harden(c.noise(Math.max(1, u * 0.006)), 0.25, 0.6);
  const A = mapArr(harden(c.roughen(M, u * 0.006, u * 0.01), 0.3, 0.6), (v, i) => v * (0.5 + 0.5 * grain[i]));
  c.over(ink, c.blur(M, u * 0.08), 0.08); c.over(ink, A, 0.95);
  const r = rectOf(union(parts, 'main'));
  const L = c.m(tapered([[r.left + r.w * 0.1, r.bottom + u * 0.1], [r.cx, r.bottom + u * 0.04], [r.right - r.w * 0.05, r.bottom + u * 0.09]], u * 0.05, 0.4));
  c.over(ink, mapArr(L, (v, i) => v * (0.4 + 0.6 * grain[i])), 0.85);
}
function s_watercolor(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Parisienne', 'Nanum Brush Script'), 1, { line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Cormorant Garamond', 'Gowun Batang'), 0.3, { weight: 500, italic: !isKo(sub), role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.06, by + bh * 0.06, bw * 0.88, bh * 0.86], 0.12, 'center', 'center', -3);
  const pal = (c.ink ? [c.ink, c.ink, c.ink] : ['#e75b8a', '#8a63d2', '#3fa7d6']).map(hex);
  const M = c.m(union(parts, 'main')), n1 = c.noise(u * 0.5), n2 = c.noise(u * 0.5), col = new Float32Array(c.W * c.H * 3), col7 = new Float32Array(c.W * c.H * 3);
  for (let i = 0; i < n1.length; i++) for (let k = 0; k < 3; k++) { const v = (pal[0][k] * n1[i] + pal[1][k] * (1 - n1[i])) * (0.6 + 0.4 * n2[i]) + pal[2][k] * (0.4 - 0.4 * n2[i]); col[i * 3 + k] = v; col7[i * 3 + k] = v * 0.7; }
  c.over(col, c.blur(c.grow(M, u * 0.02), u * 0.04), 0.35);
  const sh = c.shrink(M, u * 0.015), edge = mapArr(M, (v, i) => Math.max(0, Math.min(1, v - sh[i])));
  c.over(col, M, 0.85); c.over(col7, edge, 0.5);
  for (const p of parts.filter(p => p.role === 'sub')) c.over(c.pick('#f2ecf7', '#4a3d5c'), c.m(p.shape));
}
function s_badge(c, main, sub) {
  const ink = c.pick('#f1e4c8', '#3b2a1a'), [bx, by, bw, bh] = c.box, d = Math.min(bw, bh) * 0.98, cx = bx + bw / 2, cy = by + bh / 2, Rr = d / 2, w = Rr * 0.025;
  for (const [rr, ww] of [[Rr, w * 1.6], [Rr * 0.93, w * 0.7], [Rr * 0.66, w * 0.7]]) c.over(ink, c.strokeMask(ellipseP(cx, cy, rr, rr), ww));
  const lines = splitLines(main, main.length <= 10 ? 1 : 2), words = sub && !isKo(sub) ? sub.toUpperCase() : (sub || '');
  const top = lines.length > 1 ? lines[0] : '', center = lines.length > 1 ? lines[lines.length - 1] : lines[0];
  if (top) c.over(ink, c.m(arcText(UP(top), isKo(top) ? 'Do Hyeon' : 'Oswald', Rr * 0.17, cx, cy, Rr * 0.72, -90, false, 600)));
  if (words) c.over(ink, c.m(arcText(words, isKo(words) ? 'Do Hyeon' : 'Oswald', Rr * 0.14, cx, cy, Rr * 0.74, 90, true, 600)));
  const parts = [P(UP(center), _fam(center, 'Rye', 'Black Han Sans'), 1)];
  fitParts(parts, [cx - Rr * 0.56, cy - Rr * 0.3, Rr * 1.12, Rr * 0.6]);
  c.over(ink, c.m(parts[0].shape));
  for (const sx of [-1, 1]) c.over(ink, c.m(star5(cx + sx * Rr * 0.8, cy, Rr * 0.06)));
}
function s_sticker(c, main, sub) {
  const pal = ['#ff5c8a', '#ffb000', '#22c3a6', '#4c7dff'], lines = splitLines(main);
  const parts = lines.map((l, i) => P(UP(l), _fam(l, 'Bungee', 'Black Han Sans'), 1, { line: i, color: c.ink || pal[i % 4], rot: (i % 2 ? -1 : 1) * 2 }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Bungee', 'Black Han Sans'), 0.3, { role: 'sub', line: lines.length, color: '#333333' }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.1, by + bh * 0.1, bw * 0.8, bh * 0.8], 0.12, 'center', 'center', -4);
  const A = c.m(union(parts)), cut = c.blur(c.grow(A, u * 0.12), u * 0.01);
  c.over('#000000', c.blur(c.shift(cut, u * 0.03, u * 0.06), u * 0.06), 0.35); c.over('#ffffff', cut);
  for (const p of parts) c.over(p.color, c.m(p.shape));
  const sh = c.shrink(A, u * 0.03), nz = c.noise(u * 0.8);
  c.over('#ffffff', c.blur(mapArr(sh, (v, i) => nz[i] > 0.7 ? v : 0), u * 0.02), 0.25);
}
function s_comic(c, main, sub) {
  const lines = splitLines(main, Math.max(1, Math.min(3, main.split(/\s+/).length)));
  const parts = lines.map((l, i) => P(UP(l), _fam(l, 'Bangers', 'Black Han Sans'), 1, { tracking: 0.02, line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Bangers', 'Do Hyeon'), 0.3, { tracking: 0.05, role: 'sub', line: lines.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.18, by + bh * 0.18, bw * 0.64, bh * 0.64], 0.06, 'center', 'center', -6);
  const r = rectOf(union(parts)), cx = r.cx, cy = r.cy, rx = r.w * 0.8, ry = r.h * 0.95, n = 22, bp = new Path2D();
  for (let i = 0; i < 2 * n; i++) { const a = i * Math.PI / n, k = i % 2 === 0 ? 1 : 0.78 + 0.08 * Math.sin(i * 1.7), x = cx + rx * k * Math.cos(a), y = cy + ry * k * Math.sin(a); i ? bp.lineTo(x, y) : bp.moveTo(x, y); }
  bp.closePath();
  const B = c.m(pathShape(bp, [cx - rx, cy - ry, cx + rx, cy + ry]));
  c.over('#111111', c.grow(B, u * 0.04)); c.over('#ff3b3b', B);
  const sp = Math.max(4, u * 0.12), dots = new Float32Array(c.W * c.H);
  for (let y = 0; y < c.H; y++) for (let x = 0; x < c.W; x++) { const gx = (x + y) / sp, gy = (x - y) / sp; dots[y * c.W + x] = Math.hypot(gx - Math.round(gx), gy - Math.round(gy)) < 0.28 ? B[y * c.W + x] : 0; }
  c.over('#ffd166', dots, 0.6);
  const A = c.m(union(parts, 'main')), gA = c.grow(A, u * 0.05);
  c.over('#111111', c.shift(gA, u * 0.05, u * 0.06)); c.over('#111111', gA);
  c.over(c.fillV(rectOf(union(parts, 'main')), ['#fff27a', '#ffd000']), A);
  for (const p of parts.filter(p => p.role === 'sub')) {
    const q = rectOf(p.shape), b2 = R(q.left - u * 0.12, q.top - u * 0.07, q.w + u * 0.24, q.h + u * 0.14), Rm = c.m(rrect(b2, u * 0.03));
    c.over('#111111', c.grow(Rm, u * 0.025)); c.over('#ffffff', Rm); c.over('#111111', c.m(p.shape));
  }
}
function s_typewriter(c, main, sub) {
  const lines = splitLines(main), parts = lines.map((l, i) => P(l, _fam(l, 'Special Elite', 'Nanum Pen'), 1, { line: i }));
  if (sub) parts.push(P('— ' + sub, _fam(sub, 'Special Elite', 'Nanum Pen'), 0.45, { role: 'sub', line: lines.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.1, by + bh * 0.1, bw * 0.8, bh * 0.8], 0.45, 'left');
  parts.forEach((p, i) => {
    const q = rectOf(p.shape), st = R(q.left - u * 0.15 * p.size, q.top - u * 0.12 * p.size, q.w + u * 0.3 * p.size, q.h + u * 0.24 * p.size);
    const S = c.m(mapShape(rotAbout(st.cx, st.cy, i % 2 ? -1.2 : 0.8), rrect(st, 1)));
    c.over('#000000', c.blur(c.shift(S, u * 0.01, u * 0.03), u * 0.03), 0.35); c.over('#f7f1e3', S);
    const m = c.m(p.shape), nz = c.noise(u * 0.05);
    c.over(c.ink || '#1d1b19', mapArr(harden(c.roughen(m, u * 0.004, u * 0.006), 0.3, 0.6), (v, k) => v * (0.75 + 0.25 * nz[k])));
  });
}
function s_letterpress(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Abril Fatface', 'Song Myung'), 1, { line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Oswald', 'Gowun Batang'), 0.22, { weight: 500, tracking: 0.3, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.1, bw * 0.84, bh * 0.8], 0.1);
  const M = c.m(union(parts)), k = c.dark ? 0.45 : 0.55, ink = c.ink ? hex(c.ink) : mapArr(c.img, v => v * k);
  const sM = c.shift(M, 0, u * 0.012), hi = mapArr(sM, (v, i) => Math.max(0, Math.min(1, v - M[i])));
  c.over('#ffffff', hi, c.dark ? 0.25 : 0.55); c.over(ink, M, 0.92);
  const inv = mapArr(M, v => 1 - v), inner = mulArr(M, c.blur(c.shift(inv, u * 0.012, u * 0.018), u * 0.012));
  c.over('#000000', inner, 0.55);
}
function s_glitch(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(UP(l), _fam(l, 'Orbitron', 'Do Hyeon'), 1, { weight: 800, tracking: 0.04, line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Orbitron', 'Do Hyeon'), 0.2, { weight: 500, tracking: 0.4, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.12, bw * 0.84, bh * 0.76], 0.15);
  const M = c.m(union(parts)), r = rectOf(union(parts)), G = Float32Array.from(M), W = c.W;
  for (let k = 0; k < 6; k++) {
    const y0 = Math.floor(c.rng.uniform(r.top, r.bottom)), hh = Math.floor(Math.max(2, c.rng.uniform(0.02, 0.08) * u)), dx = Math.floor(c.rng.uniform(-0.12, 0.12) * u);
    for (let y = Math.max(0, y0); y < Math.min(c.H, y0 + hh); y++) for (let x = 0; x < W; x++) G[y * W + x] = M[y * W + (((x - dx) % W) + W) % W];
  }
  const off = u * 0.035;
  c.addLight('#ff2a55', c.shift(G, -off, 0), 0.9); c.addLight('#22e5ff', c.shift(G, off, 0), 0.9); c.addLight('#7a5cff', c.blur(G, u * 0.15), 0.5);
  c.over(c.ink || '#ffffff', G);
  const step = Math.max(2, Math.floor(u * 0.03));
  c.over('#000000', mapArr(G, (v, i) => (Math.floor(Math.floor(i / W) / step) % 2 === 0) ? v : 0), 0.22);
}
function s_y2k(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(UP(l), _fam(l, 'Audiowide', 'Black Han Sans'), 1, { line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Audiowide', 'Do Hyeon'), 0.22, { role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.1, bw * 0.84, bh * 0.8], 0.12, 'center', 'center', -3);
  const chrome = ['#ffffff', '#c9d2df', '#6d7b90', '#f2f5f9', '#8c9ab0', '#ffffff'];
  for (const p of parts) { const m = c.m(p.shape), r = rectOf(p.shape); c.addLight('#b26bff', c.blur(m, u * 0.18), 0.7); c.over('#1a1f2e', c.grow(m, u * 0.035)); c.over(c.fillV(r, chrome), m); }
  const r = rectOf(union(parts));
  for (const [fx, fy, s] of [[1.02, 0, 0.2], [-0.03, 0.9, 0.13], [0.55, -0.12, 0.09]]) c.addLight('#ffffff', c.m(star4(r.left + r.w * fx, r.top + r.h * fy, u * s)), 1);
}
function s_movie(c, main, sub) {
  const parts = splitLines(main, main.length < 20 ? 1 : 2).map((l, i) => P(UP(l), _fam(l, 'Oswald', 'Gowun Batang'), 1, { weight: isKo(l) ? 400 : 300, tracking: 0.35, line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Oswald', 'Gowun Batang'), 0.22, { weight: 400, tracking: 0.6, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.04, by + bh * 0.2, bw * 0.92, bh * 0.6], 0.15);
  const M = c.m(union(parts, 'main')), r = rectOf(union(parts, 'main'));
  c.addLight('#9fc3ff', c.blur(M, u * 0.25), 0.6); c.over(c.fillV(r, ['#ffffff', '#dfe6ee', '#9aa6b5']), M);
  const fl = new Float32Array(c.W * c.H), yc = Math.floor(r.cy);
  for (let y = Math.max(0, yc - 1); y < Math.min(c.H, yc + 2); y++) for (let x = Math.floor(Math.max(0, r.left - u)); x < Math.floor(Math.min(c.W, r.right + u)); x++) fl[y * c.W + x] = 1;
  c.addLight('#bcd8ff', mapArr(c.blur(fl, u * 0.06), v => v * 4), 0.8); c.addLight('#ffffff', mapArr(c.blur(fl, u * 0.01), v => v * 2), 0.9);
  for (const p of parts.filter(p => p.role === 'sub')) c.over('#c9d3df', c.m(p.shape));
}
function s_tape(c, main, sub) {
  const lines = splitLines(main), tapes = ['#f3e2b8', '#d9ecf2', '#f6d6df', '#e1f0d2'];
  const parts = lines.map((l, i) => P(l, _fam(l, 'Permanent Marker', 'Nanum Pen'), 1, { line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Permanent Marker', 'Nanum Pen'), 0.45, { role: 'sub', line: lines.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.1, by + bh * 0.08, bw * 0.8, bh * 0.84], 0.4);
  parts.forEach((p, i) => {
    const q = rectOf(p.shape), pad = u * 0.18 * p.size, st = R(q.left - pad, q.top - pad * 0.7, q.w + 2 * pad, q.h + pad * 1.4);
    let T = c.m(mapShape(rotAbout(st.cx, st.cy, [-2, 1.5, -1, 2.2][i % 4]), rrect(st, 0)));
    T = harden(c.roughen(T, u * 0.02, u * 0.02), 0.4, 0.6);
    c.over('#000000', c.blur(c.shift(T, 0, u * 0.02), u * 0.02), 0.2); c.over(tapes[i % 4], T, 0.88);
    c.over(c.ink || '#222222', c.m(p.shape), 0.95);
  });
}
function s_graffiti(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Sedgwick Ave Display', 'East Sea Dokdo'), 1, { line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Permanent Marker', 'Nanum Pen'), 0.3, { role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.08, bw * 0.84, bh * 0.8], 0.05, 'center', 'center', -5);
  const M = c.m(union(parts, 'main')), r = rectOf(union(parts, 'main'));
  c.addLight('#ff3fa4', c.blur(c.grow(M, u * 0.1), u * 0.12), 0.5);
  c.over('#ffffff', c.grow(M, u * 0.09)); c.over('#111111', c.grow(M, u * 0.05));
  c.over(c.fillV(r, ['#ff4fa3', '#ff9a3c', '#ffe14d']), M);
  for (let k = 0; k < 7; k++) {
    const x = c.rng.uniform(r.left + r.w * 0.05, r.right - r.w * 0.05), xi = Math.floor(Math.min(c.W - 1, Math.max(0, x)));
    let y0 = -1; for (let y = 0; y < c.H; y++) if (M[y * c.W + xi] > 0.5) y0 = y;
    if (y0 < 0) continue;
    const ln = c.rng.uniform(0.15, 0.5) * u, p = new Path2D();
    p.roundRect(x - u * 0.012, y0 - u * 0.02, u * 0.024, ln, u * 0.012); p.ellipse(x, y0 + ln, u * 0.02, u * 0.024, 0, 0, Math.PI * 2);
    c.over('#ff4fa3', c.m(pathShape(p, [x - u * 0.03, y0 - u * 0.03, x + u * 0.03, y0 + ln + u * 0.03])));
  }
  for (const p of parts.filter(p => p.role === 'sub')) c.over('#ffffff', c.m(p.shape));
}
function s_deco(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(UP(l), _fam(l, 'Poiret One', 'Gowun Batang'), 1, { tracking: 0.25, line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Poiret One', 'Gowun Batang'), 0.3, { tracking: 0.4, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.1, by + bh * 0.22, bw * 0.8, bh * 0.56], 0.2);
  const gold = ['#f8e3a3', '#c99a3e', '#fff0c0', '#b5832e'], r = rectOf(union(parts)), ops = [];
  for (const [yy, sg] of [[r.top - u * 0.3, -1], [r.bottom + u * 0.3, 1]]) {
    ops.push(...rectP(r.left, yy - u * 0.008, r.w, u * 0.016).ops, ...rectP(r.left + r.w * 0.15, yy + sg * u * 0.07 - u * 0.005, r.w * 0.7, u * 0.01).ops);
    const dm = new Path2D(); dm.moveTo(r.cx, yy - u * 0.09); for (const [qx, qy] of [[u * 0.09, 0], [0, u * 0.09], [-u * 0.09, 0]]) dm.lineTo(r.cx + qx, yy + qy); dm.closePath();
    ops.push(...pathShape(dm, [r.cx - u * 0.09, yy - u * 0.09, r.cx + u * 0.09, yy + u * 0.09]).ops);
  }
  const frame = R(r.left - u * 0.2, r.top - u * 0.45, r.w + u * 0.4, r.h + u * 0.9);
  const A = maxArr(c.m({ ops }), c.m(union(parts)));
  c.over('#000000', c.blur(c.shift(A, 0, u * 0.02), u * 0.03), 0.4); c.over(c.fillV(frame, gold), A);
}
function s_quote(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Playfair Display', 'Gowun Batang'), 1, { weight: 500, italic: !isKo(l), line: i }));
  if (sub) parts.push(P('— ' + sub, _fam(sub, 'Montserrat', 'Gowun Batang'), 0.32, { weight: 500, tracking: 0.1, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.16, by + bh * 0.2, bw * 0.76, bh * 0.7], 0.18, 'left');
  const ink = c.pick('#f7f3ea', '#22211f'), r = rectOf(union(parts));
  let q = textPathAt('\u201c', 'Playfair Display', u * 3.2, 700); const qb = rectOf(q);
  q = mapShape(new DOMMatrix().translate(r.left - qb.w * 1.3 - qb.left, r.top - qb.top - u * 0.3), q);
  c.over(c.ink || '#e0a33b', c.m(q), 0.9);
  c.over(c.dark ? '#000000' : '#ffffff', c.blur(c.m(union(parts)), u * 0.06), 0.25);
  for (const p of parts) c.over(p.role === 'main' ? ink : (c.dark ? '#d6d0c4' : '#555049'), c.m(p.shape));
}
function s_botanical(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Great Vibes', 'Nanum Brush Script'), 1, { line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Cormorant Garamond', 'Gowun Batang'), 0.24, { weight: 600, tracking: 0.3, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.2, by + bh * 0.1, bw * 0.6, bh * 0.8], 0.12);
  const ink = c.pick('#eaf2e2', '#2f4a2f'), leaf = c.dark ? '#a9c79a' : '#8fae7d', r = rectOf(union(parts, 'main'));
  c.over(leaf, c.m(leafSprig(r.left - u * 0.1, r.cy + u * 0.2, u * 1.1, 200, 5, 1)), 0.9);
  c.over(leaf, c.m(leafSprig(r.right + u * 0.1, r.cy + u * 0.2, u * 1.1, -20, 5, -1)), 0.9);
  c.over(c.dark ? '#000000' : '#ffffff', c.blur(c.m(union(parts)), u * 0.05), 0.3);
  for (const p of parts) c.over(ink, c.m(p.shape));
}
function s_varsity(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(UP(l), _fam(l, 'Graduate', 'Black Han Sans'), 1, { line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Graduate', 'Do Hyeon'), 0.3, { role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.1, bw * 0.84, bh * 0.8], 0.12);
  const M = c.m(union(parts)), g10 = c.grow(M, u * 0.1);
  c.over('#000000', c.blur(c.shift(g10, 0, u * 0.05), u * 0.05), 0.4); c.over('#0b1f4b', g10); c.over('#ffffff', c.grow(M, u * 0.05)); c.over(c.ink || '#c8102e', M);
}
function s_diner(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Lobster', 'Jua'), 1, { line: i }));
  if (sub) parts.push(P(UP(sub), _fam(sub, 'Oswald', 'Do Hyeon'), 0.24, { weight: 600, tracking: 0.25, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.08, by + bh * 0.08, bw * 0.84, bh * 0.82], 0.3, 'center', 'center', -6);
  const M = c.m(union(parts, 'main')), r = rectOf(union(parts, 'main'));
  const A = maxArr(M, c.m(tapered([[r.left + r.w * 0.05, r.bottom + u * 0.02], [r.cx, r.bottom + u * 0.22], [r.right + u * 0.2, r.bottom - u * 0.05]], u * 0.1, 0.5)));
  const gA = c.grow(A, u * 0.05);
  c.over('#2b1a33', c.extrude(gA, u * 0.08, u * 0.1)); c.over('#ffffff', gA); c.over(c.fillV(r, [c.ink || '#ff4d6d', c.ink || '#e0234a']), A);
  for (const p of parts.filter(p => p.role === 'sub')) c.over(c.dark ? '#ffffff' : '#2b1a33', c.m(p.shape));
}
function s_frosted(c, main, sub) {
  const parts = splitLines(main).map((l, i) => P(l, _fam(l, 'Montserrat', 'Do Hyeon'), 1, { weight: 600, line: i }));
  if (sub) parts.push(P(sub, _fam(sub, 'Montserrat', 'Do Hyeon'), 0.32, { weight: 400, tracking: 0.1, role: 'sub', line: parts.length }));
  const [bx, by, bw, bh] = c.box;
  const u = fitParts(parts, [bx + bw * 0.18, by + bh * 0.22, bw * 0.64, bh * 0.56], 0.2);
  const r = rectOf(union(parts)), pane = R(r.left - u * 0.5, r.top - u * 0.45, r.w + u, r.h + u * 0.9), Pm = c.m(rrect(pane, u * 0.3));
  // 뒤 배경 흐림
  const bl = new Float32Array(c.img.length); for (let k = 0; k < 3; k++) { const ch = new Float32Array(c.W * c.H); for (let i = 0; i < ch.length; i++) ch[i] = c.img[i * 3 + k]; const b = c.blur(ch, u * 0.25); for (let i = 0; i < ch.length; i++) bl[i * 3 + k] = b[i]; }
  c.over('#000000', c.blur(c.shift(Pm, 0, u * 0.08), u * 0.12), 0.25);
  c.over(bl, Pm); c.over('#ffffff', Pm, c.dark ? 0.16 : 0.3);
  c.over('#ffffff', c.strokeMask(rrect(pane, u * 0.3), Math.max(1, u * 0.015)), 0.5);
  const ink = c.ink || (c.dark ? '#ffffff' : '#1d2230');
  for (const p of parts) c.over(ink, c.m(p.shape), p.role === 'main' ? 1 : 0.85);
}

export const GROUPS = ['감성/명언', '팝/게임', '빈티지/레트로', '고급/에디토리얼', '강렬/스트릿'];
const S = (key, label, fn, note, nd, group) => ({ key, label, fn, note, nativeDark: nd, group });
export const STYLES = [
  S('brushpen', '붓펜 손글씨', s_brushpen, '붓펜 필기체 · 붓 밑줄 · 하트', false, '감성/명언'),
  S('calli', '캘리그라피', s_calli, '붓글씨 · 계단식 배치 · 마른 붓 결', true, '감성/명언'),
  S('watercolor', '수채화 번짐', s_watercolor, '필기체 · 물감이 섞인 채우기 · 번짐', false, '감성/명언'),
  S('botanical', '보태니컬', s_botanical, '우아한 필기체 · 양옆 잎사귀 가지', false, '감성/명언'),
  S('quote', '큰 따옴표 명언', s_quote, '커다란 따옴표 · 차분한 세리프 · 지은이', true, '감성/명언'),
  S('typewriter', '타자기', s_typewriter, '종이 띠 · 타자 글자 · 잉크 번짐', true, '감성/명언'),
  S('tape', '마스킹테이프 메모', s_tape, '테이프 조각 · 매직 글씨', false, '감성/명언'),
  S('cute', '귀여운 손글씨', s_cute, '둥근 손글씨 · 흰 테두리 · 파스텔 · 별', false, '감성/명언'),
  S('game', '게임 타이틀 3D', s_game, '통통한 글꼴 · 두 겹 테두리 · 입체 두께 · 광택 · 리본', false, '팝/게임'),
  S('sticker', '스티커', s_sticker, '통통한 글자 · 두꺼운 흰 테두리 · 그림자', false, '팝/게임'),
  S('comic', '코믹 팝아트', s_comic, '터지는 별 · 망점 · 노란 글자', false, '팝/게임'),
  S('neon', '네온사인', s_neon, '밝은 글자 · 빛 번짐', true, '팝/게임'),
  S('y2k', 'Y2K 크롬', s_y2k, '크롬 금속 글자 · 보라 빛 · 별', true, '팝/게임'),
  S('glitch', '글리치', s_glitch, '색 어긋남 · 잘린 조각 · 주사선', true, '팝/게임'),
  S('retro', '70s 레트로', s_retro, '두툼한 글꼴 · 계단식 색 그림자', false, '빈티지/레트로'),
  S('diner', '레트로 다이너', s_diner, '통통한 필기체 · 흰 테두리 · 긴 그림자', false, '빈티지/레트로'),
  S('badge', '빈티지 배지', s_badge, '둥근 테두리 · 원호 글자 · 별', false, '빈티지/레트로'),
  S('varsity', '바시티', s_varsity, '대학 스포츠 글자 · 두 겹 테두리', false, '빈티지/레트로'),
  S('letterpress', '활판 인쇄', s_letterpress, '종이에 눌러 찍은 글자', false, '빈티지/레트로'),
  S('stamp', '도장 질감', s_stamp, '굵은 글꼴 · 단어 크기 리듬 · 거친 잉크', false, '빈티지/레트로'),
  S('chalk', '분필 칠판', s_chalk, '분필 글꼴 · 가루 질감 · 분필 밑줄', true, '빈티지/레트로'),
  S('editorial', '잡지 표지', s_editorial, '큰 이탤릭 세리프 · 작은 대문자 · 가는 선', true, '고급/에디토리얼'),
  S('gold', '금박 고급', s_gold, '클래식 세리프 · 금속 그라데이션 · 반짝임', true, '고급/에디토리얼'),
  S('deco', '아르데코', s_deco, '가는 기하학 대문자 · 금색 선 장식', true, '고급/에디토리얼'),
  S('movie', '영화 포스터', s_movie, '넓은 자간 대문자 · 은빛 · 빛줄기', true, '고급/에디토리얼'),
  S('swiss', '스위스 미니멀', s_swiss, '굵은 고딕 대문자 · 왼쪽 정렬 · 빨간 막대', false, '고급/에디토리얼'),
  S('frosted', '유리판', s_frosted, '흐릿하게 비치는 유리판 · 깔끔한 글자', true, '고급/에디토리얼'),
  S('impact', '강렬한 붓', s_impact, '굵은 붓 · 줄마다 다른 색 · 물감 붓 자국', true, '강렬/스트릿'),
  S('graffiti', '그래피티', s_graffiti, '스프레이 글자 · 두 겹 테두리 · 흘러내림', true, '강렬/스트릿'),
  S('outline', '윤곽선 포스터', s_outline, '큰 대문자 윤곽선 · 어긋난 색 덩어리', true, '강렬/스트릿'),
];
export const STYLE_BY_KEY = Object.fromEntries(STYLES.map(s => [s.key, s]));
// 스타일에 쓰는 글꼴 (영문/한글)
export const FX_FONTS = ['Kaushan Script', 'Nanum Brush Script', 'Mr Dafoe', 'Lilita One', 'Jua', 'Montserrat', 'Parisienne', 'Cormorant Garamond', 'Gowun Batang', 'Great Vibes', 'Playfair Display', 'Special Elite', 'Nanum Pen Script', 'Permanent Marker', 'Gochi Hand', 'Caveat', 'Gaegu', 'Bungee', 'Black Han Sans', 'Bangers', 'Do Hyeon', 'Pacifico', 'Audiowide', 'Orbitron', 'Shrikhand', 'Lobster', 'Oswald', 'Rye', 'Graduate', 'Abril Fatface', 'Song Myung', 'Anton', 'Fredericka the Great', 'Poiret One', 'Bebas Neue', 'Inter', 'Sedgwick Ave Display', 'East Sea Dokdo', 'Cinzel'];

// 글자 뒤 배경이 어두운가 (0.55 기준)
export function isDark(rgba, W, H, box) {
  const [x, y, w, h] = box.map(Math.round); let s = 0, n = 0;
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(W, x + w), y1 = Math.min(H, y + h), st = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 40000)));
  for (let yy = y0; yy < y1; yy += st) for (let xx = x0; xx < x1; xx += st) { const i = (yy * W + xx) * 4; s += rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114; n++; }
  return n ? s / n / 255 < 0.55 : true;
}
// 캔버스 g(크기 W×H)에 스타일 글자를 그린다. box=[x,y,w,h] px
export async function render(g, W, H, key, main, sub = '', box = null, seed = 0, ink = '', adapt = true) {
  const st = STYLE_BY_KEY[key]; if (!st) return;
  main = (main || '').trim(); sub = (sub || '').trim(); if (!main) return;
  if (!box) box = [W * 0.1, H * 0.12, W * 0.8, H * 0.76];
  await ensureFonts(main + sub);
  // 효과가 번지는 만큼 여유를 두고 그 영역만 처리
  const mx = box[2] * 0.35 + 8, my = box[3] * 0.35 + 8;
  const rx = Math.max(0, Math.floor(box[0] - mx)), ry = Math.max(0, Math.floor(box[1] - my)), rw = Math.min(W, Math.ceil(box[0] + box[2] + mx)) - rx, rh = Math.min(H, Math.ceil(box[1] + box[3] + my)) - ry;
  if (rw < 4 || rh < 4) return;
  const id = g.getImageData(rx, ry, rw, rh), d = id.data, img = new Float32Array(rw * rh * 3);
  for (let i = 0; i < rw * rh; i++) { img[i * 3] = d[i * 4] / 255; img[i * 3 + 1] = d[i * 4 + 1] / 255; img[i * 3 + 2] = d[i * 4 + 2] / 255; }
  const lb = [box[0] - rx, box[1] - ry, box[2], box[3]];
  const dark = adapt ? isDark(d, rw, rh, lb) : st.nativeDark;
  const c = new Ctx(img, rw, rh, lb, rngOf(seed), dark, ink);
  st.fn(c, main, sub);
  for (let i = 0; i < rw * rh; i++) { d[i * 4] = Math.max(0, Math.min(255, img[i * 3] * 255 + 0.5)); d[i * 4 + 1] = Math.max(0, Math.min(255, img[i * 3 + 1] * 255 + 0.5)); d[i * 4 + 2] = Math.max(0, Math.min(255, img[i * 3 + 2] * 255 + 0.5)); }
  g.putImageData(id, rx, ry);
}
const loaded = new Set();
export async function ensureFonts(sample = '') {
  const need = FX_FONTS.filter(f => !loaded.has(f + isKo(sample)));
  if (!need.length) return;
  const txt = isKo(sample) ? '가나다Aa' : 'Aa';
  await Promise.all(need.flatMap(f => [400, 500, 600, 700, 800].map(w => document.fonts.load(`${w} 40px "${f}"`, txt).catch(() => { })))
    .concat(['italic 500 40px "Playfair Display"', 'italic 500 40px "Cormorant Garamond"'].map(s => document.fonts.load(s).catch(() => { }))));
  need.forEach(f => loaded.add(f + isKo(sample)));
}
// 배경 분위기(밝기·채도)에 어울리는 스타일 순서. "" 은 기본(우아한 글꼴) 디자인
export function suggest(rgba, W, H) {
  let v = 0, s = 0, n = 0; const st = Math.max(1, Math.floor(Math.sqrt(W * H / 9216)));
  for (let y = 0; y < H; y += st) for (let x = 0; x < W; x += st) { const i = (y * W + x) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], M = Math.max(r, g, b), m = Math.min(r, g, b); v += M / 255; s += M ? (M - m) / M : 0; n++; }
  v /= n; s /= n;
  if (v < 0.38) return s < 0.35 ? ['calli', 'neon', 'gold', 'movie', 'editorial', 'deco', 'quote'] : ['neon', 'impact', 'y2k', 'glitch', 'game', 'graffiti'];
  if (v > 0.72) return s < 0.3 ? ['brushpen', 'botanical', 'typewriter', 'stamp', 'letterpress', 'swiss', 'tape'] : ['brushpen', 'sticker', 'watercolor', 'cute', 'diner', 'retro', 'game'];
  return s < 0.4 ? ['', 'brushpen', 'editorial', 'frosted', 'quote', 'botanical'] : ['', 'brushpen', 'frosted', 'game', 'comic', 'retro'];
}
