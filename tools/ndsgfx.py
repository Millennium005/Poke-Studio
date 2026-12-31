"""Helpers: LZ10/LZ11 decompress, NCLR palettes, NCGR tiles."""
import struct
import ndspy.lz10

def lz11(b):
    b = bytes(b); size = b[1] | b[2] << 8 | b[3] << 16; p = 4
    if size == 0: size = struct.unpack_from('<I', b, 4)[0]; p = 8
    out = bytearray()
    while len(out) < size:
        flags = b[p]; p += 1
        for bit in range(8):
            if len(out) >= size: break
            if not flags & (0x80 >> bit):
                out.append(b[p]); p += 1; continue
            x = b[p] >> 4
            if x == 0:
                ln = (((b[p] & 15) << 4) | (b[p + 1] >> 4)) + 0x11
                disp = ((b[p + 1] & 15) << 8 | b[p + 2]) + 1; p += 3
            elif x == 1:
                ln = (((b[p] & 15) << 12) | (b[p + 1] << 4) | (b[p + 2] >> 4)) + 0x111
                disp = ((b[p + 2] & 15) << 8 | b[p + 3]) + 1; p += 4
            else:
                ln = x + 1; disp = ((b[p] & 15) << 8 | b[p + 1]) + 1; p += 2
            for _ in range(ln): out.append(out[-disp])
    return bytes(out)

def dec(b):
    b = bytes(b)
    if not b: return b
    if b[0] == 0x11: return lz11(b)
    if b[0] == 0x10: return ndspy.lz10.decompress(b)
    return b

def sections(d):
    p = struct.unpack_from('<H', d, 0xC)[0]; secs = {}
    while p + 8 <= len(d):
        tag = d[p:p + 4]; ln = struct.unpack_from('<I', d, p + 4)[0]
        secs[tag] = d[p:p + ln]; p += ln
        if ln == 0: break
    return secs

def nclr(d):
    s = sections(dec(d))[b'TTLP']
    dsz = struct.unpack_from('<I', s, 0x10)[0]; off = struct.unpack_from('<I', s, 0x14)[0]
    raw = s[0x08 + off: 0x08 + off + dsz] if off else s[0x18:0x18 + dsz]
    cols = []
    for i in range(0, len(raw) - 1, 2):
        c = struct.unpack_from('<H', raw, i)[0]
        cols.append(((c & 31) * 255 // 31, (c >> 5 & 31) * 255 // 31, (c >> 10 & 31) * 255 // 31))
    return cols

def ncgr(d):
    """returns (pixels list of indices, width, height, tiled, bpp)"""
    s = sections(dec(d))[b'RAHC']
    th, tw, fmt = struct.unpack_from('<HHI', s, 8)
    mapping, tiled_flag, dsz, doff = struct.unpack_from('<IIII', s, 0x10)
    raw = s[0x08 + doff: 0x08 + doff + dsz] if doff else s[0x20:0x20 + dsz]
    bpp = 4 if fmt == 3 else 8
    if bpp == 4:
        px = []
        for b in raw: px += [b & 15, b >> 4]
    else:
        px = list(raw)
    tiled = not (tiled_flag & 0xFF)
    return px, tw, th, tiled, bpp

def blz(data):
    """Backward LZ (DS code compression); returns data unchanged if not compressed."""
    d = bytearray(data)
    if len(d) < 8: return bytes(d)
    enc_info = struct.unpack_from('<I', d, len(d) - 8)[0]
    extra = struct.unpack_from('<I', d, len(d) - 4)[0]
    hdr = enc_info >> 24; comp_len = enc_info & 0xFFFFFF
    if extra == 0 or hdr < 8 or comp_len > len(d): return bytes(d)
    start = len(d) - comp_len
    src = d[start:len(d) - hdr]
    out = bytearray(len(src) + extra)
    s = len(src); o = len(out)
    while s > 0 and o > 0:
        s -= 1; flags = src[s]
        for _ in range(8):
            if o <= 0 or s <= 0: break
            if flags & 0x80:
                s -= 2; v = src[s] | src[s + 1] << 8
                ln = (v >> 12) + 3; disp = (v & 0xFFF) + 3
                for _ in range(ln):
                    o -= 1; out[o] = out[o + disp]
                    if o <= 0: break
            else:
                s -= 1; o -= 1; out[o] = src[s]
            flags <<= 1
    return bytes(d[:start]) + bytes(out)


def blz(data):  # fixed: output = compressed part + extra, read backwards from len - header
    d = bytearray(data)
    if len(d) < 8: return bytes(d)
    enc_info, extra = struct.unpack_from('<II', d, len(d) - 8)
    hdr, comp_len = enc_info >> 24, enc_info & 0xFFFFFF
    if extra == 0 or hdr < 8 or comp_len > len(d): return bytes(d)
    start = len(d) - comp_len
    out = bytearray(d[start:]) + bytearray(extra)
    s = comp_len - hdr
    o = len(out)
    src = bytes(d[start:])
    while s > 0:
        s -= 1; flags = src[s]
        for _ in range(8):
            if s <= 0: break
            if flags & 0x80:
                s -= 2; v = src[s] | src[s + 1] << 8
                ln = (v >> 12) + 3; disp = (v & 0xFFF) + 3
                for _ in range(ln):
                    o -= 1; out[o] = out[o + disp]
            else:
                s -= 1; o -= 1; out[o] = src[s]
            flags = (flags << 1) & 0xFF
            if o <= s: break
    return bytes(d[:start]) + bytes(out)


def blz(data):  # per CUE's reference decoder, done backwards
    d = bytes(data)
    if len(d) < 8: return d
    enc_info, inc_len = struct.unpack_from('<II', d, len(d) - 8)
    if inc_len == 0: return d
    hdr_len, enc_len = enc_info >> 24, enc_info & 0xFFFFFF
    dec_len = len(d) - enc_len
    pak = d[dec_len:len(d) - hdr_len]
    out = bytearray(enc_len + inc_len)
    s, o = len(pak), len(out)
    while s > 0 and o > 0:
        s -= 1; flags = pak[s]
        for _ in range(8):
            if s <= 0 or o <= 0: break
            if flags & 0x80:
                s -= 2; v = pak[s] | pak[s + 1] << 8
                ln = (v >> 12) + 3; disp = (v & 0xFFF) + 3
                for _ in range(ln):
                    if o <= 0: break
                    o -= 1; out[o] = out[o + disp]
            else:
                s -= 1; o -= 1; out[o] = pak[s]
            flags = (flags << 1) & 0xFF
    return d[:dec_len] + bytes(out)
