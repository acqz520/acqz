#!/usr/bin/env python3
"""根据 works/*/work.json 生成展厅：作品架、魔改提示词数据、源码包，可选重拍封面。
作品的先后顺序和编号（001、002…）由 order.txt 决定，一行一个 slug；新作品不在里面时自动排到最后。
想拖着排：python3 scripts/arrange.py

    python3 scripts/build.py            # 重写 index.html 里的作品架和提示词，重新打所有 zip
    python3 scripts/build.py --covers   # 另外给缺封面的作品截图（需要本机装了 Chrome 和 cwebp）
    python3 scripts/build.py --covers --force   # 所有封面都重拍

只用标准库。index.html 里 <!-- WORKS:START --> … <!-- WORKS:END --> 和
<!-- REMIX:START --> … <!-- REMIX:END --> 之间的内容每次都会被覆盖，别手改。
"""
import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKS = ROOT / "works"
ASSETS = ROOT / "assets"
INDEX = ROOT / "index.html"
ORDER = ROOT / "order.txt"
ORDER_HEAD = ("# 展厅作品顺序：一行一个作品目录名（slug），从上到下就是 001、002…\n"
              "# 可以直接改这个文件再跑 scripts/build.py，或者用 scripts/arrange.py 拖着排。\n")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
COVER_SIZE = (1200, 800)
REQUIRED = ("slug", "title", "titleEn", "summary", "tags", "prompts")
SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
e = partial(html.escape, quote=True)


def check_work(f):
    """读一件作品的 work.json，返回 (作品, None) 或 (None, 哪里不对)。"""
    try:
        w = json.loads(f.read_text(encoding="utf-8"))
    except ValueError as err:
        return None, f"{f}: 不是合法 JSON（{err}）"
    missing = [k for k in REQUIRED if k not in w]
    if missing:
        return None, f"{f}: 缺字段 {missing}"
    if w["slug"] != f.parent.name or not SLUG.match(w["slug"]):
        return None, f"{f}: slug 必须和目录名一致，且只用小写字母、数字和连字符"
    if w.get("source", True) and (len(w["prompts"]) != 3 or not all(p.get("label") and p.get("text") for p in w["prompts"])):
        return None, f"{f}: prompts 要正好 3 条，每条有 label 和 text"
    page = f.parent / "index.html"
    if not page.is_file():
        return None, f"{f.parent}: 缺 index.html"
    if "<!--\n  改造说明：" not in page.read_text(encoding="utf-8")[:200]:
        return None, f"{page}: 开头缺「改造说明」注释（<!doctype html> 之后），写法照现有作品"
    return w, None


def read_order():
    if not ORDER.exists():
        return []
    return [x.strip() for x in ORDER.read_text(encoding="utf-8").splitlines() if x.strip() and not x.lstrip().startswith("#")]


def write_order(slugs):
    ORDER.write_text(ORDER_HEAD + "".join(s + "\n" for s in slugs), encoding="utf-8")


def apply_order(works):
    """按 order.txt 排序并编号；不在 order.txt 里的（新作品）排到最后，按目录名。编号 no 只由顺序决定。"""
    rank = {s: i for i, s in enumerate(read_order())}
    works = sorted(works, key=lambda w: (rank.get(w["slug"], len(rank)), w["slug"]))
    for i, w in enumerate(works, 1):
        w["no"] = i
    return works


def load_works(strict=True):
    """strict=False 时跳过不完整的作品（比如还在做的），返回 (作品, 跳过的原因)。"""
    works, skipped = [], []
    for f in sorted(WORKS.glob("*/work.json")):
        w, err = check_work(f)
        if err and strict:
            sys.exit(err)
        if err:
            skipped.append(err)
        else:
            works.append(w)
    works = apply_order(works)
    return works if strict else (works, skipped)


