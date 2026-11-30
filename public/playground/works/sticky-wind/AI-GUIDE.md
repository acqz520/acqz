# 风中便利贴 · Sticky Wind 改造指南

## 离线怎么玩

先把 ZIP 解压到普通文件夹，再双击 `index.html`，用浏览器打开。页面需要联网：three.js 通过 importmap 从 jsdelivr CDN 加载，断网时会一直停在「正在把便利贴一张张贴上…」，10 秒后提示联网刷新。手写字体 ZCOOL KuaiLe 来自 Google Fonts，断网会退回系统楷体，不影响玩。如果浏览器对本地文件的 ES 模块有限制，在文件夹里起一个本地静态服务（例如 `python3 -m http.server`）再打开即可。

玩法：点软木板空白处会拍上一张新便利贴，直接打字，回车贴好（Esc 取消，空着回车会撕掉）。点已有的便利贴可以改字。按住便利贴上半部分拖动可以挪位置；按住下角往外拉，纸角会被掀起、弯折，松手弹回。在板上快速划一下就起一阵风，划得越快风越大；点「起风」吹一阵大风。粘得不牢的便利贴会先被掀开一角，再整张打着旋飘到板子底部堆起来。掉下来的可以拖回板上重新贴，或者点「全部贴回去」。音效默认关闭，点「音效：关」打开（风声、纸张拍打、撕胶、拍上去的声音都是 Web Audio 现场合成的）。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 示例便利贴的文字、颜色、粘性 | `SAMPLE_NOTES`：`text` 里的空格是建议换行的位置，`color` 是 `PALETTE` 的下标，`stick` 是粘性（0~1，越小越容易被吹走）。窄屏只用前 4 张，在 `seedBoard` 里改。 |
| 便利贴配色 | `PALETTE`：`paper` 正面纸色、`back` 背面纸色、`ink` 字的颜色。 |
| 纸面上的字和小涂鸦 | `paintNote`（背胶条、纸纹、逐字抖动的手写效果、爱心/星星/波浪线涂鸦），换行在 `wrapText`，字体名在 `HAND`，字体加载在 `ensureFont`。 |
| 风有多大、多难吹下来 | `BIG_GUST_PEAK`（起风按钮峰值）、`SWIPE_MAX`（划一下的上限）、`GLUE_BASE` 和 `GLUE_PER_STICK`（粘性阈值 = 前者 + 后者 × stick）；掀胶的过程在 `updateGlue`，整张脱落在 `detach`。 |
| 风场本身 | `windAt`（所有风团叠加 + 大风的推进前沿 + 微风）、`addGust`（划过时生成风团）、`updateWind`（风团衰减、`bigGust` 的时长和包络）。 |
| 纸的手感 | `GRID`（粒子网格）、`ITERS`、`SUBSTEPS`、`BEND_K`（抗弯）、`CURL`（下沿卷起）、`LIFT`（风掀起纸的力度）、`AERO` 和 `CARRY`（飘落时的空气阻力和被风带走的程度）、`G_STUCK` / `G_FREE`（贴着时和飘落时的重力方向）、`ZMAX`。一步物理在 `simNote`。 |
| 地上那一堆 | `addToPile`、`rebuildPile`（按格子记录叠了多高）；落地判定在 `tick` 里 `nt.still` 那一段。 |
| 贴回去的动画 | `stickAt`、`updateReturn`、`easeOutBack`。 |
| 软木板、木框 | `corkCanvas`（底色、色斑、颗粒、旧钉孔）、`woodCanvas`（木纹），尺寸和镜头在 `layout`（`notePx` 决定一张便利贴在屏幕上多大）。 |
| 交互 | `pointerdown` / `pointermove` / `endPointer`：`pendingBoard`→新贴或起风，`pendingNote`→改字、`move` 挪动或 `peel` 掀角，`held` 是捡起掉下来的。新贴在 `createAt`，写字在 `beginEdit`、`commitEdit`、`positionInput`。 |
| 风的白色痕迹 | `spawnStreak`、`updateFx`（2D 叠层画布 `#fx`）。 |
| 声音 | `sfx`：`wind`、`flap`、`peel`、`pat`、`whoosh`、`scribble`。 |
| 一块板最多几张 | `MAX_NOTES`（桌面 14，窄屏 8）。 |

