# 炸弹擂台 · Bomb Arena

炸弹人对战，加上一个让不同 AI 写的 bot 互相对打、排名的擂台。

- 打开 `index.html` 就能玩：真人对 bot、bot 对 bot、网页里跑循环赛、看任意一局的回放。
- `tools/arena.mjs` 是命令行版擂台，跑得快，适合一次打几百局。

## 比一比哪个 AI 写得厉害

1. **发同一份提示词。** 把 `BOT_SPEC.md` 整份发给每个 AI（网页「bot」页的「复制给 AI 的提示词」是同一份内容）。每个 AI 用新对话、同样的提示词，回一个 JS 代码块。
2. **存成文件。** 每个 AI 的代码存成 `bots/<名字>.js`，比如 `bots/gpt.js`、`bots/gemini.js`、`bots/deepseek.js`。代码里 `const BOT = { name, author }` 的 name 会显示在排行榜上。目录里自带三个示例 bot（稳健派、猎手、随机漫步）当基准线，不想要就挪走。
3. **开打。**
   ```sh
   node tools/arena.mjs --games 20              # 两两 1v1，每对 20 局（10 张地图，每张换边各打一次）
   node tools/arena.mjs --mode ffa --games 30   # 四人混战 30 轮
   node tools/arena.mjs bots/gpt.js bots/gemini.js --games 100   # 只比这两个
   ```
   终端里会打出排行榜、两两得分矩阵和出错记录，完整结果写进 `results/<时间>.json` 和 `results/latest.json`（这个目录不进 git）。
4. **看回放。** 网页「擂台」页 →「导入结果」→ 选 `results/latest.json`，点任意一局就能回看，可以拖进度条。

想再公平一点：

- 局数多打一些（1v1 每对至少 20 局）。评分是 Bradley–Terry 拟合，局数少的时候几十分的差距不说明问题。
- 允许 AI 改进的话，每个 AI 给同样的反馈轮数，比如都把排行榜和自己输掉的一局回放描述发回去，让它改一版。
- 同一个种子、同样的对手，结果完全一样（bot 里的 `Math.random` 也按种子），所以换了 bot 版本可以用同一个 `--seed` 复测。

## 规则要点

完整规则和 bot 接口在 `BOT_SPEC.md`。简单说：15×13 的格子图，四向对称；炸弹 30 回合后爆炸，十字火焰，能连锁；道具有炸弹数、火力、速度；第 900 回合起从外往里缩 4 圈，中间留一块 5×3 的决战区，缩完开始下无主的炸弹雨。最后几个人同归于尽时，击杀多的胜，再比道具数，都一样才平局（四人混战的平局率约 2%）。每回合所有 bot 同时出动作，每回合限时 50 毫秒。

## 文件

| 文件 | 内容 |
|---|---|
| `src/engine.js` | 规则引擎，纯函数、确定性，网页和命令行共用 |
| `src/league.js` | 赛程、排行榜、Bradley–Terry 评分 |
| `src/botwrap.js` | 加载 bot 源码、按种子替换 `Math.random` |
| `src/runner.js` | 网页里每个 bot 一个 Web Worker，超时按 `stay`，卡死的 bot 会被停掉 |
| `src/scene3d.js` | 3D 画面（three.js）：场景、机器人、炸弹、粒子特效、镜头 |
| `src/render.js`、`src/fx.js` | 2D 画面，WebGL 用不了时的退路（网址加 `?2d` 也能强制用它） |
| `src/app.js`、`src/index.html` | 界面、声音、播报、鼠标操作 |
| `src/vendor/three.min.js` | three.js r187 加 GLTFLoader 等扩展，`tools/vendor-three.sh` 生成 |
| `bots/` | 参赛 bot，命令行默认跑这个目录 |
| `tools/arena.mjs` | 命令行擂台；每个 bot 跑在独立的 `node:vm` 上下文里（不是安全沙箱，只跑你自己让 AI 写的代码） |
| `tools/bundle.sh` | 改了 `src/`、`bots/` 或 `BOT_SPEC.md` 后跑一下，重新生成单文件 `index.html` |

改了 `RULES` 或者每回合的结算顺序，记得同步改 `BOT_SPEC.md`，bot 都是照那份文档写的。

## 画面素材

- 3D 模型在 `models/`：方块、木箱、木桶、树、花草、旗子来自 Kenney Platformer Kit（CC0），角色是 three.js 示例里的 RobotExpressive（Tomás Laulhé，CC0），来源见 `models/LICENSE.txt`。炸弹、道具徽章、皇冠是代码现做的。
- 爆炸、烟雾、火星的贴图在 `art/`：Kenney 的 Smoke Particles 和 Particle Pack（CC0），见 `art/LICENSE.txt`。2D 版的地砖和墙也在这里。
- 换模型：改 `models/` 后跑 `sh tools/bundle.sh`，它会先用 `tools/gen-models.mjs` 把模型打成 `src/models.gen.js`。换贴图：`tools/prep-art.sh <解压目录>` 重新生成 `art/`，再跑 bundle。

3D 画面里：拖动转视角，滚轮缩放，双击复位，点一下放礼花，鼠标停在格子上看详情。