def card(w):
    s, t = w["slug"], e(w["title"])
    href = f"works/{s}/index.html"
    tags = "".join(f"<li>{e(x)}</li>" for x in w["tags"])
    # work.json 里 "source": false 的作品（改编自别人、授权不明）只能在线玩：不给源码包，也不进魔改区
    source = w.get("source", True)
    note = "解压后双击 <code>index.html</code>" if source else e(w.get("credit", "只供在线试玩"))
    download = f'<a class="button primary" href="downloads/{s}.zip" download="{s}.zip">下载源码包 <svg><use href="#down"/></svg></a>' if source else ""
    remix = f'<a class="text-link" href="#remix" data-remix="{s}">魔改点子 <svg><use href="#arrow"/></svg></a>' if source else ""
    # 有短片（assets/<slug>.mp4，用仓库根目录 video/ 的 Remotion 工程剪出来的）就多一个「看短片」，桌面上在试玩弹窗里播，手机上直接打开 mp4
    clip = (f'<a class="text-link" href="assets/{s}.mp4" data-video="{t}">看短片 <svg><use href="#film"/></svg></a>'
            if (ASSETS / f"{s}.mp4").exists() else "")
    return (
        f'    <article class="work-card" id="work-{s}">\n'
        f'      <a class="work-thumb" href="{href}" data-play="{t}" aria-label="在线试玩{t}">'
        f'<img src="assets/{s}.webp" width="{COVER_SIZE[0]}" height="{COVER_SIZE[1]}" alt="" loading="lazy"><span aria-hidden="true">▶</span></a>\n'
        f'      <div class="work-info"><p class="mono catalog">{w["no"]:03d} / {e(w["titleEn"])}</p><h3>{t}</h3><p>{e(w["summary"])}</p>'
        f'<ul class="tags" aria-label="作品信息">{tags}</ul></div>\n'
        f'      <div class="work-actions"><a class="button plain" href="{href}" data-play="{t}">在线试玩 <svg><use href="#up-right"/></svg></a>'
        f'{download}'
        f'<div class="work-foot"><span class="foot-links">{remix}{clip}</span><small>{note}</small></div></div>\n'
        f'    </article>\n'
    )


def remix_block(works):
    works = [w for w in works if w.get("source", True)]
    first = works[0]
    items = "".join(
        f'<li role="option" id="pick-{w["slug"]}" data-slug="{w["slug"]}" aria-selected="{str(w is first).lower()}">'
        f'<img src="assets/{w["slug"]}.webp" alt="" width="48" height="32" loading="lazy">'
        f'<span class="mono">{w["no"]:03d}</span><span class="pick-name">{e(w["title"])}</span>'
        f'<svg class="pick-check"><use href="#check"/></svg></li>'
        for w in works
    )
    buttons = "".join(
        f'<button type="button" data-prompt="{i}" aria-pressed="{str(i == 0).lower()}"><span>0{i + 1}</span> {e(p["label"])}</button>'
        for i, p in enumerate(first["prompts"])
    )
    data = {w["slug"]: {"no": w["no"], "title": w["title"], "prompts": w["prompts"]} for w in works}
    blob = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    return (
        '      <div class="remix-side"><span class="mono" id="remix-work-label">WORK / 先选一件作品</span>'
        '<div class="picker">'
        '<button type="button" class="picker-button" id="remix-work" data-slug="' + first["slug"] + '" '
        'aria-haspopup="listbox" aria-expanded="false" aria-controls="remix-work-list" aria-labelledby="remix-work-label remix-work">'
        f'<span class="mono" id="remix-work-no">{first["no"]:03d}</span><strong id="remix-work-name">{e(first["title"])}</strong>'
        '<svg><use href="#chevron"/></svg></button>'
        f'<ul class="picker-list" id="remix-work-list" role="listbox" tabindex="-1" aria-labelledby="remix-work-label" hidden>{items}</ul>'
        '</div>'
        '<span class="mono">REMIX / 再选一个起点</span>'
        f'<div class="prompts" id="prompt-options" role="group" aria-label="选择魔改方向">{buttons}</div></div>\n'
        '      <div class="prompt-panel"><label class="mono" for="prompt-text">PROMPT / 可直接复制的改造指令</label>'
        f'<textarea id="prompt-text" rows="5" readonly>{e(first["prompts"][0]["text"])}</textarea>'
        '<div class="prompt-actions"><button class="button dark" id="copy-prompt" type="button">复制提示词 <svg><use href="#copy"/></svg></button>'
        '<a class="text-link" id="remix-download" href="downloads/' + first["slug"] + '.zip" download>下载这件的源码包 <svg><use href="#down"/></svg></a>'
        '<span id="copy-status" role="status"></span></div></div>\n'
        f'      <script type="application/json" id="works-data">{blob}</script>\n'
    )


