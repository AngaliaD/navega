"""把 PNG 序列打包成 Windows ICO（PNG 直接内嵌，Vista+ 支持，无需 Pillow）"""
import struct, sys, os

def build_ico(png_files, out):
    n = len(png_files)
    entries = []
    blobs = []
    offset = 6 + 16 * n
    for f in png_files:
        data = open(f, 'rb').read()
        # PNG 宽高在 IHDR（字节 16..20）
        w = struct.unpack('>I', data[16:20])[0]
        h = struct.unpack('>I', data[20:24])[0]
        entries.append((w, h, len(data), offset))
        blobs.append(data)
        offset += len(data)
    with open(out, 'wb') as fp:
        fp.write(struct.pack('<HHH', 0, 1, n))
        for w, h, size, off in entries:
            fp.write(struct.pack('<BBBBHHII',
                                 w % 256, h % 256, 0, 0, 1, 32, size, off))
        for b in blobs:
            fp.write(b)
    print('ico ok:', out, os.path.getsize(out), 'bytes,', n, 'sizes')

if __name__ == '__main__':
    d = os.path.join(os.path.dirname(__file__), 'out')
    files = [os.path.join(d, f'navega-{s}.png') for s in (256, 128, 64, 48, 32, 16)]
    build_ico(files, sys.argv[1] if len(sys.argv) > 1 else os.path.join(d, 'navega.ico'))
