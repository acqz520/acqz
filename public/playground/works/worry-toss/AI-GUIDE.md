# 烦恼纸团 · Worry Toss 改造指南

## 离线怎么玩

先把 ZIP 解压到普通文件夹，再双击 `index.html`，用浏览器打开。页面需要联网：three.js 和 cannon-es 通过 importmap 从 jsdelivr CDN 加载，断网时会一直停在「正在铺开一张纸……」，10 秒后提示需要联网。如果浏览器对本地文件的 ES 模块有限制，在文件夹里起一个本地静态服务（例如 `python3 -m http.server`）再打开即可。手写字体 Ma Shan Zheng 和标题字体 ZCOOL KuaiLe 来自 Google Fonts，断网会回退到系统楷体，不影响玩。木纹、纸纹、铁丝网纹理都是 canvas 现画的，音效是 Web Audio 合成的，没有任何图片或音频文件。

一张纸飘落到书桌上。点纸（或点「写下烦恼」）写下让你烦的事，回车确认；按住纸不放就会一点点揉皱，松手停在半皱，继续按住直到揉成一团（点一下「揉掉」会自动揉完）。揉成团后拖住它朝纸篓一甩，按甩的方向和速度飞出抛物线；投中会有「烦恼 -1」、纸屑和纸篓晃动，右上角计数加一；没投中纸团留在桌上，可以捡起来再扔，或点「帮我扔」自动投。点「再写一张」，新的纸飘下来。音效默认关，右上角可以打开。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 每一步的提示语 | `HINTS`（按状态写：`blank`、`written`、`half`、`ball`、`scored`、`missed` 等）；按钮文字在 HTML 里的 `#write`、`#crumple`、`#edit`、`#toss`、`#again`，以及 `setState` 里换字的几行。 |
| 纸上印好的字 | `PAPER_HEAD`（抬头）、`PAPER_FOOT`（右下角小字）；日期和逐字手写排版在 `Sheet` 的 `paint` 方法里，横线位置是 `lineY`，纸底纹理是 `paperBase`。 |
| 投中后的反馈 | `celebrate`：浮字 `"烦恼 -1"`、计数、`burstConfetti`（纸屑数量 `CONF_N`）、`kickBin`（纸篓晃动）、`Sfx.score`；浮字样式是 CSS 的 `.float`；计数存在 localStorage 的 `worry-toss-count`。 |
| 揉皱的手感和样子 | `CRUMPLE_RATE`（按住时每秒进度）、`AUTO_CRUMPLE_RATE`（点按钮自动揉）；形状在 `Sheet` 的 `precompute`（纸团的凹凸、折痕噪声）和 `deform`（从平纸到纸团的插值、边缘先收拢）；纸团半径 `BALL_R`。 |
| 甩出去的手感 | `THROW_GAIN`（甩的速度换算成距离）、`THROW_ANGLE`（出手角度）、`GRAVITY`；瞄准辅助在 `releaseCarry` 里（`ang < .22` 和 `.35` 两个阈值）；弧线公式是 `ballistic`；「帮我扔」在 `autoToss` 和主循环的 `auto` 分支，里面有 18% 的失手概率。 |
| 纸篓位置和大小 | `BIN`、`BIN_H`、`BIN_RT`、`BIN_RB`；画面用 `binVis`，碰撞体是 `binBody`（一圈斜放的薄盒子）；纸篓里最多留几个纸团是 `MAX_IN_BIN`。 |
| 书桌、马克杯、铅笔 | 木纹 `woodTexture`、墙 `wallTex`、铁丝网 `wireTexture`；马克杯位置 `MUG`、`MUG_R`、`MUG_H`；铅笔在 `pencil` 那一段。 |
| 灯光和氛围 | `HemisphereLight`、主光 `key`、补光 `fill`、角落台灯 `lamp`；`renderer.toneMappingExposure`、`scene.fog`。 |
| 镜头 | `fitCamera`：会自动保证 `FIT` 里的点（纸的四角、纸篓）都在画面里，并避开上下的按钮区；俯视角度是 `CAM_DIR`，对准的位置是 `LOOK`，视角大小是 `camera.fov`。 |
| 音效 | `Sfx`：`crinkle`（揉纸沙沙声）、`crunch`、`whoosh`、`clank`（撞纸篓）、`thud`、`score`、`swish`（新纸飘落）。 |

