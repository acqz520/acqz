#!/usr/bin/env python3
"""在浏览器里拖着给展厅作品排序。

    python3 scripts/arrange.py            # 起一个只在本机能访问的小服务，并打开排序页
    python3 scripts/arrange.py --no-open  # 不自动打开浏览器，自己访问打印出来的地址

排序页上拖动卡片（或用卡片上的 ↑ ↓ 按钮、键盘 Alt+↑/↓）调整顺序：
- 「保存」：写 order.txt，并重写展厅首页（index.html）的作品架和魔改区；
- 「保存并发布」：保存后再把 order.txt 和 index.html 提交并推送到 main，Cloudflare Pages 自动上线。
只用标准库。还没做完（work.json 不完整）或还没封面的作品会列在页面底部，不参与上架。
"""
import argparse
import html
import json
import subprocess
import sys
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

ROOT = build.ROOT
REPO = ROOT.parent.parent   # 个人站仓库根目录（public/playground 的上两级）


def shelf():
    """可上架的作品（按 order.txt 排好）和不能上架的原因。"""
    works, skipped = build.load_works(strict=False)
    tracked = set(subprocess.run(["git", "-C", str(REPO), "ls-files", "--", str((ROOT / "works").relative_to(REPO))],
                                 capture_output=True, text=True).stdout.split())
    ready = []
    for w in works:
        if not (build.ASSETS / f'{w["slug"]}.webp').exists():
            skipped.append(f'works/{w["slug"]}：还没有封面（跑 scripts/build.py --covers）')
        elif str((ROOT / "works" / w["slug"] / "index.html").relative_to(REPO)) not in tracked:
            skipped.append(f'works/{w["slug"]}：还没提交进仓库，发布了线上也打不开')
        else:
            ready.append(w)
    return ready, skipped


def save(order, publish):
    ready, _ = shelf()
    by = {w["slug"]: w for w in ready}
    if sorted(order) != sorted(by):
        return {"ok": False, "msg": "作品列表和磁盘上的对不上（可能刚有作品增减），刷新页面再排一次"}
    # order.txt 里保留不能上架的作品的位置信息：它们排到最后，做好后自动接在后面
    rest = [s for s in build.read_order() if s not in by]
    build.write_order(order + rest)
    works = build.apply_order([by[s] for s in order])
    build.write_index(works)
    msg = f"已保存：{len(works)} 件作品，001 是「{works[0]['title']}」"
    if not publish:
        return {"ok": True, "msg": msg + "。本地 index.html 和 order.txt 已更新，还没发布"}
    paths = [str(build.ORDER.relative_to(REPO)), str(build.INDEX.relative_to(REPO))]
    git = lambda *a: subprocess.run(["git", "-C", str(REPO), *a], capture_output=True, text=True)
    if not git("status", "--porcelain", "--", *paths).stdout.strip():
        return {"ok": True, "msg": msg + "。顺序和线上一样，没有需要发布的改动"}
    steps = [("add", "--", *paths), ("commit", "-m", "playground: 调整作品顺序", "--", *paths), ("push", "origin", "HEAD:main")]
    for step in steps:
        r = git(*step)
        if r.returncode != 0:
            return {"ok": False, "msg": f"已保存，但 git {step[0]} 失败：{(r.stderr or r.stdout).strip()[:400]}"}
    return {"ok": True, "msg": msg + "。已提交并推送，Cloudflare Pages 一两分钟后上线"}


