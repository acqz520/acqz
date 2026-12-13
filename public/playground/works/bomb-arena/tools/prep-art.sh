#!/bin/bash
# 把 Kenney 的 CC0 素材包挑选、缩小、压成 webp，放进 art/。
# 素材包从 OpenGameArt 下载（kenney.nl 本身挡 curl）：
#   https://opengameart.org/content/sokoban-100-tiles        → kenney_sokobanPack.zip
#   https://opengameart.org/content/smoke-particle-assets    → smokeParticleAssets.zip
#   https://opengameart.org/content/particle-pack-80-sprites → kenney_particlePack.zip
# 用法：tools/prep-art.sh <解压目录，里面是上面三个包同名的文件夹>
set -euo pipefail
SRC="$1"; HERE="$(cd "$(dirname "$0")/.." && pwd)"; OUT="$HERE/art"; TMP="$(mktemp -d)"
mkdir -p "$OUT"; rm -f "$OUT"/*.webp
put() { # put <源文件> <输出名> <最大边> [质量]
  sips -Z "$3" "$1" --out "$TMP/x.png" >/dev/null
  cwebp -quiet -q "${4:-82}" -alpha_q 90 "$TMP/x.png" -o "$OUT/$2.webp"
}
SOK="$SRC/kenney_sokobanPack/PNG/Default size"
put "$SOK/Blocks/block_02.png" wall 64 90
put "$SOK/Blocks/block_06.png" rim 64 90
put "$SOK/Blocks/block_01.png" doom 64 90
put "$SOK/Crates/crate_02.png" crate 64 90
put "$SOK/Crates/crate_32.png" crate2 64 90
put "$SOK/Ground/ground_05.png" grass 64 88
put "$SOK/Ground/ground_06.png" stone 64 88
SMK="$SRC/smokeParticleAssets/PNG"
for i in 0 1 2 3 4 5 6 7 8; do put "$SMK/Explosion/explosion0$i.png" "boom$i" 128 78; done
for i in 0 2 4 6 8; do put "$SMK/Flash/flash0$i.png" "flash$i" 128 78; done
for i in 00 04 08 12 16; do put "$SMK/Black smoke/blackSmoke$i.png" "smoke$i" 112 72; done
for i in 0 3 6; do put "$SMK/White puff/whitePuff0$i.png" "puff$i" 64 72; done
PP="$SRC/kenney_particlePack/PNG" # 白图黑底，运行时按亮度转成透明度再上色
for n in circle_02 circle_05 light_01 star_04 star_07 scorch_01 scorch_02 dirt_01 flame_04 muzzle_01 trace_01 spark_05; do put "$PP/$n.png" "p_$n" 128 80; done
rm -rf "$TMP"
du -ch "$OUT"/*.webp | tail -1
