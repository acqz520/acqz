#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C TZ=UTC

if [[ $# != 1 || ! $1 =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  printf '用法：%s <作品-slug>（小写字母和数字，以连字符分隔）\n' "$0" >&2
  exit 2
fi
slug=$1
root=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
work="$root/works/$slug"
if [[ ! -d "$work" || -L "$work" ]]; then
  printf '找不到作品目录：works/%s\n' "$slug" >&2
  exit 1
fi
for entry in index.html; do
  if [[ ! -f "$work/$entry" || -L "$work/$entry" ]]; then
    printf '作品缺少普通文件：works/%s/%s\n' "$slug" "$entry" >&2
    exit 1
  fi
done

mkdir -p "$root/downloads"
tmp=$(mktemp -d "$root/downloads/.package-work.XXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
cd -- "$work"
# 保留作品自己的相对路径，跳过隐藏文件、系统杂项和符号链接。
find . -mindepth 1 \( -name '.*' -o -name '__MACOSX' -o -name 'Thumbs.db' \
  -o -name 'desktop.ini' -o -name '*~' -o -name 'work.json' \) -prune -o -type f -print0 | sort -z > "$tmp/files"
# 作品自己 .gitignore 掉的文件（比如炸弹擂台的 results/）也不打进包。
if git -C "$work" rev-parse --git-dir >/dev/null 2>&1; then
  git -C "$work" check-ignore -z --stdin < "$tmp/files" > "$tmp/ignored" || true
  python3 - "$tmp/files" "$tmp/ignored" <<'PY'
import sys
files = [f for f in open(sys.argv[1], 'rb').read().split(b'\0') if f]
ignored = set(open(sys.argv[2], 'rb').read().split(b'\0'))
keep = [f for f in files if f not in ignored]
open(sys.argv[1], 'wb').write(b''.join(f + b'\0' for f in keep))
PY
fi
files=()
while IFS= read -r -d '' file; do files+=("$file"); done < "$tmp/files"
zip -q -X "$tmp/$slug.zip" "${files[@]}"
mv -f -- "$tmp/$slug.zip" "$root/downloads/$slug.zip"
printf '已生成 downloads/%s.zip\n' "$slug"
