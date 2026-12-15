// 把 bots/ 里的示例 bot 和 BOT_SPEC.md 打成字符串模块 src/builtin.gen.js，网页内置它们。bundle.sh 会先跑这个。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORDER = ['cautious', 'hunter', 'wanderer', 'champ-chainhunter', 'champ-fuse24'];   // 内置 bot 的先后
const files = fs.readdirSync(path.join(root, 'bots')).filter((f) => f.endsWith('.js'))
  .sort((a, b) => (ORDER.indexOf(a.slice(0, -3)) + 1 || 99) - (ORDER.indexOf(b.slice(0, -3)) + 1 || 99) || a.localeCompare(b));
const bots = files.map((f) => ({ key: f.slice(0, -3), code: fs.readFileSync(path.join(root, 'bots', f), 'utf8') }));
const spec = fs.readFileSync(path.join(root, 'BOT_SPEC.md'), 'utf8');
fs.writeFileSync(path.join(root, 'src/builtin.gen.js'),
  '// 自动生成（tools/gen-builtin.mjs），别手改：改 bots/*.js 或 BOT_SPEC.md 后重新跑 sh tools/bundle.sh\n' +
  `export const BUILTIN_BOTS = ${JSON.stringify(bots, null, 1)};\n` +
  `export const BOT_SPEC = ${JSON.stringify(spec)};\n`);
console.log('builtin.gen.js：', bots.map((b) => b.key).join(', '));
