#!/usr/bin/env python3
"""Cho libonnxruntime4j_jni.so (lớp JNI của ONNX Runtime, lấy từ Maven) dùng chung libonnxruntime.so của sherpa-onnx.

Hai thư viện này thuộc hai bản vá khác nhau của cùng một dòng ONNX Runtime (ví dụ 1.28.0 và 1.28.2).
libonnxruntime.so đánh dấu mọi hàm bằng "phiên bản ký hiệu" VERS_<bản của nó>, còn lớp JNI lại đòi đúng
VERS_<bản của nó>, nên Android từ chối nạp: cannot locate symbol "OrtGetApiBase".
Script này sửa tên phiên bản mà lớp JNI đòi (và mã băm đi kèm) cho khớp với libonnxruntime.so đang có.
Chỉ chấp nhận khi hai bản cùng dòng major.minor (giao diện C giống nhau) và tên dài bằng nhau.

Dùng: patch-ort-version.py <libonnxruntime.so> <libonnxruntime4j_jni.so>
"""
import struct, sys

SHT_GNU_verdef, SHT_GNU_verneed = 0x6ffffffd, 0x6ffffffe

def elf_hash(name: bytes) -> int:
    h = 0
    for c in name:
        h = ((h << 4) + c) & 0xffffffff
        g = h & 0xf0000000
        if g: h ^= g >> 24
        h &= ~g & 0xffffffff
    return h

def sections(b):
    assert b[:4] == b'\x7fELF' and b[5] == 1, 'không phải ELF little-endian'
    if b[4] == 2:   # 64 bit
        shoff, = struct.unpack_from('<Q', b, 0x28); shentsize, shnum = struct.unpack_from('<HH', b, 0x3a)
        fmt = '<IIQQQQIIQQ'
    else:
        shoff, = struct.unpack_from('<I', b, 0x20); shentsize, shnum = struct.unpack_from('<HH', b, 0x2e)
        fmt = '<IIIIIIIIII'
    out = []
    for i in range(shnum):
        f = struct.unpack_from(fmt, b, shoff + i * shentsize)
        out.append({'type': f[1], 'offset': f[4], 'size': f[5], 'link': f[6]})
    return out

def cstr(b, off):
    return bytes(b[off:b.index(0, off)])

def defined_version(path):
    b = open(path, 'rb').read(); secs = sections(b)
    for s in secs:
        if s['type'] != SHT_GNU_verdef: continue
        strtab = secs[s['link']]['offset']; off = s['offset']
        while True:
            _ver, _flags, _ndx, _cnt, _hash, aux, nxt = struct.unpack_from('<HHHHIII', b, off)
            name = cstr(b, strtab + struct.unpack_from('<II', b, off + aux)[0])
            if name.startswith(b'VERS_'): return name
            if not nxt: break
            off += nxt
    sys.exit(f'{path}: không tìm thấy phiên bản ký hiệu VERS_*')

def patch(jni_path, want):
    b = bytearray(open(jni_path, 'rb').read()); secs = sections(b); changed = 0
    for s in secs:
        if s['type'] != SHT_GNU_verneed: continue
        strtab = secs[s['link']]['offset']; off = s['offset']
        while True:
            _ver, cnt, _file, aux, nxt = struct.unpack_from('<HHIII', b, off)
            a = off + aux
            for _ in range(cnt):
                _hash, _flags, _other, name_off, anext = struct.unpack_from('<IHHII', b, a)
                name = cstr(b, strtab + name_off)
                if name.startswith(b'VERS_') and name != want:
                    if name.rsplit(b'.', 1)[0] != want.rsplit(b'.', 1)[0] or len(name) != len(want):
                        sys.exit(f'{jni_path}: đòi {name.decode()} nhưng libonnxruntime.so là {want.decode()}: khác dòng, không vá được. '
                                 'Hãy đổi ORT_JAVA_VERSION cho cùng dòng major.minor.')
                    b[strtab + name_off: strtab + name_off + len(name)] = want
                    struct.pack_into('<I', b, a, elf_hash(want))
                    print(f'{jni_path}: {name.decode()} → {want.decode()}'); changed += 1
                elif name == want:
                    changed += 1
                if not anext: break
                a += anext
            if not nxt: break
            off += nxt
    if not changed: sys.exit(f'{jni_path}: không thấy yêu cầu phiên bản VERS_* nào')
    open(jni_path, 'wb').write(b)

if __name__ == '__main__':
    lib, jni = sys.argv[1:3]
    patch(jni, defined_version(lib))
