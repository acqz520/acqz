# 把冬夜点亮 · Winter Wonder 改造指南

## 离线怎么玩

先把 ZIP 解压到普通文件夹，再双击 `index.html`，用浏览器打开。页面、样式、Canvas 动画和铃声都在这一个文件里；断网也能玩，不需要装依赖或启动服务器。解压后的 `index.html` 和网站演示是同一份文件；相同浏览器、窗口大小和系统设置下，界面和交互一致。

试试点亮圣诞树、切换「琥珀 / 极光 / 绯红」，或拖动树旋转。用键盘时可以先按 Tab 聚焦画布，再按左右方向键。音乐默认关闭，点「音乐」才会播放；「暂停」则控制动画。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 贺卡标题、祝福语和排版 | `<title>`、`.headline`、`.desc`；颜色变量和响应式布局在 `<style>` 里。 |
| 灯色、松枝和夜空 | 脚本里的 `themes` 定义三套配色；按钮的名字和色点在标有 `data-palette` 的 HTML 里。 |
| 树形、灯带圈数和雪 | `radius` 及 `needles` / `boughs` 管树形，`ribbons` 生成螺旋灯带（`5.18` 是圈数），`snow` 和 `bokeh` 管雪量和飘落。 |
| 树顶星和点亮特效 | `topper` 画星星，`ignite` 创建爆发粒子，`fireworks` 绘制粒子。 |
| 铃声和播放速度 | `melody` 是 MIDI 音符序列，`bell` 合成铃声；搜索 `setInterval(playNote` 找到播放节拍。 |

## 三个可直接交给 AI 的改造提示词

1. **改成冰蓝跨年贺卡。**「请在这份 `index.html` 里把标题改成 ‘Hello, New Year!’，祝福语改为『愿新的一年，每一步都踩在星光上』。将默认‘琥珀’主题换成冰蓝配银白，同步改 `themes[0]`、按钮名字与色点，保留另外两种主题及原有交互。不要引入外部资源；改完告诉我如何验证默认配色和主题切换。」
2. **让雪慢一点、灯带密一点。**「请将 `snow` 的粒子数从 136 增加到 180，并将 `bokeh` 里的下落速度减半；将灯带从约 5.18 圈改到 7 圈。只修改相关参数；保留拖动、暂停及系统‘减少动态效果’行为，确保手机窄屏上还能操作。」
3. **换成慢节奏的八音盒。**「把 `melody` 换成你原创的 12 个 MIDI 音符，速度调慢约三成，保留 `bell` 的合成方式。音乐必须默认为关闭，只在点击‘音乐’后播放，再点能关闭；不加载音频文件、不加依赖。请列出修改位置和试听步骤。」

## 原项目视觉参考

原项目 README 标注了螺旋光带的三份视觉参考：[Procedural Christmas Tree](https://github.com/Veba-n/procedural-christmas-tree)、[Memory Tree](https://github.com/dlwaterloo/Memory_Tree)、[Interactive Xmas Tree](https://github.com/HairuFan/interactive-xmas-tree)。本作品的 Canvas、页面排版和 Web Audio 铃声均为独立实现；离线运行不需要访问这些链接。
