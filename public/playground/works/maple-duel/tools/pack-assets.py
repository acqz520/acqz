#!/usr/bin/env python3
"""把 assets/ 里的 glb 打进 assets/models.js（window.MODELS = {名字: base64}）。

为什么不直接 fetch glb：展厅的试玩窗口是 sandbox="allow-scripts"，页面的源是 null，
fetch 同站文件会被 CORS 拦下；下载包里双击 index.html（file://）也一样。
<script src> 不受这个限制，所以模型走脚本文件。

    python3 tools/pack-assets.py            # 只重新打包 models.js
    python3 tools/pack-assets.py --shrink   # 先把 glb 里的贴图缩小、转 jpg（只需在换新素材后跑一次）
"""
import base64, json, os, struct, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', 'assets')
MODELS = ['wizard', 'maples', 'knight', 'rogue', 'orc']
# 每张贴图：(最长边, 格式)；None 表示换成 1x1 占位并去掉引用
SHRINK = {
    'Wizard_Texture.png': (1024, 'jpeg'),
    'MapleTree_Bark.png': (512, 'jpeg'),
    'MapleTree_Bark_Normal.png': None,
    'MapleTree_Leaves.png': (512, 'png'),
}


def read_glb(path):
    b = open(path, 'rb').read()
    assert b[:4] == b'glTF'
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    bl = struct.unpack('<I', b[20 + jl:24 + jl])[0]
    return j, b[28 + jl:28 + jl + bl]


def write_glb(path, j, views):
    # views: 每个 bufferView 的新字节，按顺序重新排布（4 字节对齐）
    out = bytearray()
    for i, data in enumerate(views):
        while len(out) % 4: out.append(0)
        j['bufferViews'][i]['byteOffset'] = len(out)
        j['bufferViews'][i]['byteLength'] = len(data)
        out += data
    while len(out) % 4: out.append(0)
    j['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(path, 'wb') as f:
        f.write(b'glTF' + struct.pack('<II', 2, total))
        f.write(struct.pack('<I', len(js)) + b'JSON' + js)
        f.write(struct.pack('<I', len(out)) + b'BIN\x00' + bytes(out))


def shrink(path):
    j, binc = read_glb(path)
    views = [binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in j['bufferViews']]
    for ii, im in enumerate(j.get('images', [])):
        rule = SHRINK.get(im.get('name'), 'keep')
        if rule == 'keep': continue
        if rule is None:
            # 去掉引用这张图的贴图槽
            texs = [ti for ti, t in enumerate(j['textures']) if t['source'] == ii]
            for m in j['materials']:
                for k in ('normalTexture', 'occlusionTexture'):
                    if k in m and m[k]['index'] in texs: del m[k]
            views[im['bufferView']] = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==')
            im['mimeType'] = 'image/png'
            continue
        size, fmt = rule
        with tempfile.TemporaryDirectory() as td:
            src = os.path.join(td, 'in.png'); dst = os.path.join(td, 'out.' + ('jpg' if fmt == 'jpeg' else 'png'))
            open(src, 'wb').write(views[im['bufferView']])
            args = ['sips', '-Z', str(size), '-s', 'format', fmt]
            if fmt == 'jpeg': args += ['-s', 'formatOptions', '82']
            subprocess.run(args + [src, '--out', dst], check=True, capture_output=True)
            views[im['bufferView']] = open(dst, 'rb').read()
        im['mimeType'] = 'image/' + fmt
    write_glb(path, j, views)


def main():
    if '--shrink' in sys.argv:
        for n in MODELS:
            p = os.path.join(ASSETS, n + '.glb'); before = os.path.getsize(p); shrink(p)
            print(f'{n}.glb {before // 1024} KB -> {os.path.getsize(p) // 1024} KB')
    parts = ['// 由 tools/pack-assets.py 生成，别手改。素材来源和协议见 THIRD-PARTY.txt\nwindow.MODELS = {']
    for n in MODELS:
        data = base64.b64encode(open(os.path.join(ASSETS, n + '.glb'), 'rb').read()).decode()
        parts.append(f'\n  {n}: "{data}",')
    parts.append('\n};\n')
    out = os.path.join(ASSETS, 'models.js')
    open(out, 'w').write(''.join(parts))
    print('models.js', os.path.getsize(out) // 1024, 'KB')


main()