PAGE = """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>展厅排序</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 32 32%22%3E%3Crect x=%224%22 y=%226%22 width=%2224%22 height=%225%22 rx=%222%22 fill=%22%23f55706%22/%3E%3Crect x=%224%22 y=%2214%22 width=%2224%22 height=%225%22 rx=%222%22 fill=%22%23161616%22/%3E%3Crect x=%224%22 y=%2222%22 width=%2224%22 height=%225%22 rx=%222%22 fill=%22%23161616%22/%3E%3C/svg%3E">
<style>
:root{--paper:#f5f4f1;--ink:#161616;--ink-2:#77746f;--line:#dcd8d0;--accent:#f55706;--ok:#1f7a4d;--bad:#c0392b}
@media (prefers-color-scheme:dark){:root{--paper:#141414;--ink:#f1efe9;--ink-2:#9b978f;--line:#2e2c29}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:500 15px/1.5 -apple-system,"PingFang SC",system-ui,sans-serif}
header{position:sticky;top:0;z-index:5;background:var(--paper);border-bottom:1.5px solid var(--line);padding:18px 32px;display:flex;align-items:center;gap:16px;flex-wrap:wrap}
h1{font-size:22px;margin:0 auto 0 0;letter-spacing:.01em}
h1 small{font-size:13px;color:var(--ink-2);font-weight:600;margin-left:10px}
button{font:inherit;cursor:pointer}
.btn{height:40px;border-radius:999px;border:2px solid var(--ink);background:transparent;color:var(--ink);padding:0 18px;font-weight:800}
.btn.primary{background:var(--ink);color:var(--paper)}
.btn:disabled{opacity:.35;cursor:default}
#status{flex-basis:100%;min-height:20px;font-size:13px;color:var(--ink-2)}
#status.ok{color:var(--ok)}#status.bad{color:var(--bad)}
main{padding:28px 32px 60px;max-width:1280px;margin:auto}
.hint{color:var(--ink-2);font-size:13px;margin:0 0 20px}
#grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:20px}
.card{position:relative;background:var(--paper);border:1.5px solid var(--line);border-radius:14px;overflow:hidden;touch-action:none;user-select:none;cursor:grab;transition:box-shadow .2s,border-color .2s}
.card:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.card.moved{border-color:var(--accent)}
.card.dragging{cursor:grabbing;z-index:10;box-shadow:0 18px 40px rgba(0,0,0,.22);transition:none}
.card img{display:block;width:100%;aspect-ratio:3/2;object-fit:cover;pointer-events:none;background:var(--line)}
.meta{display:flex;align-items:center;gap:10px;padding:10px 12px}
.no{font:800 13px/1 ui-monospace,Menlo,monospace;color:var(--accent);min-width:30px}
.title{font-weight:800;flex:1;min-width:0;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.was{position:absolute;left:10px;top:10px;font:800 11px/1 ui-monospace,Menlo,monospace;background:var(--accent);color:#fff;border-radius:999px;padding:5px 8px}
.arrows{display:flex;gap:4px}
.arrows button{width:28px;height:28px;border-radius:8px;border:1.5px solid var(--line);background:transparent;color:var(--ink);font-weight:800;line-height:1}
.arrows button:hover{border-color:var(--ink)}
.slot{border:2px dashed var(--accent);border-radius:14px;background:transparent}
#skipped{margin-top:36px;color:var(--ink-2);font-size:13px}
#skipped li{margin:4px 0}
</style></head><body>
<header>
  <h1>展厅排序<small>拖动卡片调整先后，编号按位置自动生成</small></h1>
  <button class="btn" id="reset" type="button" disabled>撤销改动</button>
  <button class="btn" id="save" type="button" disabled>保存</button>
  <button class="btn primary" id="publish" type="button">保存并发布</button>
  <div id="status" role="status"></div>
</header>
<main>
  <p class="hint">拖动卡片，或点卡片上的 ↑ ↓；选中卡片后按 Alt+↑/↓ 也能移动。橙色边框表示位置变了。「保存」只改本地文件，「保存并发布」会提交 order.txt 和 index.html 并推送上线。</p>
  <ol id="grid"></ol>
  <div id="skipped"></div>
</main>
<script>
const DATA = __DATA__;
const grid = document.getElementById("grid"), status = document.getElementById("status");
let saved = DATA.works.map(w => w.slug), order = saved.slice();
const bySlug = Object.fromEntries(DATA.works.map(w => [w.slug, w]));
const esc = s => s.replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

function render(focusSlug) {
  grid.innerHTML = order.map((s, i) => {
    const w = bySlug[s], was = saved.indexOf(s);
    return `<li class="card${was !== i ? " moved" : ""}" data-slug="${s}" tabindex="0" aria-label="${esc(w.title)}，第 ${i + 1} 位">
      <img src="assets/${s}.webp" alt="">${was !== i ? `<span class="was">原 ${String(was + 1).padStart(3, "0")}</span>` : ""}
      <div class="meta"><span class="no">${String(i + 1).padStart(3, "0")}</span><span class="title">${esc(w.title)}</span>
      <span class="arrows"><button type="button" data-move="-1" aria-label="往前移">↑</button><button type="button" data-move="1" aria-label="往后移">↓</button></span></div></li>`;
  }).join("");
  const dirty = order.join() !== saved.join();
  document.getElementById("save").disabled = !dirty;
  document.getElementById("reset").disabled = !dirty;
  if (focusSlug) grid.querySelector(`[data-slug="${focusSlug}"]`)?.focus();
}
function move(slug, d) {
  const i = order.indexOf(slug), j = Math.max(0, Math.min(order.length - 1, i + d));
  if (i === j) return;
  order.splice(i, 1); order.splice(j, 0, slug); render(slug); say("");
}
grid.addEventListener("click", e => { const b = e.target.closest("[data-move]"); if (b) move(b.closest(".card").dataset.slug, +b.dataset.move); });
grid.addEventListener("keydown", e => {
  const c = e.target.closest(".card"); if (!c || !e.altKey) return;
  if (e.key === "ArrowUp" || e.key === "ArrowLeft") { e.preventDefault(); move(c.dataset.slug, -1); }
  if (e.key === "ArrowDown" || e.key === "ArrowRight") { e.preventDefault(); move(c.dataset.slug, 1); }
});

/* 拖动：被拖的卡片跟着指针走，原位置留一个虚线空位；空位插到指针下方那张卡片的前或后 */
let drag = null;
grid.addEventListener("pointerdown", e => {
  const c = e.target.closest(".card"); if (!c || e.target.closest("button") || e.button !== 0) return;
  const r = c.getBoundingClientRect();
  drag = { c, slug: c.dataset.slug, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height, sx: e.clientX, sy: e.clientY, on: false };
  c.setPointerCapture(e.pointerId);
});
grid.addEventListener("pointermove", e => {
  if (!drag) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
    drag.on = true;
    drag.slot = document.createElement("li"); drag.slot.className = "slot";
    drag.slot.style.height = drag.h + "px";
    drag.c.after(drag.slot);
    Object.assign(drag.c.style, { position: "fixed", width: drag.w + "px", height: drag.h + "px", left: 0, top: 0 });
    drag.c.classList.add("dragging");
  }
  drag.c.style.transform = `translate(${e.clientX - drag.dx}px,${e.clientY - drag.dy}px) rotate(-1.5deg)`;
  const over = [...grid.children].find(el => el !== drag.c && el !== drag.slot && (() => {
    const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; })());
  if (over) {
    const r = over.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
    if (after ? over.nextElementSibling !== drag.slot : over.previousElementSibling !== drag.slot) over[after ? "after" : "before"](drag.slot);
  }
  if (e.clientY < 90) scrollBy(0, -12); else if (e.clientY > innerHeight - 50) scrollBy(0, 12);
});
const drop = () => {
  if (!drag) return;
  if (drag.on) {
    drag.slot.replaceWith(drag.c);
    order = [...grid.children].map(el => el.dataset.slug).filter(Boolean);
    render(drag.slug); say("");
  }
  drag = null;
};
grid.addEventListener("pointerup", drop);
grid.addEventListener("pointercancel", drop);

function say(msg, cls) { status.textContent = msg; status.className = cls || ""; }
document.getElementById("reset").onclick = () => { order = saved.slice(); render(); say("已撤销，回到上次保存的顺序"); };
async function send(publish) {
  document.querySelectorAll(".btn").forEach(b => b.disabled = true);
  say(publish ? "保存并发布中……" : "保存中……");
  try {
    const r = await fetch("save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order, publish }) });
    const j = await r.json();
    if (j.ok) saved = order.slice();
    say(j.msg, j.ok ? "ok" : "bad");
  } catch (err) { say("连不上排序服务：终端里的 arrange.py 是不是已经关了？", "bad"); }
  render(); document.getElementById("publish").disabled = false;
}
document.getElementById("save").onclick = () => send(false);
document.getElementById("publish").onclick = () => send(true);
if (DATA.skipped.length) document.getElementById("skipped").innerHTML =
  "<p>这些作品暂时不能上架，不参与排序：</p><ul>" + DATA.skipped.map(s => `<li>${esc(s)}</li>`).join("") + "</ul>";
render();
</script></body></html>
"""


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *args):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            ready, skipped = shelf()
            data = {"works": [{"slug": w["slug"], "title": w["title"]} for w in ready], "skipped": skipped}
            body = PAGE.replace("__DATA__", json.dumps(data, ensure_ascii=False).replace("</", "<\\/")).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self.path.startswith("/assets/"):
            super().do_GET()
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path != "/save" or self.headers.get("Origin") not in (None, f"http://127.0.0.1:{self.server.server_address[1]}"):
            return self.send_error(403)
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
            order = [str(s) for s in req["order"]]
        except (ValueError, KeyError, TypeError):
            return self.send_json({"ok": False, "msg": "请求格式不对"}, 400)
        try:
            self.send_json(save(order, bool(req.get("publish"))))
        except SystemExit as err:   # build 里的校验失败
            self.send_json({"ok": False, "msg": str(err)})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=0, help="端口，默认随便挑一个空闲的")
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    args = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    print(f"排序页：{url}\n排好后点「保存」或「保存并发布」，结束按 Ctrl+C。")
    if not args.no_open:
        threading.Timer(.3, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已关闭")


if __name__ == "__main__":
    main()
