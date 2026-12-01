"""Tiskový QR kód (SVG + PNG) bez knihoven. Byte mode, úroveň opravy Q (25 %).

Použití:  python scripts/qr.py https://postupak.github.io/ tisk/qr
Postup kódování podle ISO/IEC 18004 (stejně jako referenční implementace Nayuki).
"""
import struct
import sys
import zlib

# verze -> (velikost dat v bajtech pro Q, EC kódů na blok, [(počet bloků, dat na blok)], pozice zarovnání)
TABLE_Q = {
    2: (22, [(1, 22)], [6, 18]),
    3: (18, [(2, 17)], [6, 22]),
    4: (26, [(2, 24)], [6, 26]),
    5: (18, [(2, 15), (2, 16)], [6, 30]),
    6: (24, [(4, 19)], [6, 34]),
}
REMAINDER = {2: 7, 3: 7, 4: 7, 5: 7, 6: 7}
ECL_Q = 3  # formátové bity: L=1, M=0, Q=3, H=2


def gf_mul(x, y):
    z = 0
    for i in reversed(range(8)):
        z = (z << 1) ^ ((z >> 7) * 0x11D)
        z ^= ((y >> i) & 1) * x
    return z


def rs_divisor(degree):
    result = [0] * (degree - 1) + [1]
    root = 1
    for _ in range(degree):
        for j in range(degree):
            result[j] = gf_mul(result[j], root)
            if j + 1 < degree:
                result[j] ^= result[j + 1]
        root = gf_mul(root, 0x02)
    return result


def rs_remainder(data, divisor):
    result = [0] * len(divisor)
    for b in data:
        factor = b ^ result.pop(0)
        result.append(0)
        for i, coef in enumerate(divisor):
            result[i] ^= gf_mul(coef, factor)
    return result


def encode(text):
    data = text.encode("utf-8")
    for ver in sorted(TABLE_Q):
        ec_len, groups, align = TABLE_Q[ver]
        capacity = sum(n * k for n, k in groups)
        if 4 + 8 + len(data) * 8 <= capacity * 8:
            break
    else:
        raise SystemExit("Text je na tuto jednoduchou verzi příliš dlouhý.")

    bits = []
    def put(val, n):
        for i in reversed(range(n)):
            bits.append((val >> i) & 1)
    put(0b0100, 4)
    put(len(data), 8)
    for b in data:
        put(b, 8)
    put(0, min(4, capacity * 8 - len(bits)))
    while len(bits) % 8:
        bits.append(0)
    pad = 0xEC
    while len(bits) < capacity * 8:
        put(pad, 8)
        pad ^= 0xEC ^ 0x11
    words = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]

    # bloky, opravné kódy, prokládání
    div = rs_divisor(ec_len)
    blocks, pos = [], 0
    for n, k in groups:
        for _ in range(n):
            d = words[pos:pos + k]
            pos += k
            blocks.append((d, rs_remainder(d, div)))
    final = []
    for i in range(max(len(d) for d, _ in blocks)):
        for d, _ in blocks:
            if i < len(d):
                final.append(d[i])
    for i in range(ec_len):
        for _, e in blocks:
            final.append(e[i])
    return ver, final, align


