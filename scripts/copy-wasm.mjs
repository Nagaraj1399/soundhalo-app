// Serves the MediaPipe audio runtime from our own origin so listening works without a CDN.
import { cpSync, mkdirSync } from 'node:fs';
const from = 'node_modules/@mediapipe/tasks-audio/wasm';
mkdirSync('public/mediapipe', { recursive: true });
cpSync(from, 'public/mediapipe', { recursive: true });
