# 大促扭蛋机 · Gacha Machine 改造指南

## 离线怎么玩

先把 ZIP 解压到普通文件夹，再双击 `index.html`，用浏览器打开。页面需要联网：three.js 和 cannon-es 通过 importmap 从 jsdelivr CDN 加载，断网时只会看到「正在把扭蛋装进机器…」。如果浏览器对本地文件的 ES 模块有限制，在文件夹里起一个本地静态服务（例如 `python3 -m http.server`）再打开即可。Google Fonts 断网会回退系统字体，不影响玩。

点下方「扭一颗」，或直接点机器上的黄色旋钮；扭蛋滚进托盘后，点它或点「打开扭蛋」，扭蛋会飞到镜头前拧开，亮出奖品卡；再点「再来一次」。按住画面拖动可以绕机器转视角。

## 从哪里改

先备份 `index.html`，再用文本编辑器打开。下面的名字可以在文件里直接搜索。

| 想改什么 | 搜索这些位置 |
| --- | --- |
| 奖池、奖品文案和概率 | `RARITY`：每档的 `w`（概率 %，四档加起来要是 100）、`colors`（扭蛋颜色）、`prize`、`sub`、`bg`、`ink`；档位顺序在 `ORDER`，抽取在 `pickRarity`。顶部概率胶囊由 `#odds` 自动生成。 |
| 罐里一开始有几颗 | `START`（每档的初始数量）；补新蛋在 `#again` 的点击处理里。 |
| 机器配色 | `M` 材质表：`body`、`bodyDk`、`plate`、`chrome`、`yellow`、`glass`。 |
| 招牌字 | `sign` 画布里的 `LUCKY ✦ DROP`（`g.fillText`）。 |
| 机器尺寸和罩子大小 | 常量 `BASE_W`、`BASE_H`、`BASE_D`、`DOME_R`、`R_CAP`（扭蛋半径）、`KNOB_Y`、`CHUTE_Y`、`TRAY_Y`。 |
| 物理手感 | `new CANNON.World({ gravity … })`、`restitution`、`friction`；摇罐的冲量在 `frame` 里的 `agitate` 分支；罩子边界用 `keepInsideDome` 约束。 |
| 扭蛋造型 | `makeCapsule`（上半球、下半球、接缝，传说级的金属和自发光在这里）。 |
| 流程和动画 | `spin`、`dispense`、`open`、`showPrize`；时间都是 `tween(秒数, …)`，缓动有 `easeInOut`、`easeOut`、`bounce`；开蛋粒子是 `burst`。 |
| 奖品卡和兑换码 | `showPrize` 里的 `LUCKY-` 前缀；样式看 CSS 的 `.reveal`、`.prize`、`.tier`、`.code`。 |
| 视角和镜头 | `orbit`、`tilt`（初始角度）、`LOOK`、`camera` 的 fov；拖动和射线拾取在 `pointerdown` / `pointerup` 一段。 |

## 三个可直接交给 AI 的改造提示词

1. **换成会员福利奖池。**「请改造我上传的 index.html：把 RARITY 里四档的奖品改成会员福利：legend 'VIP 一年卡'、epic '免费升级配送'、rare '积分翻倍券'、common '满 50 减 5'，sub、bg、ink 配套改写；概率 w 保持 5/15/30/50 不变。保留 ORDER、pickRarity、START、spin → dispense → open → showPrize 的流程和 3D 交互，不要改物理参数。不引入新依赖，importmap 保持原样。改完请告诉我：概率胶囊是否同步更新，抽到每一档时奖品卡颜色是否正常。」
2. **多放几颗蛋，摇得更猛。**「请改造我上传的 index.html：把 START 改成 legend 3、epic 6、rare 10、common 18，并把 DOME_R 相应略微加大一点；把摇罐 agitate 的时长从 1.25 秒加到 1.8 秒，冲量略增。保留 keepInsideDome 约束和 R_CAP 不变。不引入新依赖；改完请检查扭蛋不会穿出玻璃罩，补新蛋后总数合理，并确认手机窄屏帧率仍然流畅，不流畅就把数量降回一半。」
3. **粉色机器换招牌。**「请改造我上传的 index.html：把 M.body 的颜色改成 '#ff6fa8'、M.bodyDk 改成 '#e0457f'，招牌 canvas 里的字改成 'LUCKY ✦ PINK'，对应填充色改成深一点的酒红；扭蛋和奖品卡的颜色保持不变。保留 RoundedBoxGeometry 的圆角和所有玻璃材质参数。不引入新依赖；改完请检查招牌字没有被裁切、机器在亮暗背景下都看得清。」

## 踩过的坑

- 玻璃罩是凹球面，cannon-es 没法直接做这种碰撞体，所以每帧物理计算后由 `keepInsideDome` 把越界的扭蛋推回球面并反弹法向速度。改罩子大小时要同步改 `DOME_R` 和 `INNER`，不要去给罩子加碰撞体。
- 状态条和按钮（`.hud`）放在画布下方，不要叠在画布上，否则会盖住出蛋口和托盘。
- 流程是 idle → spinning → dispensing → ready → opening → revealed，按钮和点击都靠 `state` 判断；加新步骤时记得每条分支都把 `state` 设回去，否则会卡死在「打开中…」。
- `RARITY` 的 `w` 加起来不是 100 时，`pickRarity` 会落回 `"common"`，概率胶囊显示的数字也会和实际不符。
