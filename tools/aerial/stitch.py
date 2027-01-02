"""Assemble the north-up PNG in bounded memory, one tile row at a time."""
from pathlib import Path
import struct
import sys
import zlib

from PIL import Image


def stitch(folder, count=20, edge=1920):
    width = count * edge
    target = folder / 'Gateway-aerial.png'
    partial = target.with_suffix('.part')
    with partial.open('wb') as out:
        def chunk(tag, data):
            out.write(struct.pack('>I', len(data)))
            out.write(tag)
            out.write(data)
            out.write(struct.pack('>I', zlib.crc32(data, zlib.crc32(tag))))

        out.write(b'\x89PNG\r\n\x1a\n')
        chunk(b'IHDR', struct.pack('>IIBBBBB', width, width, 8, 2, 0, 0, 0))
        chunk(b'sRGB', b'\0')
        compressor = zlib.compressobj(3)
        for y in range(count):
            tiles = []
            for x in range(count):
                with Image.open(folder / f'{y:02}-{x:02}.png') as tile:
                    if tile.size != (edge, edge) or tile.mode != 'RGB':
                        raise ValueError(f'Invalid tile {x}, {y}')
                    tiles.append(memoryview(tile.tobytes()))
            for i in range(edge):
                start = i * 3 * edge
                row = b'\0' + b''.join(t[start:start+3*edge] for t in tiles)
                data = compressor.compress(row)
                if data:
                    chunk(b'IDAT', data)
        chunk(b'IDAT', compressor.flush())
        chunk(b'IEND', b'')
    partial.replace(target)


if __name__ == '__main__':
    stitch(Path(sys.argv[1]))
