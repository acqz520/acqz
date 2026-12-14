// 把 models/ 里的 3D 模型（.glb）和贴图打成 data URL 模块 src/models.gen.js（单文件 HTML 里没法再引外部文件）。bundle.sh 会先跑这个。
// 来源：Kenney Platformer Kit（CC0）和 three.js 示例里的 RobotExpressive（Tomás Laulhé，CC0），见 models/LICENSE.txt。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'models');
const out = {};
let bytes = 0;
for (const f of fs.readdirSync(dir).sort()) {
  const ext = path.extname(f);
  const mime = { '.glb': 'model/gltf-binary', '.png': 'image/png' }[ext];
  if (!mime) continue;
  const buf = fs.readFileSync(path.join(dir, f));
  bytes += buf.length;
  out[path.basename(f, ext)] = `data:${mime};base64,` + buf.toString('base64');
}
fs.writeFileSync(path.join(root, 'src/models.gen.js'),
  '// 自动生成（tools/gen-models.mjs），别手改：换模型后重新跑 sh tools/bundle.sh\n' +
  `export const MODELS = ${JSON.stringify(out, null, 1)};\n`);
console.log('models.gen.js：', Object.keys(out).length, '个文件，', Math.round(bytes / 1024), 'KB');
