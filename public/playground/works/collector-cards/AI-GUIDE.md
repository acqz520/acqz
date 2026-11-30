# 商家收藏卡 · Collector Cards 改造指南

## 离线怎么玩

先把 ZIP 解压到普通文件夹（`art/` 插画文件夹要和 `index.html` 放在一起），再双击 `index.html`，用浏览器打开。倾斜效果需要联网加载 vanilla-tilt（jsdelivr CDN）；断网时卡片仍能显示、大卡仍能换角色，但没有 3D 倾斜和眩光。Google Fonts 断网会回退系统字体，不影响玩。

把鼠标移到卡片上，或按住拖动，看卡片倾斜和反光；左边的大卡每 3.2 秒自动换一个角色（鼠标停在大卡上时暂停），也可以点下方的 Champion / Rocket / Sniper 按钮切换。系统开了「减少动态效果」时，倾斜和翻面会被关掉。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 标题和说明文字 | `<h1>`、`header p`；颜色变量在 `:root` 里（`--bg`、`--ink`、`--frame`、`--plate`），暗色在 `prefers-color-scheme` 和 `data-theme="dark"` 两处。 |
| 大卡的店铺名和三个角色 | `HERO`（`name`、`initials`、`roles` 数组）；每个角色的 `role`、`rar`、`cls`、`pal`、`art`、`stats`。切换逻辑在 `show` 和 `restart`（`3200` 是自动切换毫秒数）。 |
| 右边四张小卡 | `GRID` 数组，字段同上；渲染在 `GRID.forEach` 那一行，卡片由 `paint` 生成。 |
| 配色 | `PAL`：每组 `[主色, 深色, 高光, 最外圈]`，对应 CSS 里的 `--a1`~`--a4`；`pal` 字段填 `PAL` 的键名。 |
| 稀有度和反光强度 | `rar` 是卡面标签，`cls` 决定效果：`"gold"` 是金属卡框、`"holo"` 是彩虹 foil、空字符串是普通卡。强度在 CSS 的 `.card.holo{--foil-max:.42}` 和 `.card.gold{--foil-max:.3}`；彩虹条纹在 `.foil` 的 `repeating-linear-gradient`。 |
| 倾斜手感 | `bindTilt` 里 `VanillaTilt.init` 的参数：`max`（倾斜角度）、`speed`、`perspective`、`scale`、`glare`、`"max-glare"`。 |
| 插画与没有插画时的备用图 | 卡片数据的 `art` 字段指向 `art/` 下的图片；不写 `art` 就退回渐变背景 + `ICONS` 里的贴纸图标（`iconSVG`、`.rays`、`sparks`、`.spark`）。 |
| 卡面版式和页脚 | `paint` 里的模板字符串；`.who`、`.role`、`.name`（斜切名字）、`.stats`（数据栏）、`.badge`（头像徽章）、`.foot`（页脚，现在是 `Code & Play · 2026`，页脚图标是 `brand` 变量）。 |

## 三个可直接交给 AI 的改造提示词

1. **改成咖啡店排行榜。**「请改造我上传的 index.html：把 HERO 的 name 改成 'Bean Lab'、initials 改成 'BL'，三个 roles 的 role 分别改为 'Roaster'、'Barista'、'Regular'，stats 换成杯数、复购率、连续营业天数三类数字；GRID 里四张卡也改成咖啡店名字和对应数据。保留 art 字段不动，保留 PAL 配色、倾斜、全息反光和大卡 3.2 秒自动换角色。不要引入新依赖，不要改 vanilla-tilt 的引用。改完请告诉我：大卡名字是否仍在一行内放得下，三个按钮切换是否正常。」
2. **新增钻石稀有度。**「请改造我上传的 index.html：在现有 gold / holo / 普通三档之外新增一档 'diamond'：CSS 里仿照 `.card.gold` 和 `.card.holo` 写 `.card.diamond .frame`（冰蓝到银白渐变，随 --px 移动高光）和 `.card.diamond{--foil-max:.5}`，`.badge` 也加一条对应底色；再把 GRID 里 Kite Outdoor 那张卡的 cls 改成 'diamond'、rar 改成 'DIAMOND'。保留 `paint`、`bindTilt` 和 `--px/--py` 的写法，不要整体替换卡片的 innerHTML。不引入新依赖；改完用鼠标移动检查这张卡的卡框高光是否跟着指针走。」
3. **加深浅色切换。**「请改造我上传的 index.html：在页面右上角加一个主题切换按钮，点击时切换 `<html>` 的 data-theme 为 'light' 或 'dark'，并把选择记在 localStorage（读写都要 try/catch）。颜色只通过 `:root` 里的 CSS 变量改，不要改卡片内部的配色；保留对 `prefers-color-scheme` 的默认跟随。不引入新依赖；改完分别在两种主题下检查标题、角色按钮和卡片是否都看得清。」

## 踩过的坑

- vanilla-tilt 要等 `DOMContentLoaded` 后再 `VanillaTilt.init`：内联 `<script>` 会忽略 `defer`，直接调用时库还没加载。改初始化时机前先看 `addEventListener("DOMContentLoaded"` 那一行。
- 大卡换角色只能替换 `.frame`（`paint` 里的 `outerHTML` 做法），不要整体替换卡片的 innerHTML，否则 vanilla-tilt 插进去的眩光层 `.js-tilt-glare` 会丢。
- 彩虹 foil 的强度（`--foil-max`）调过 0.42 会把画面洗白；所有尺寸都用 `cqw`，卡片多大都等比缩放，新增元素请沿用 `cqw`，不要写 px。
- 想换插画：用 960×1280 的竖图放进 `art/`，人物放在上三分之二，下三分之一留给名字和数据栏。
