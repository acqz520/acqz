# 字符雕塑 · ASCII Sculpture 改造指南

## 离线怎么玩

先把 ZIP 解压到普通文件夹，再双击 `index.html` 用浏览器打开。页面需要联网：three.js 通过 importmap 从 jsdelivr CDN 加载，断网时会停在「正在把字符装进雕刻台…」，9 秒后提示加载失败。如果浏览器对本地文件的 ES 模块有限制，在文件夹里起一个本地静态服务（例如 `python3 -m http.server`）再打开即可。Google Fonts（JetBrains Mono、标题用的 Noto Serif SC）断网会回退系统字体，不影响玩。需要支持 WebGL 2 的浏览器，不支持时页面会给出提示。

开场时字符从四散的状态聚拢成一个甜甜圈。按住画面拖动旋转，松手会带着惯性继续转，停手一会儿物体会左右轻轻摆；滚轮或双指缩放；指针在画面上的位置就是光源方向。右侧可以换物体（或按 1–5）、换字符墨水（经典 ASCII / 方块 / 汉字笔画 / 自定义一句话）、换配色和格子粗细；关掉「轮廓字符」能看到单纯按亮度挑字的样子，对比一下边缘。满意了点「定格」：画面暂停，导出可选中的纯文本，可以复制，也可以存成 PNG；点「继续雕刻」或按 Esc 回去接着玩。音效默认关闭，右上角「音效」打开。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 物体列表和名字 | `OBJECTS`：每项是 `name`、`en`（标题栏文件名用）和 `make`。造型函数是 `makeDonut`、`makeKnot`、`makeGift`、`makeRobot`、`makeZi`，都只用 three 自带几何体拼。物体会被自动居中并缩放到同样大小，不用自己算尺寸。 |
| 物体各部分的深浅 | `mat(tone, opt)`：`tone` 是这一部分的固有亮度（0~1），比如礼物盒丝带 1、盒身 0.5；`opt.clip` 是甜甜圈糖霜的波浪裁切，`opt.double` 画双面。 |
| 字符集 | `CHARSETS`：`ramp` 是平面用的浓淡字（第一个必须是空白，其余会被 `inkOf` 实测墨量后自动排序），`edges` 依次是 `| - / \ _` 五个方向的轮廓字；`cjk: true` 时格子变成正方形。顺序在 `SET_ORDER`，自定义的默认句子是 `DEFAULT_SENTENCE`。 |
| 配色 | `PALETTES`：`bg`、`ink`（平面字色）、`edge`（轮廓字色）、`dim`（暗处字压暗多少，1 表示不压）、`scan`（扫描线）、`vig`（暗角）、`invert`（浅底深字时设 true，亮处用稀疏字）、`normal`（按法线上色）；`css` 里是整页跟着变的颜色变量。顺序在 `PAL_ORDER`。 |
| 格子粗细和性能 | `DENSITY`（`h` 桌面、`hNarrow` 窄屏的格子高度，CSS 像素）、`MAX_CELLS`（格子总数上限）；子像素采样数和像素比上限在 `layout`。 |
| 轮廓灵敏度 | `EDGE_THR`（越小轮廓字越多）、`EDGE_COH`（越大越只在干净的直边上放方向字）；边缘方向的计算在 `CELL_FRAG` 的结构张量那一段，`FA` / `FB` 里的系数决定深度、法线、覆盖率、部件深浅各占多大权重。 |
| 明暗手感 | `SCENE_FRAG` 里的漫反射、高光（指数 48）和轮廓光；`uGamma` 在 `applyPalette` 里按配色设置。法线彩色的上色在 `SCREEN_FRAG` 的 `atan(nn.y, nn.x)` 一段。 |
| 打散再重组的过渡 | `switchObject`（换物体：先 `tweenScatter(1, .42 …)` 打散，再 `tweenScatter(0, .9 …)` 聚拢）、`flash`（换字符集和配色时的小打散）；打散的位移和乱码在 `CELL_FRAG` 开头的 `uScatter` 分支。 |
| 镜头和手感 | `FILL`（开场物体占画面的比例，桌面 0.74、窄屏 0.86）、`fitDist`（按开场姿态的顶点算镜头距离）、`EDGE_FILL`（拉到最近时最多占多少，保证不出画）、`ZOOM_OUT`（最远是开场距离的几倍）；每个物体的开场姿态写在各自 make 函数末尾的 `g.rotation`。拖动灵敏度是 `pointermove` 里的 `k = 0.0075`，惯性衰减是 `tick` 里的 `Math.exp(-dt * 2.2)`，空闲时左右轻摆的幅度和速度是 `SWAY`、`SWAY_SPEED`。 |
| 定格导出 | `freeze`、`exportText`（读回每格的字形编号拼成文本）、`fitText`（文本框字号自适应）、`copyText`、`snapshotCanvas`（PNG 的边距和底部署名）。 |
| 音效 | `sfx`：`tick`、`scatter`、`assemble`、`shutter`，都由 `blip` / `noise` 用 Web Audio 现合成。 |

