# 把 tools/.bundle.js 内联进 src/index.html 的模板，写出 index.html（开头带改造说明注释 tools/header.html）
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
tpl = (root / 'src/index.html').read_text()
js = (root / 'tools/.bundle.js').read_text().replace('</script', '<\\/script')
header = (root / 'tools/header.html').read_text().strip()
tpl = re.sub(r',\s*"papercraft/": "\./"', '', tpl)          # the alias is resolved by the bundler
tpl = tpl.replace('<script type="module" src="./scene.js"></script>', '<script type="module">\n' + js + '\n</script>')
assert '<script type="module">' in tpl, 'entry script tag not found'
tpl = re.sub(r'^<!doctype html>\s*', '', tpl, flags=re.I)
(root / 'index.html').write_text('<!doctype html>\n' + header + '\n' + tpl)
print('index.html', round(len(tpl) / 1024), 'KB')
