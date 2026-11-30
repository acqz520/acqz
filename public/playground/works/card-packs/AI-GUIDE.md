# 开卡包 · Card Packs 改造指南

## 离线怎么玩

先把 ZIP 解压到普通文件夹（`art/` 插画文件夹要和 `index.html` 放在一起），再双击 `index.html`，用浏览器打开。倾斜眩光需要联网加载 vanilla-tilt（jsdelivr CDN）；断网时撕包、发牌、翻牌、音效都照常，只是翻开后的卡片没有 3D 倾斜。Google Fonts 断网会回退系统字体，不影响玩。

按住卡包顶部，沿虚线从左往右拖：拖过一半松手会自动撕完，不到一半会弹回去；也可以直接点「撕开卡包」。5 张卡发出来后逐张点击翻开，稀有以上的卡会先抖动蓄力。右上角「音效」按钮可以静音（音效是现场合成的，不加载音频文件）。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 标题和说明文字 | `<h1>`、`header p`、`#hint`；颜色变量在 `:root`。 |
| 卡池（谁会被抽到） | `POOL` 数组，每项有 `ini`、`name`、`role`、`pal`、`art`、`stats`；配色键名在 `PAL`，插画在 `art/`。每包随机取 5 张，在 `buildSlots` 里。 |
| 稀有度概率、蓄力时间、颜色 | `RAR`：`w` 是概率（%），`charge` 是蓄力秒数，`glow` 是光色，`big` 为 true 的走全屏特写，`title`/`text` 是横幅文字和渐变。抽取在 `roll`，每包最后一张保底稀有，在 `buildSlots` 里的 `roll("rare")`。 |
| 卡包外观和文案 | `skin` 模板字符串（`.tearhere`、`.emblem`、`.title` 的 LUCKY DROP、`.chip`、`.meta`）；卡包尺寸和配色看 CSS 的 `.pack`、`.skin`、`.pack-top`、`.pack-body`。 |
| 撕包手感 | `pointermove` 里的 `drag.w * .85`（拖多远算撕满）和 `pointerup` 里的 `p > .55`（过半自动撕完）；撕开动画在 `async function tear`。 |
| 发牌排版 | `layout` 函数：宽度 640px 以上一排 5 张，窄屏 3+2 两排，卡片尺寸、间距、倾角都在这里。 |
| 翻牌流程和特写 | `flip`、`doFlip`、`bigReveal`；所有翻牌通过 `chain` 串行；`ring`、`quake`、`flash` 是冲击波、震屏和金光。 |
| 音效 | `SND` 对象（`tear`、`charge`、`common`、`rare`、`holo`、`gold` 等，全部 Web Audio 合成）；静音状态存在 localStorage 的 `pack-sound`，按钮是 `#mute`。 |

## 三个可直接交给 AI 的改造提示词

1. **把卡池换成宠物图鉴。**「请改造我上传的 index.html：把 POOL 里的 7 条卡牌数据改成宠物角色（name、role、stats 换成体重、年龄、亲人指数之类，ini 换成对应缩写），art 和 pal 保持原样。再把卡包 skin 里的 LUCKY DROP 改成 'PET PACK'，.meta 改成 'SEASON 1 · 5 CARDS'。保留撕包、发牌、蓄力、翻牌的全部流程，不要改 RAR 和 chain。不引入新依赖；改完请告诉我怎么验证撕包后 5 张卡都能翻开。」
2. **金卡概率加倍。**「请改造我上传的 index.html：把 RAR 里 gold 的 w 从 5 改成 15，common 的 w 从 55 改成 45，让四档加起来仍是 100；把 gold 的 charge 从 1.7 改到 2.4。保留每包最后一张保底稀有以上、越稀有越靠后翻的逻辑（buildSlots 里的 roll 和排序），不要改 chain 串行翻牌。不引入新依赖；改完请说明如何连续开几包验证金卡出现的频率变高了，并确认蓄力期间可以正常点击其他卡。」
3. **加全部翻开按钮。**「请改造我上传的 index.html：在 `.controls` 里的「再开一包」旁边加一个次要按钮「全部翻开」，只在发牌后（state 为 'dealt'）可点：按顺序对每张没翻开的牌调用 flip(s)，复用 cta 点击里 dealt 分支的串行做法（chain 加 wait），不要让两张特写同时播放。保留 `.pack.torn` 的 pointer-events:none 和 ctaLock 的 0.6 秒防连点。不引入新依赖；改完请用真实鼠标点击验证，不要只用 JS 的 click()。」

## 踩过的坑

- `.pack.torn` 必须保留 `pointer-events:none`：撕开后包身只是变透明并往下飞，元素还在，不设的话会盖住下方按钮，导致「再开一包」点了没反应。
- 所有翻牌都要走 `chain` 串行；特写期间的暗场 `.fxstage .dim` 用 `pointer-events:auto` 挡住点穿；`ctaLock` 让「再开一包」后 0.6 秒内不响应按钮，防止双击直接撕开新包。
- 不要把 `container-type` 设在用了 `cqw` 的元素自己身上，否则它自己的 `cqw` 会退回视口单位，圆角变成胶囊形；容器要设在外层的 `.slot` 上，翻牌的 3D 透视也要写在 `.slot` 的 `perspective` 上。
- 验证交互要用真实鼠标点击或拖动；JS 的 `el.click()` 会绕过遮挡层，上面的问题就是这样漏掉的。
