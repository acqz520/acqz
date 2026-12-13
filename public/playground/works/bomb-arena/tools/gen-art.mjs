// 把 art/*.webp 打成 data URL 模块 src/art.gen.js（单文件 HTML 里没法再引外部图片）。bundle.sh 会先跑这个。
// art/ 里的图由 tools/prep-art.sh 从 Kenney 的 CC0 素材包生成，来源见 art/LICENSE.txt。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'art');
const art = {};
let bytes = 0;
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.webp')).sort()) {
  const buf = fs.readFileSync(path.join(dir, f));
  bytes += buf.length;
  art[f.slice(0, -5)] = 'data:image/webp;base64,' + buf.toString('base64');
}
fs.writeFileSync(path.join(root, 'src/art.gen.js'),
  '// 自动生成（tools/gen-art.mjs），别手改：换图后重新跑 sh tools/bundle.sh\n' +
  `export const ART = ${JSON.stringify(art, null, 1)};\n`);
console.log('art.gen.js：', Object.keys(art).length, '张图，', Math.round(bytes / 1024), 'KB');
