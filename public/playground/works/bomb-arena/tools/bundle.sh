#!/bin/sh
# 把 src/ 里的 ES 模块打成单文件 index.html。
# 试玩弹窗是沙盒 iframe、ZIP 解压后是 file://，都加载不了分开的模块文件，所以发布的是打包后的单文件。
# 用法：在本目录跑 sh tools/bundle.sh（需要 node 和 npx，会临时下载 esbuild）
set -e
cd "$(dirname "$0")/.."
node tools/gen-builtin.mjs
node tools/gen-art.mjs
node tools/gen-models.mjs
npx -y esbuild@0.25.0 src/app.js --bundle --format=esm --target=es2022 --charset=utf8 --legal-comments=none --minify-syntax --minify-whitespace --outfile=tools/.bundle.js --log-level=warning
python3 tools/inline.py
rm -f tools/.bundle.js
