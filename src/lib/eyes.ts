import { decode, oneEach, SIDE, tilesOf, type Box } from '../shared/people';

/** Runs the person finder inside this browser. No picture leaves the device. */
type Ort = typeof import('onnxruntime-web/wasm');
let ready: Promise<{ ort: Ort; run: (x: Float32Array) => Promise<Float32Array> }> | null = null;
export function loadEyes() {
  ready ??= (async () => {
    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.wasmPaths = { wasm: '/mediapipe/ort-wasm-simd-threaded.wasm' };
    ort.env.wasm.numThreads = 1;
    const s = await ort.InferenceSession.create('/eyes/yolox_nano.onnx', { executionProviders: ['wasm'] });
    return { ort, run: async (x: Float32Array) => {
      const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, SIDE, SIDE]) });
      return r[s.outputNames[0]].data as Float32Array;
    } };
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
const pad = document.createElement('canvas');
pad.width = SIDE; pad.height = SIDE;
export async function findPeople(pic: CanvasImageSource, w: number, h: number, across = 1): Promise<Box[]> {
  const { run } = await loadEyes();
  const c = pad.getContext('2d', { willReadFrequently: true })!;
  const found: Box[] = [];
  for (const t of tilesOf(w, h, across)) {
    const r = Math.min(SIDE / t.w, SIDE / t.h);
    c.fillStyle = 'rgb(114,114,114)'; c.fillRect(0, 0, SIDE, SIDE);
    c.drawImage(pic, t.x, t.y, t.w, t.h, 0, 0, t.w * r, t.h * r);
    const px = c.getImageData(0, 0, SIDE, SIDE).data; const n = SIDE * SIDE;
    const x = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { x[i] = px[i * 4 + 2]; x[n + i] = px[i * 4 + 1]; x[2 * n + i] = px[i * 4]; } // the network was trained on blue, green, red
    found.push(...decode(await run(x), t, { w, h }));
  }
  return oneEach(found);
}