def build(text):
    ver, codewords, align = encode(text)
    size = ver * 4 + 17
    mod = [[False] * size for _ in range(size)]
    fun = [[False] * size for _ in range(size)]

    def setf(x, y, dark):
        mod[y][x] = dark
        fun[y][x] = True

    for i in range(size):
        setf(6, i, i % 2 == 0)
        setf(i, 6, i % 2 == 0)
    for cx, cy in ((3, 3), (size - 4, 3), (3, size - 4)):
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                x, y = cx + dx, cy + dy
                if 0 <= x < size and 0 <= y < size:
                    d = max(abs(dx), abs(dy))
                    setf(x, y, d != 2 and d != 4)
    last = len(align) - 1
    for i, ay in enumerate(align):
        for j, ax in enumerate(align):
            if (i == 0 and j == 0) or (i == 0 and j == last) or (i == last and j == 0):
                continue
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    setf(ax + dx, ay + dy, max(abs(dx), abs(dy)) != 1)

    def draw_format(mask):
        data = ECL_Q << 3 | mask
        rem = data
        for _ in range(10):
            rem = (rem << 1) ^ ((rem >> 9) * 0x537)
        b = (data << 10 | rem) ^ 0x5412
        bit = lambda i: (b >> i) & 1 == 1
        for i in range(6):
            setf(8, i, bit(i))
        setf(8, 7, bit(6))
        setf(8, 8, bit(7))
        setf(7, 8, bit(8))
        for i in range(9, 15):
            setf(14 - i, 8, bit(i))
        for i in range(8):
            setf(size - 1 - i, 8, bit(i))
        for i in range(8, 15):
            setf(8, size - 15 + i, bit(i))
        setf(8, size - 8, True)  # vždy tmavý modul

    draw_format(0)

    bitstream = []
    for w in codewords:
        bitstream += [(w >> (7 - i)) & 1 for i in range(8)]
    bitstream += [0] * REMAINDER[ver]
    i = 0
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5
        for vert in range(size):
            for j in range(2):
                x = right - j
                upward = ((right + 1) & 2) == 0
                y = size - 1 - vert if upward else vert
                if not fun[y][x] and i < len(bitstream):
                    mod[y][x] = bitstream[i] == 1
                    i += 1
        right -= 2

    masks = [
        lambda x, y: (x + y) % 2 == 0,
        lambda x, y: y % 2 == 0,
        lambda x, y: x % 3 == 0,
        lambda x, y: (x + y) % 3 == 0,
        lambda x, y: (x // 3 + y // 2) % 2 == 0,
        lambda x, y: x * y % 2 + x * y % 3 == 0,
        lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0,
        lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0,
    ]

    def apply(m):
        for y in range(size):
            for x in range(size):
                if not fun[y][x] and masks[m](x, y):
                    mod[y][x] = not mod[y][x]

    def penalty():
        p = 0
        lines = [row[:] for row in mod] + [[mod[y][x] for y in range(size)] for x in range(size)]
        for line in lines:
            run = 1
            for k in range(1, size):
                if line[k] == line[k - 1]:
                    run += 1
                else:
                    if run >= 5:
                        p += run - 2
                    run = 1
            if run >= 5:
                p += run - 2
            s = "".join("1" if v else "0" for v in line)
            p += 40 * (s.count("10111010000") + s.count("00001011101"))
        for y in range(size - 1):
            for x in range(size - 1):
                if mod[y][x] == mod[y][x + 1] == mod[y + 1][x] == mod[y + 1][x + 1]:
                    p += 3
        dark = sum(sum(r) for r in mod)
        p += abs(dark * 20 - size * size * 10) // (size * size) * 10
        return p

    best, best_p = 0, None
    for m in range(8):
        apply(m)
        draw_format(m)
        p = penalty()
        if best_p is None or p < best_p:
            best, best_p = m, p
        apply(m)
    apply(best)
    draw_format(best)
    return mod, ver, best


def write_svg(mod, path, quiet=4):
    n = len(mod) + quiet * 2
    parts = []
    for y, row in enumerate(mod):
        for x, dark in enumerate(row):
            if dark:
                parts.append("M%d %dh1v1h-1z" % (x + quiet, y + quiet))
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" shape-rendering="crispEdges">'
           '<rect width="%d" height="%d" fill="#fff"/><path fill="#000" d="%s"/></svg>\n') % (n, n, n, n, "".join(parts))
    with open(path, "w", encoding="utf-8") as f:
        f.write(svg)


def write_png(mod, path, scale=40, quiet=4, invert=False):
    n = (len(mod) + quiet * 2) * scale
    fg, bg = (255, 0) if invert else (0, 255)
    raw = bytearray()
    for py in range(n):
        raw.append(0)
        my = py // scale - quiet
        for px in range(n):
            mx = px // scale - quiet
            dark = 0 <= my < len(mod) and 0 <= mx < len(mod) and mod[my][mx]
            raw.append(fg if dark else bg)
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 0, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


if __name__ == "__main__":
    text, out = sys.argv[1], sys.argv[2]
    mod, ver, mask = build(text)
    write_svg(mod, out + ".svg")
    write_png(mod, out + ".png")
    write_png(mod, out + "-inverzni.png", invert=True)
    print("verze %d (%dx%d), maska %d -> %s.svg / .png" % (ver, len(mod), len(mod), mask, out))
