# 小羊牧场 · Sheep Farm 改造指南

## 离线怎么玩

这个作品需要联网：three.js（three@0.160.0）通过 `<script type="importmap">` 从 jsDelivr CDN 加载，所以解压后双击 `index.html` 也得有网络才能看到 3D 牧场，断网只会得到空白页。Google Fonts 字体断网会回退系统字体，不影响玩。想完全离线的话，可以把 three.module.js 下载到同一文件夹，再把 importmap 里的地址改成相对路径。

点一只羊选中它，下方面板里选「发呆 / 吃草 / 散步 / 蹦跶」；选中后点草地，它会走过去。拖动画面转视角，滚轮缩放；右上角「全体蹦跶」「再来一只」。没有声音。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 羊的名字和数量 | `NAMES` 数组；初始数量在 `for (let i = 0; i < 7; i++)` 那一行，上限由 `NAMES.length` 决定。 |
| 羊的外形（羊毛、头、腿、颜色） | `makeSheep` 函数，以及 `wool`、`dark`、`pink` 等材质。 |
| 每种状态的行为 | `update` 函数；`setState` 切换状态；速度、跳跃高度里的 `.75`、`3.4` 等数值。 |
| 岛、树、栅栏、云 | `R`（岛半径）、`island`、`tree`、`clouds`。 |
| 天空、光照、阴影 | `<style>` 里 `body` 的渐变；脚本里的 `HemisphereLight`、`sun`。 |
| 面板和按钮文案 | `STATE_ZH`、`#acts` 里的按钮、`paintPanel`。 |
| 相机和操作手感 | `yaw`、`pitch`、`dist`；`wheel` 和 `pointermove` 监听器。 |
| 控制台调试 | `window.__farm` 暴露了 `sheep`、`camera`、`THREE`。 |

## 三个可直接交给 AI 的改造提示词

1. **给牧场加只小狗。**「请改造我上传的 index.html：在 `makeSheep` 旁边新增一个 `makeDog` 函数，用 `SphereGeometry` 和 `CylinderGeometry` 拼一只小狗，加入 `sheep` 数组，状态机沿用 `update`，名字放进 `NAMES`。保留点选、`acts` 面板的四个动作、点草地走过去和 `separate` 互相避让。继续使用现有 importmap 里的 three@0.160.0，不要引入新依赖。改完请告诉我怎么在页面里验证小狗能被选中。」
2. **增加一个「睡觉」动作。**「请改造我上传的 index.html：在 `STATE_ZH` 和 `acts` 的按钮里增加 `sleep` 状态：羊趴下（降低 `body.position.y`、收起 `legs`）、头低下，并让呼吸 `breathe` 更慢。`setState`、`paintPanel` 要跟着改，保留原有四个动作和选中光圈。不要引入新依赖。改完请告诉我怎么验证切换到睡觉再切回其他状态是否正常。」
3. **把牧场改成夜晚。**「请改造我上传的 index.html：把天空渐变、`HemisphereLight`、`sun` 的颜色改成夜晚的蓝紫色，给 `scene` 加一些小星星，并在 `rail` 旁边放几盏发光的小灯。不改 `update` 的行为逻辑，保留拖动、缩放和暗色模式的 CSS。不要引入新依赖，不加载外部图片。改完请告诉我怎么验证阴影和羊的颜色是否仍然清楚。」

## 踩过的坑

- three.js 从 CDN 加载，断网或网络被拦截时页面是空白的；先看控制台是否有加载失败的提示。
- 点选用射线检测，`pointerup` 里只在移动量小于 6 像素时才算点击，否则当作拖动转视角；改交互时别破坏这个判断。
- 新增一只羊时让它从 `y = 3` 掉下来，`update` 里的重力逻辑依赖 `s.y` 和 `s.vy`，新增的角色要有这两个字段。
