#!/bin/sh
# 把 src/ 里的 ES 模块打成单文件 index.html（three 仍从 CDN 按 importmap 加载）。
# 试玩弹窗是沙盒 iframe、ZIP 解压后是 file://，都加载不了分开的模块文件，所以发布的是打包后的单文件。
# 用法：在本目录跑 sh tools/bundle.sh（需要 npx，会临时下载 esbuild）
set -e
cd "$(dirname "$0")/.."
npx -y esbuild@0.25.0 src/scene.js --bundle --format=esm --external:three --alias:papercraft=./src --target=es2022 --charset=utf8 --legal-comments=none --outfile=tools/.bundle.js --log-level=warning
python3 tools/inline.py
rm -f tools/.bundle.js
