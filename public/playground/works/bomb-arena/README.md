# 炸弹擂台 · Bomb Arena

炸弹人对战，加上一个让不同 AI 写的 bot 互相对打、排名的擂台。

- 打开 `index.html` 就能玩：真人对 bot、bot 对 bot、网页里跑循环赛、看任意一局的回放。
- `tools/arena.mjs` 是命令行版擂台，跑得快，适合一次打几百局。

## 比一比哪个 AI 写得厉害

### 随手比一比

1. **发同一份提示词。** 把 `BOT_SPEC.md` 整份发给每个 AI（网页「bot」页的「复制给 AI 的提示词」是同一份内容）。每个 AI 用新对话、同样的提示词，回一个 JS 代码块。
2. **先试跑。** 网页「加入 bot」区粘进代码后点「试跑」：7 秒左右跑完合规检查、15 道情景题、和三个示例 bot 的练习赛，生成一份 Markdown 报告，可以一键复制发回给那个 AI 让它改。命令行版是 `node tools/selftest.mjs bots/xxx.js`。
3. **存成文件开打。** 每个 AI 的代码存成 `bots/<名字>.js`，然后：
   ```sh
   node tools/arena.mjs --games 20              # 两两 1v1，每对 20 局（10 张地图，每张换边各打一次）
   node tools/arena.mjs --mode ffa --games 30   # 四人混战 30 轮
   node tools/arena.mjs bots/gpt.js bots/gemini.js --games 100   # 只比这两个
   ```
   结果写进 `results/latest.json`（不进 git），网页「擂台」页 →「导入结果」可以点开任意一局看回放。

### 正式评测（拿来比模型）

规程和原话提示词在 `entrants/README.md`，要点：

- **三档分开排名**：一次写成（只给规格，不给任何反馈）、反馈迭代（固定 3 轮试跑报告）、Agent 自测（在隔离目录里自己跑 selftest，最多 8 次）。三档考的东西不一样，不要混在一起比。
- **每个模型写 3 份**，评分取平均，看得出同一个模型发挥稳不稳。
- **自测只能和公开的示例 bot 打**，正式比赛的对手是别的模型写的 bot，所以没法对着考题刷分。
- 代码存成 `entrants/<档>/<模型>/<份>.js` 加一个 `meta.json`，然后：
  ```sh
  node tools/eval.mjs --tier oneshot     # 也可以 feedback / agent / all
  ```
  默认每对 30 局 1v1、30 轮四人混战，单回合硬上限 150 毫秒（规格写的是 50 毫秒，留出并行跑的余量，超过 50 毫秒记作「慢回合」）。报告写进 `reports/<档>-<日期>.md` 和 `.json`：Bradley–Terry 评分、对局重抽样的 95% 置信区间（和上一名重叠算并列）、对示例 bot 的胜率、击杀、自爆、出错、超时，以及每份 bot 的情景题得分。`.json` 可以直接导进网页「擂台」页看回放。
- 第一轮（2026-12-14，Claude Haiku / Sonnet / Opus 5.5）的结果和观察写在 `reports/round1-2026-12-14.md`。

## 规则要点

完整规则和 bot 接口在 `BOT_SPEC.md`（现在是规则 v4）。简单说：15×13 的格子图，四向对称，场内石墙每张图随机抽一种布局（经典棋盘、开阔草场、长廊、碎石滩、迷宫、残垣）；炸弹 24 回合后爆炸，十字火焰，能连锁；道具有炸弹数、火力、速度，以及能把炸弹踢出去的踢脚、火焰穿过箱子的穿透火、能挡一次火的护盾，和只从空投来的遥控引爆（自己决定炸弹什么时候炸）；连锁爆炸炸死人，击杀算给起头的那颗炸弹的主人；第 120 回合起每 70 回合空投一个道具，落点全图随机、一定有人走得到，提前约 3 秒公布，空投的道具火烧不掉；第 720 回合起从外往里缩 4 圈，中间留一块 5×3 的决战区，缩完开始下无主的炸弹雨。最后几个人同归于尽时，击杀多的胜，再比道具数，都一样才平局。每回合所有 bot 同时出动作，每回合限时 50 毫秒。一局大约 55 秒。

