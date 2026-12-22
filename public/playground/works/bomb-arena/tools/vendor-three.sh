#!/bin/sh
# 重新生成 src/vendor/three.min.js：three.js 加上用到的几个扩展，压成一个 ES 模块。
# 用法：sh tools/vendor-three.sh [three 版本，默认 0.187.0]
set -e
cd "$(dirname "$0")/.."
V=${1:-0.187.0}
OUT=$PWD/src/vendor
TMP=$(mktemp -d)
cd "$TMP"
npm pack "three@$V" --silent >/dev/null
mkdir -p node_modules && tar xzf three-*.tgz && mv package node_modules/three
cat > entry.js <<'JS'
export * from 'three';
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
export { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
export { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
export { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
export { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
JS
npx -y esbuild@0.25.0 entry.js --bundle --format=esm --minify --target=es2022 --legal-comments=none \
  --banner:js="// three.js r${V#0.}（MIT License，© 2010-2026 three.js authors）+ GLTFLoader / SkeletonUtils / RoomEnvironment / 后期处理，由 tools/vendor-three.sh 生成" \
  --outfile="$OUT/three.min.js" --log-level=warning
cp node_modules/three/LICENSE "$OUT/THREE-LICENSE.txt"
rm -rf "$TMP"
ls -la "$OUT"
