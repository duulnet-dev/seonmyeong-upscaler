// AI 확대 (Real-ESRGAN ×4, ONNX) — 그래픽카드(WebGPU) 우선, 안 되면 CPU(WASM)
const ORT_VER = '1.22.0';
const ORT_BASE = self.W4K_ORT_BASE || `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
let ortP = null;
export function ort() {
  if (!ortP) ortP = new Promise((res, rej) => {
    if (self.ort) return res(self.ort);
    const s = document.createElement('script');
    s.src = ORT_BASE + 'ort.webgpu.min.js';
    s.onload = () => { self.ort.env.wasm.wasmPaths = ORT_BASE; self.ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 2); res(self.ort); };
    s.onerror = () => rej(new Error('AI 엔진을 불러오지 못했어요 (인터넷 연결 확인)'));
    document.head.append(s);
  });
  return ortP;
}
const MB = self.W4K_MODEL_BASE || 'models/';   // EXE판은 프로그램에 같이 든 파일을 씀
export const MODELS = {
  photo: { name: '사진·풍경', url: MB + 'realesrgan-x4plus.onnx', size: 67e6 },
  anime: { name: '일러스트·애니', url: MB + 'realesrgan-x4plus-anime.onnx', size: 18e6 },
};
const CACHE = 'w4kup-models-v1';
// 모델 파일 받기 (한 번 받으면 브라우저에 보관) — onProg(받은 바이트, 전체)
export async function fetchModel(url, onProg) {
  let cache = null;
  if (!self.W4K_DESK) try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch (e) { }
  const r = await fetch(url);
  if (!r.ok) throw new Error('모델 파일을 받지 못했어요: ' + url);
  const total = +r.headers.get('content-length') || 0, rd = r.body.getReader(), chunks = []; let got = 0;
  for (; ;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); got += value.length; onProg && onProg(got, total); }
  const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  try { if (cache) await cache.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch (e) { }
  return buf;
}
export function forceCPU(){ device = { kind: "CPU", gpu: false, name: "CPU" }; }
export let device = { kind: '확인 중', gpu: false, name: '' };
export async function detectDevice() {
  try {
    if (navigator.gpu) {
      const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (a) { const info = a.info || (a.requestAdapterInfo ? await a.requestAdapterInfo() : {}); device = { kind: 'GPU', gpu: true, name: [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || '그래픽카드' }; return device; }
    }
  } catch (e) { }
  device = { kind: 'CPU', gpu: false, name: `CPU ${navigator.hardwareConcurrency || ''}코어` };
  return device;
}
const sessions = {};
export async function session(key, onProg) {
  if (sessions[key]) return sessions[key];
  const o = await ort();
  const buf = await fetchModel(MODELS[key].url, onProg);
  const eps = device.gpu ? ['webgpu', 'wasm'] : ['wasm'];
  try { sessions[key] = await o.InferenceSession.create(buf, { executionProviders: eps, graphOptimizationLevel: 'all' }); }
  catch (e) { sessions[key] = await o.InferenceSession.create(buf, { executionProviders: ['wasm'] }); device = { kind: 'CPU', gpu: false, name: 'CPU (그래픽카드 사용 실패)' }; }
  return sessions[key];
}
// ImageData(RGBA) → ×4 ImageData. 타일로 나눠 처리 (가장자리 겹침 16px)
export async function upscale4(img, key, onProg, signal) {
  const o = await ort(), s = await session(key);
  const T = device.gpu ? 256 : 128, P = 16, W = img.width, H = img.height, src = img.data;
  const out = new ImageData(W * 4, H * 4), od = out.data;
  const tiles = []; for (let y = 0; y < H; y += T) for (let x = 0; x < W; x += T) tiles.push([x, y]);
  let n = 0;
  for (const [tx, ty] of tiles) {
    if (signal && signal.aborted) throw new DOMException('중지', 'AbortError');
    const x0 = Math.max(0, tx - P), y0 = Math.max(0, ty - P), x1 = Math.min(W, tx + T + P), y1 = Math.min(H, ty + T + P);
    const w = x1 - x0, h = y1 - y0, a = new Float32Array(3 * w * h), pl = w * h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const si = ((y0 + y) * W + x0 + x) * 4, di = y * w + x; a[di] = src[si] / 255; a[pl + di] = src[si + 1] / 255; a[2 * pl + di] = src[si + 2] / 255; }
    const res = await s.run({ [s.inputNames[0]]: new o.Tensor('float32', a, [1, 3, h, w]) });
    const r = res[s.outputNames[0]], rd = r.data, ow = w * 4, opl = ow * h * 4;
    const cx0 = (tx - x0) * 4, cy0 = (ty - y0) * 4, cw = Math.min(T, W - tx) * 4, ch = Math.min(T, H - ty) * 4;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const si = (cy0 + y) * ow + cx0 + x, di = ((ty * 4 + y) * W * 4 + tx * 4 + x) * 4;
      od[di] = rd[si] * 255; od[di + 1] = rd[opl + si] * 255; od[di + 2] = rd[2 * opl + si] * 255; od[di + 3] = 255;
    }
    r.dispose && r.dispose();
    onProg && onProg(++n / tiles.length);
    await new Promise(r => setTimeout(r, 0));
  }
  return out;
}