## 三个可直接交给 AI 的改造提示词

1. **加一个马克杯。**「请改造我上传的 index.html：仿照 makeGift 写一个 makeMug，用 LatheGeometry 车出杯身（杯口略外翻、杯底加一圈厚边），再用半个 TorusGeometry 做把手，杯身 tone 0.7、把手 tone 0.9；把它作为第 6 项加进 OBJECTS，name 写「马克杯」、en 写 'MUG'。保留 mat、switchObject 的打散过渡和自动缩放，不要改 CELL_FRAG。不引入新依赖，importmap 保持原样。改完请告诉我：按数字键 6 能不能切到它，杯口和把手的轮廓是不是出现了 / \ | - 方向字。」
2. **新配色「蓝图」。**「请改造我上传的 index.html：在 PALETTES 里加一套 blueprint，name 写「蓝图」，bg '#0d2a5c'、ink '#cfe3ff'、edge '#ffffff'，dim 0.45、scan 0、vig 0.35、invert false、normal false，css 里的整页颜色配成深蓝底白线的工程图风格；把它加到 PAL_ORDER 末尾，并把 .swatches 改成能放下 5 个色块（窄屏时换行）。不要改其他配色。不引入新依赖；改完请检查色块按钮、整页主题和定格导出的 PNG 背景都变成了蓝图配色。」
3. **盲文点阵墨水。**「请改造我上传的 index.html：在 CHARSETS 里加一个 braille 字符集，name 写「点阵」、sample 写 '⠃⠿⣿'，ramp 用 '⠀⠁⠃⠇⠏⠟⠿⡿⣿'（第一个是盲文空白），edges 用 ['⡇', '⠒', '⡠', '⢄', '⣀']，cjk 设 false；加进 SET_ORDER。保留 inkOf 的自动排序和 exportText 的导出逻辑。不引入新依赖；改完请检查格子没有错位，导出的文本里空白处是盲文空白而不是问号，复制出去对齐正常。」

## 踩过的坑

- 整个画面是三遍渲染：先把场景渲到两张离屏图（`uMode=0` 出明暗，`uMode=1` 出法线和深度），再用 `CELL_FRAG` 每格算一个字形编号，最后 `SCREEN_FRAG` 按编号查字形图集上屏。导出文本读的是第二遍的结果，所以屏幕上看到什么，导出的就是什么；改选字规则只改 `CELL_FRAG`，不要在 JS 里另写一套。
- 字形图集是按「屏幕上一个格子有多少设备像素」现画的，采样也是像素对像素，所以字才锐利。改格子大小、像素比之后要重新调用 `layout`，它会顺带重建图集。
- three 的 `Vector2` uniform 按 float 上传，着色器里需要 ivec2 的地方是先声明成 vec2、再用 `#define` 转成 ivec2，别直接写 `uniform ivec2`。
- 颜色管理关掉了（`THREE.ColorManagement.enabled = false`），配色里的十六进制值原样进着色器；打开的话所有颜色都会变暗。
- 展厅的试玩窗口是 `sandbox="allow-scripts"`：不能下载、不能写剪贴板。`copyText` 写不进去时会全选文本框并提示手动复制，「存成图片」在 iframe 里只把 PNG 显示出来让人右键另存，单独打开页面时才真的下载。`localStorage` 的读写都包在 `store` 里，失败就忽略。
- 换物体途中又点了别的物体，会记在 `pendingObj` 里，等这次重组完再接着换；新加流程时记得在结束回调里把 `S.busy` 设回 false，否则后面的切换都会被吞掉。
- 空闲时只左右轻摆、不整圈自转：甜甜圈这类扁平物体绕竖轴转到侧面时会变成一块板，认不出来。新加物体时把 `g.rotation` 调到一眼能认出的角度，`SWAY` 别调太大。
- 轮廓只在物体内侧的子像素上记边缘能量（`CELL_FRAG` 里的 `float w = l.a`），所以剪影是单线；去掉这个权重，外沿会变成两格宽。
- JetBrains Mono 带连字，`==`、`|-` 会被画成一个符号，导出的文本框里已经用 `font-variant-ligatures:none` 关掉了；在别的地方显示导出文本时也要关。
