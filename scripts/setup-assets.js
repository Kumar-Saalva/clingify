// Copies the MediaPipe WASM runtime into /public and downloads the vision
// models, so the demo works offline once installed. Failures are non-fatal:
// the app falls back to CDN URLs at runtime.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = path.join(root, 'public', 'mediapipe', 'wasm');
const modelDir = path.join(root, 'public', 'models');

const MODELS = [
  {
    file: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  },
  {
    file: 'efficientdet_lite0.tflite',
    url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  },
];

function copyWasm() {
  if (!fs.existsSync(wasmSrc)) {
    console.warn('[assets] @mediapipe/tasks-vision not installed yet, skipping wasm copy');
    return;
  }
  fs.mkdirSync(wasmDst, { recursive: true });
  for (const f of fs.readdirSync(wasmSrc)) fs.copyFileSync(path.join(wasmSrc, f), path.join(wasmDst, f));
  console.log('[assets] copied MediaPipe wasm -> public/mediapipe/wasm');
}

async function downloadModels() {
  fs.mkdirSync(modelDir, { recursive: true });
  for (const m of MODELS) {
    const dst = path.join(modelDir, m.file);
    if (fs.existsSync(dst) && fs.statSync(dst).size > 10000) {
      console.log(`[assets] ${m.file} already present`);
      continue;
    }
    try {
      const res = await fetch(m.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(dst, Buffer.from(await res.arrayBuffer()));
      console.log(`[assets] downloaded ${m.file}`);
    } catch (e) {
      console.warn(`[assets] could not download ${m.file} (${e.message}); the app will use the CDN at runtime`);
    }
  }
}

copyWasm();
await downloadModels();
