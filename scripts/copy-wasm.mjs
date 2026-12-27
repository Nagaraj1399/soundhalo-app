// Serves the alarm hearing and person finding runtimes from our own origin, so they work without a CDN.
import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('public/mediapipe', { recursive: true });
cpSync('node_modules/@mediapipe/tasks-audio/wasm', 'public/mediapipe', { recursive: true });
cpSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'public/mediapipe/ort-wasm-simd-threaded.wasm');
