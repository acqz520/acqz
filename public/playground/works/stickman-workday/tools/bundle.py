# 把 src/index.html 里引用的本地脚本内联进去，开头加上改造说明（tools/header.html），写出单文件 index.html。
# 用法：在本目录跑 python3 tools/bundle.py
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'src'
tpl = (src / 'index.html').read_text()
def inline(m):
    js = (src / m.group(1)).read_text().replace('</script', '<\\/script')
    return f'<script>/* {m.group(1)} */\n{js}\n</script>'
tpl, n = re.subn(r'<script\s+src="(?!https?:)([^"]+)"\s*></script>', inline, tpl)
assert n == 2, f'expected 2 local scripts, got {n}'
tpl = re.sub(r'^<!doctype html>\s*', '', tpl, flags=re.I)
header = (root / 'tools/header.html').read_text().strip()
(root / 'index.html').write_text('<!doctype html>\n' + header + '\n' + tpl)
print('index.html', round(len(tpl) / 1024), 'KB')
