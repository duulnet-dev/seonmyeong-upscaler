// EXE판에서만 app.js 보다 먼저 실행: 같이 든 파일을 쓰게 하고, 저장·로그인을 프로그램에 맡긴다
(() => {
  const B = 'http://w4k.localhost/', invoke = (c, a, o) => window.__TAURI__.core.invoke(c, a, o);
  self.W4K_DESK = {
    invoke,
    pickDir: () => invoke('pick_dir'),
    outDir: () => invoke('out_dir'),
    save: async (blob, name, picked) => invoke('save_result', new Uint8Array(await blob.arrayBuffer()),
      { headers: { 'x-name': encodeURIComponent(name), 'x-picked': picked ? '1' : '0' } }),
  };
  self.W4K_ORT_BASE = B + 'ort/';
  self.W4K_MODEL_BASE = B + 'models/';
  self.W4K_K2E_MODELS = { det: B + 'models/det.onnx', rec: B + 'models/korean_rec.onnx', dict: B + 'models/korean_dict.txt', lama: B + 'models/lama_fp32.onnx' };
  self.W4K_TF_URL = B + 'tf/transformers.min.js';
  self.W4K_TF_ENV = env => {
    env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = B + 'hf/'; env.useBrowserCache = false;
    env.backends.onnx.wasm.wasmPaths = B + 'tf/';
  };
  addEventListener('DOMContentLoaded', () => { const w = document.querySelector('.web'); if (w) w.textContent = 'EXE'; });
})();