def replace_between(text, name, body):
    pat = re.compile(rf"(<!-- {name}:START -->\n).*?(\s*<!-- {name}:END -->)", re.S)
    if not pat.search(text):
        sys.exit(f"index.html 里找不到 <!-- {name}:START --> / <!-- {name}:END --> 标记")
    return pat.sub(lambda m: m.group(1) + body.rstrip("\n") + m.group(2), text, count=1)


def write_index(works):
    text = INDEX.read_text(encoding="utf-8")
    text = replace_between(text, "WORKS", "".join(card(w) for w in works))
    text = replace_between(text, "REMIX", remix_block(works))
    text = re.sub(r'(<b class="count">)\d+(</b>)', rf"\g<1>{len(works)}\g<2>", text)
    INDEX.write_text(text, encoding="utf-8")


def package(works):
    for w in works:
        if not w.get("source", True):
            continue
        subprocess.run(["sh", str(ROOT / "scripts/package-work.sh"), w["slug"]], check=True)


def covers(works, force):
    todo = [w for w in works if force or not (ASSETS / f'{w["slug"]}.webp').exists()]
    if not todo:
        print("封面都在，跳过（--force 可重拍）")
        return
    for tool in (CHROME, shutil.which("cwebp")):
        if not tool or not os.path.exists(tool):
            sys.exit("拍封面需要 Google Chrome 和 cwebp（brew install webp）")
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    srv = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]
    use_playwright = subprocess.run(["node", "-e", "require('playwright')"], capture_output=True).returncode == 0
    if not use_playwright:
        print("找不到 Playwright（可设 NODE_PATH 指向装了它的 node_modules），改用 Chrome 命令行截图；"
              "WebGL 页面的开场动画可能来不及播完")
    with tempfile.TemporaryDirectory() as tmp:
        shots = []
        for w in todo:
            png = Path(tmp) / f'{w["slug"]}.png'
            # 作品可在 work.json 里用 coverQuery（如 "?scene=3&clean"）指定封面拍哪个画面。
            url = f'http://127.0.0.1:{port}/works/{w["slug"]}/index.html{w.get("coverQuery", "")}'
            if use_playwright:
                # 真实时间等开场动画播完；作品可在 work.json 里用 coverWait（毫秒）调等待时长。
                shots.append({"url": url, "out": str(png), "wait": int(w.get("coverWait", 5000))})
            else:
                subprocess.run([
                    CHROME, "--headless=new", "--use-angle=metal", "--hide-scrollbars", "--mute-audio",
                    f"--user-data-dir={tmp}/profile", f"--window-size={COVER_SIZE[0]},{COVER_SIZE[1]}",
                    "--virtual-time-budget=6000", f"--screenshot={png}", url,
                ], check=True, capture_output=True, timeout=120)
        if shots:
            script = (
                "const {chromium}=require('playwright');(async()=>{"
                "const b=await chromium.launch({channel:'chrome',args:['--use-angle=metal','--mute-audio']});"
                f"const p=await b.newPage({{viewport:{{width:{COVER_SIZE[0]},height:{COVER_SIZE[1]}}}}});"
                "for(const s of JSON.parse(process.argv[1])){await p.goto(s.url,{waitUntil:'networkidle'});"
                "await p.waitForTimeout(s.wait);await p.screenshot({path:s.out});}"
                "await b.close();})().catch(e=>{console.error(e);process.exit(1)});"
            )
            subprocess.run(["node", "-e", script, json.dumps(shots)], check=True, timeout=60 + 15 * len(shots))
        for w in todo:
            png = Path(tmp) / f'{w["slug"]}.png'
            subprocess.run(["cwebp", "-quiet", "-q", "82", str(png), "-o", str(ASSETS / f'{w["slug"]}.webp')], check=True)
            print(f'封面 assets/{w["slug"]}.webp')
    srv.shutdown()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--covers", action="store_true", help="给缺封面的作品截图")
    ap.add_argument("--force", action="store_true", help="和 --covers 一起用：所有封面重拍")
    args = ap.parse_args()
    works = load_works()
    if args.covers:
        covers(works, args.force)
    missing = [w["slug"] for w in works if not (ASSETS / f'{w["slug"]}.webp').exists()]
    if missing:
        sys.exit(f"这些作品还没有封面：{missing}（跑 --covers）")
    write_index(works)
    write_order([w["slug"] for w in works])
    package(works)
    print(f"完成：{len(works)} 件作品，顺序见 order.txt")


if __name__ == "__main__":
    main()
