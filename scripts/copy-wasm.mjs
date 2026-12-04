import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcVisionWasm = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const srcAudioWasm = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-audio', 'wasm');
const destWasm = path.join(rootDir, 'public', 'wasm');

fs.mkdirSync(destWasm, { recursive: true });
let copied = 0;
for (const srcWasm of [srcVisionWasm, srcAudioWasm]) {
  if (!fs.existsSync(srcWasm)) continue;
  const entries = fs.readdirSync(srcWasm);
  for (const entry of entries) {
    const srcFile = path.join(srcWasm, entry);
    const destFile = path.join(destWasm, entry);
    if (fs.statSync(srcFile).isFile()) {
      fs.copyFileSync(srcFile, destFile);
      copied += 1;
    }
  }
}
console.log(`[copy-wasm] Copied ${copied} WASM asset(s) to public/wasm`);
