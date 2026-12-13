# 把 tools/.bundle.js 内联进 src/index.html 的模板，写出 index.html（开头带改造说明注释 tools/header.html）
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
tpl = (root / 'src/index.html').read_text()
js = (root / 'tools/.bundle.js').read_text().replace('</script', '<\\/script')
header = (root / 'tools/header.html').read_text().strip()
entry = '<script type="module" src="./app.js"></script>'
assert entry in tpl, 'entry script tag not found'
tpl = tpl.replace(entry, '<script type="module">\n' + js + '\n</script>')
tpl = re.sub(r'^<!doctype html>\s*', '', tpl, flags=re.I)
(root / 'index.html').write_text('<!doctype html>\n' + header + '\n' + tpl)
print('index.html', round(len(tpl) / 1024), 'KB')
