import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const modelsDir = path.join(rootDir, 'public', 'models');

const MODELS = [
  {
    name: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    minBytes: 1_000_000,
  },
  {
    name: 'hand_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    minBytes: 1_000_000,
  },
  {
    name: 'yamnet.tflite',
    url: 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite',
    minBytes: 1_000_000,
  },
  {
    name: 'efficientdet_lite0.tflite',
    url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',
    minBytes: 1_000_000,
  },
];

fs.mkdirSync(modelsDir, { recursive: true });

function download(url, target, label, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) {
      reject(new Error(`[setup-models] Too many redirects for ${label}`));
      return;
    }
    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          download(res.headers.location, target, label, redirects + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`[setup-models] ${label} failed with HTTP ${res.statusCode}`));
          return;
        }
        const file = fs.createWriteStream(target);
        res.pipe(file);
        file.on('finish', () => {
          file.close();
          const sizeMb = (fs.statSync(target).size / (1024 * 1024)).toFixed(2);
          console.log(`[setup-models] Downloaded ${label} (${sizeMb} MB)`);
          resolve();
        });
      })
      .on('error', (err) => {
        reject(err);
      });
  });
}

for (const model of MODELS) {
  const destPath = path.join(modelsDir, model.name);
  if (fs.existsSync(destPath) && fs.statSync(destPath).size >= model.minBytes) {
    console.log(`[setup-models] ${model.name} already exists:`, destPath);
    continue;
  }
  console.log(`[setup-models] Downloading ${model.name} to public/models/...`);
  try {
    await download(model.url, destPath, model.name);
  } catch (err) {
    console.error(`[setup-models] Error downloading ${model.name}:`, err instanceof Error ? err.message : err);
    console.error(`[setup-models] Manual fallback: download ${model.url} and place it at public/models/${model.name}`);
    process.exit(1);
  }
}