内置 bot 有两类：三个示例 bot（稳健派、猎手、随机漫步，`bots/*.js`，自测和评测拿它们当参照），以及第一轮评测里 Claude Opus 5.5 写的前两名（ChainHunter、Fuse24，`bots/champ-*.js`，在原稿上做了 v4 适配：会用护盾和遥控，原稿在 `entrants/feedback/claude-opus-5.5/`）。「看 AI 对打」默认让两个冠军和两个示例 bot 一起打；冠军 bot 不当自测和评测的参照。

## 文件

| 文件 | 内容 |
|---|---|
| `src/engine.js` | 规则引擎，纯函数、确定性，网页和命令行共用 |
| `src/league.js` | 赛程、排行榜、Bradley–Terry 评分 |
| `src/botwrap.js` | 加载 bot 源码、按种子替换 `Math.random` |
| `src/runner.js` | 网页里每个 bot 一个 Web Worker，超时按 `stay`，卡死的 bot 会被停掉 |
| `src/scene3d.js` | 3D 画面（three.js）：场景、机器人、炸弹、粒子特效、镜头 |
| `src/theme.js` | 六种地图各自的环境：配色、光照、空气里飘的东西（盛夏、黄昏、峡谷、雪原、月夜、余烬） |
| `src/post.js` | 后期处理：辉光、冲击波扭曲、色调映射，机器慢时自动降画质 |
| `src/render.js`、`src/fx.js` | 2D 画面，WebGL 用不了时的退路（网址加 `?2d` 也能强制用它） |
| `src/app.js`、`src/index.html` | 界面、声音、播报、鼠标操作 |
| `src/vendor/three.min.js` | three.js r187 加 GLTFLoader 等扩展，`tools/vendor-three.sh` 生成 |
| `bots/` | 参赛 bot，命令行默认跑这个目录 |
| `tools/arena.mjs` | 命令行擂台；每个 bot 跑在独立的 `node:vm` 上下文里（不是安全沙箱，只跑你自己让 AI 写的代码） |
| `src/kit.js`、`src/scenarios.js`、`src/oracle.js` | 自测工具包（网页「试跑」和 `tools/selftest.mjs` 共用）、15 道情景题、用规则引擎穷举算标准答案的判卷器 |
| `tools/selftest.mjs`、`tools/eval.mjs` | 命令行自测；正式评测（多线程对打、评分、置信区间、出报告） |
| `tools/match.mjs`、`tools/nodebot.mjs` | 命令行跑一局、在 Node 里加载 bot 并计时，arena / selftest / eval 共用 |
| `entrants/`、`reports/` | 正式评测的参赛代码（含反馈档每一轮的代码和报告）和评测报告 |
| `tools/bundle.sh` | 改了 `src/`、`bots/` 或 `BOT_SPEC.md` 后跑一下，重新生成单文件 `index.html` |

改了 `RULES` 或者每回合的结算顺序，记得同步改 `BOT_SPEC.md`，bot 都是照那份文档写的。

## 画面素材

- 3D 模型在 `models/`：方块、木箱、木桶、树、花草、旗子来自 Kenney Platformer Kit（CC0），角色是 three.js 示例里的 RobotExpressive（Tomás Laulhé，CC0），来源见 `models/LICENSE.txt`。炸弹、道具徽章、皇冠是代码现做的。
- 爆炸、烟雾、火星的贴图在 `art/`：Kenney 的 Smoke Particles 和 Particle Pack（CC0），见 `art/LICENSE.txt`。2D 版的地砖和墙也在这里。
- 换模型：改 `models/` 后跑 `sh tools/bundle.sh`，它会先用 `tools/gen-models.mjs` 把模型打成 `src/models.gen.js`。换贴图：`tools/prep-art.sh <解压目录>` 重新生成 `art/`，再跑 bundle。

3D 画面里：拖动转视角，滚轮缩放，双击复位，点一下放礼花，鼠标停在格子上看详情。