## 三个可直接交给 AI 的改造提示词

1. **改成许愿纸团。**「请改造我上传的 index.html：把主题从扔烦恼改成投愿望。PAPER_HEAD 改成『今年想实现的愿望：』，PAPER_FOOT 改成『写下来，投出去。』；HINTS 里的文案全部改成投愿望的语气；celebrate 里的浮字从『烦恼 -1』改成『愿望 +1』，右上角计数改成『已投出 N 个愿望』；把纸篓的铁丝颜色改成深蓝、黄铜边改成银色。保留写字 → 揉皱 → 甩出去 → 判定投中的完整流程和物理参数，不引入新依赖，importmap 保持原样。改完请告诉我：投中和没投中时的提示是否都换了，计数是否还能正常累加。」
2. **纸篓挪远，加连中计数。**「请改造我上传的 index.html：把 BIN 的 z 从 -3.0 改到 -4.2，让投篮更难；在 releaseCarry 的瞄准辅助里把角度阈值 .22 改成 .12、距离阈值 .35 改成 .2。在右上角计数下面加一个『连中 N』的小标签：celebrate 时加一，进入 missed 状态时清零，「帮我扔」投中的不算连中。保留 fitCamera 自动取景（确认纸篓仍在画面里、不被按钮挡住）和 375px 手机上的布局；不引入新依赖。改完请说明连中在什么情况下清零，并检查手机竖屏上纸和纸篓都能看全。」
3. **换成深夜台灯氛围。**「请改造我上传的 index.html：把书桌改成深夜只开一盏台灯的感觉。HemisphereLight 强度降到 .25，主光 key 改成偏冷的月光色、强度降到 1.2，角落的 lamp 改成暖黄色、强度加到 45 并挪到纸的左上方，让纸和纸篓有明显的明暗对比；woodTexture 里的木头颜色整体压暗一些，scene.background 和 scene.fog 改成更深的颜色。保留软阴影和纸团的折痕明暗，不改物理和流程，不引入新依赖。改完请确认纸上的手写字依然看得清。」

## 踩过的坑

- 揉皱不是每帧算噪声：每张纸在 `precompute` 里一次性算好「平纸位置、纸团位置、折痕高度」，`deform` 只做插值，所以按住揉时手机也不卡。纸用 `flatShading`，折痕的明暗来自面片法线，不用每帧 `computeVertexNormals`。
- 纸团的物理体是一个球，画面上的皱纸只是跟着球走。改 `BALL_R` 时纸团的大小和碰撞半径一起变；改纸的尺寸 `PAPER_W` / `PAPER_H` 后记得同步调整 `FIT` 里纸的四角。
- 纸篓是空心的，cannon-es 没有现成的空心圆柱，所以用 22 块斜放的薄盒子拼一圈（`binBody`）。投中判定不靠碰撞事件，而是在主循环里看纸团是否在纸篓内半径 `binInnerR` 以内、并且低于篓口。
- 展厅里是没有 `allow-forms` 的沙盒 iframe：表单的 `submit` 事件根本不会触发，所以「写好了」按钮直接绑 click，回车在 textarea 的 keydown 里处理。localStorage 读写都包了 try/catch，在沙盒里计数只在本次打开期间有效。
- 拖动纸团时 move / up 挂在 window 上，不用 `setPointerCapture`，手指划到按钮上松手也能正常出手。半皱的纸会变小，按在它附近 90px 内也算按到。
- 纸背面不应该有字：`paperMaterial` 用 `onBeforeCompile` 在背面改成素色纸，换纸的纹理时不要删掉这段。
- 用 Playwright 在 iframe 里自测时，页面视口要比 iframe 高一点；视口和 iframe 一样高时，iframe 底部那一条点不进去（展厅里其他作品也一样，是测试环境的问题，不是页面 bug）。