## 三个可直接交给 AI 的改造提示词

1. **换成团队留言墙。**「请改造我上传的 index.html：把 SAMPLE_NOTES 的 7 张示例改成团队留言（例如『周会改到 3 点』『咖啡机修好啦』『欢迎新同事小林』等，保留 text 里用空格断行的写法），并给 PALETTE 增加第五种颜色『橘子橙』：paper '#ffc27a'、back '#f0a95a'、ink '#4a2508'，至少让一张示例用上它。stick 保持 0.2~0.92 之间高低错开。不改物理参数和交互，不引入新依赖，importmap 保持原样。改完请告诉我：窄屏下显示的是哪 4 张，新颜色的背面在掀角时是否正常。」
2. **风更猛，胶更差。**「请改造我上传的 index.html：把 BIG_GUST_PEAK 从 12 调到 15，bigGust 持续时间从 3.4 秒延长到 5 秒（同步改 updateWind 里包络的 2.3 / 1.1 两个时间点），把 GLUE_PER_STICK 从 13 降到 11，让起风按钮能吹下大部分便利贴，但 stick 0.9 以上的仍然有机会留在板上。保留 updateGlue 先掀一角再整张脱落的逻辑和 SWIPE_MAX 不变。不引入新依赖；改完请在桌面和 375px 手机宽度各试一次起风，告诉我各吹下来几张、地上那一堆是否仍落在底部木托上。」
3. **软木板换成黑板。**「请改造我上传的 index.html：把 corkCanvas 改成墨绿色黑板纹理（底色约 '#1f3b30'，加淡淡的粉笔擦痕和白色粉尘颗粒，四边无缝平铺），bumpScale 调小到 0.6；木框 woodCanvas 保持不变；页面背景 --wall / --wall2 改成更暗的灰绿，深浅两套配色都要改。便利贴、风场和物理都不要动，不加载图片文件、不引入新依赖。改完请确认便利贴的投影在黑板上仍然看得见，风的白色痕迹不会和粉尘混在一起看不清。」

## 踩过的坑

- 每张便利贴是一张 `GRID × GRID` 的 Verlet 粒子网格，`PlaneGeometry` 的顶点顺序和粒子下标一一对应（第 0 行是顶边）。改网格或换几何体时要保持这个对应，否则点哪里掀哪里会错位，`pickNote` 也是靠 uv 反推粒子下标的。
- 风团是叠加的，划一下会沿路径生成好几团，叠起来会远超上限，所以 `windAt` 里先把划出来的风裁到 `SWIPE_MAX`，再加上大风。去掉这一步，随便划一下所有便利贴都会被吹光。
- 飘落时如果给每个粒子加方向相反的抖动力太大，纸会揉成一团而不是翻飞；`simNote` 里飘落分支的扰动力会随 `airT` 衰减，落地后才能静下来，否则 `nt.still` 永远攒不够，便利贴一直停在「飘落」状态。
- 展厅里是 `sandbox="allow-scripts"` 的 iframe：没有剪贴板、弹窗和存储权限，本作品也没有用到它们。写字用的是叠在便利贴上的 `textarea`，中文输入法上屏前按回车不会提交（判断了 `isComposing`）。
- 声音默认关闭；`AudioContext` 只在点「音效」时才创建，浏览器不支持时会提示「这个浏览器放不了声音」，不会报错。
- 浏览器没有 WebGL 时，页面会显示一句提示而不是白屏；改 `renderer` 的创建方式时保留那段 `try / catch`。
