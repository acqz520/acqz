# 好玩代码铺 · Code & Play

一个可以在线试玩、下载源码，再交给 AI 改造的静态作品展厅。线上地址 <https://acqz.pages.dev/playground/>，是个人站 `acqz520/acqz` 的 `public/playground/` 目录，push 到 main 后 Cloudflare Pages 自动部署。

## 本地预览

双击这个目录下的 `index.html` 可浏览展厅。为保证试玩弹窗、下载和剪贴板权限行为与上线一致，建议用本机 HTTP 服务：

```sh
python3 -m http.server 8797 --bind 127.0.0.1   # 在本目录运行
```

打开 <http://127.0.0.1:8797/>。无需安装前端依赖，也不需要 API Key。

## 添加作品

1. 新建 `works/<slug>/`，放 `index.html` 和运行需要的资源（插画放子目录，用相对路径）。`index.html` 紧跟 `<!doctype html>` 写一段「改造说明」注释，照现有作品的格式：用到的依赖、改哪里（文件里真实存在的名字）、别改坏的几条。访客通常只把这个文件交给 AI，所以要点都写在这里。不要放凭据；页面里用到 `localStorage` 要包 try/catch（试玩 iframe 是 `sandbox="allow-scripts"`，读写会抛错）。不要有指向 `../` 的返回链接。
2. 同目录写 `work.json`：`slug`（和目录名一致）、`title`、`titleEn`、`summary`、`tags`（≤3 个，写作品特点）、`prompts`（正好 3 条 `{label, text}`，展厅魔改区直接展示）。照现有作品抄格式。改编自别人、授权不明的作品加 `"source": false` 和 `credit`（卡片上的署名），`prompts` 写 `[]`：只能在线玩，不出源码包，也不进魔改区。
3. 新作品会自动排到展厅最后。运行 `python3 scripts/build.py --covers`：给新作品拍封面（需要本机 Chrome 和 `cwebp`；最好让 node 能找到 Playwright，比如 `NODE_PATH=<装了 playwright 的 node_modules>`，这样会按真实时间等开场动画播完再截，开场动画长的在 `work.json` 里加 `coverWait` 毫秒数，封面想拍某个特定画面的加 `coverQuery`（拼在作品网址后面的查询串，如 `"?scene=4&at=7.4&clean"`）；找不到 Playwright 会退回 Chrome 命令行截图，WebGL 页面常截在动画半途），重写首页作品架和魔改区（`<!-- WORKS -->`、`<!-- REMIX -->` 标记之间，别手改），重新打所有 zip。只改了说明或代码时跑 `python3 scripts/build.py`；想重拍封面加 `--force`。
4. 可选：放一段短片 `assets/<slug>.mp4`（竖屏 1080×1920、H.264、`-movflags +faststart`，尽量压到 16MB 以内），build 时卡片上会多一个「看短片」，桌面在试玩弹窗里播，手机直接打开 mp4。做法见仓库根目录的 `video/README.md`：作品 `tools/render.cjs` 逐帧渲染素材，`video/` 里的 Remotion 工程剪辑、配乐。
5. 在个人站根目录跑 `npm run build && npx astro preview`，打开 <http://127.0.0.1:4321/playground/> 试一遍；再下载 ZIP、解压、双击打开 `index.html`。注意 Claude 桌面版内置浏览器会拦截沙盒 iframe（`ERR_BLOCKED_BY_CLIENT`），试玩弹窗要在真实 Chrome 里验。
6. 页面里不要出现公司或第三方品牌（Shoplazza、Shopify、BFCM 等）。

## 调整顺序

展厅的先后顺序和卡片上的编号（001、002…）都由 `order.txt` 决定：一行一个作品目录名，从上到下排。两种改法：

- **拖着排**：`python3 scripts/arrange.py`，会打开一个本机排序页，拖动卡片（或点 ↑ ↓、Alt+方向键），点「保存」只改本地的 `order.txt` 和 `index.html`；点「保存并发布」会再把这两个文件提交、推送到 main，Cloudflare Pages 一两分钟后上线。还没封面或还没提交进仓库的作品不会出现在排序页里。
- **直接改文件**：调整 `order.txt` 里的行，再跑 `python3 scripts/build.py`。

作品的网址按目录名，不随编号变。

