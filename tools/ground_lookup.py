"""Reference GZ01 reader, standard library only; native Unreal cm."""
import json
import math
from pathlib import Path
import struct
from functools import lru_cache


class GroundMap:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.meta = json.loads((self.directory/'manifest.json').read_text(encoding='utf-8'))
        if self.meta['format'] != 'GZ01':
            raise ValueError('Unsupported ground map version')

    @lru_cache(maxsize=32)
    def _tile(self, tx, ty):
        path = self.directory/f'{tx}_{ty}.bin'
        if not path.exists():
            return None
        raw = path.read_bytes()
        magic,w,h = struct.unpack_from('<4sHH',raw)
        if magic != b'GZ01':
            raise ValueError('Invalid tile')
        return raw,w,h

    def levels(self, x, y):
        """Nearest sampled XY. None means unavailable; [] means no recorded floor."""
        ox,oy = self.meta['origin_cm']
        step = self.meta['spacing_cm']
        ix,iy = math.floor((x-ox)/step+.5),math.floor((y-oy)/step+.5)
        nx,ny = self.meta['grid_size']
        if not (0<=ix<nx and 0<=iy<ny):
            return None
        tile = self.meta['tile_size']
        entry = self._tile(ix//tile,iy//tile)
        if entry is None:
            return []
        raw,w,h = entry
        i = (iy%tile)*w+ix%tile
        start,end = struct.unpack_from('<II',raw,8+4*i)
        flags = 8+4*(w*h+1)
        if raw[flags+i]:
            return None
        offset = flags+w*h+4*start
        return [v*self.meta['height_quantum_cm'] for v in struct.unpack_from(f'<{end-start}i',raw,offset)]

    def below(self,x,y,z):
        levels = self.levels(x,y)
        return max((v for v in levels or [] if v<=z),default=None)

    def nearest(self,x,y,z):
        levels = self.levels(x,y)
        return min(levels or [],key=lambda v:abs(v-z),default=None)
