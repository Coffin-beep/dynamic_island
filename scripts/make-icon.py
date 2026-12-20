from __future__ import annotations
import math, struct, zlib
from pathlib import Path

SIZE, SCALE = 256, 3
W = H = SIZE * SCALE
pixels = bytearray(W * H * 4)

def rounded(x, y, x0, y0, x1, y1, r):
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x-cx)**2 + (y-cy)**2 <= r*r

def blend(x, y, color, alpha=255):
    if not (0 <= x < W and 0 <= y < H): return
    i=(y*W+x)*4
    a=alpha/255
    pixels[i]=int(color[0]*a+pixels[i]*(1-a)); pixels[i+1]=int(color[1]*a+pixels[i+1]*(1-a)); pixels[i+2]=int(color[2]*a+pixels[i+2]*(1-a)); pixels[i+3]=255

def paint(shape, color_fn, alpha=255):
    for y in range(H):
        py=(y+.5)/SCALE
        for x in range(W):
            px=(x+.5)/SCALE
            if shape(px,py): blend(x,y,color_fn(px,py) if callable(color_fn) else color_fn,alpha)

# soft dark rounded-square tile with subtle diagonal color
paint(lambda x,y: rounded(x,y,8,8,248,248,61), lambda x,y: (int(29-12*y/256),int(35-13*y/256),int(40-14*y/256)))
# quiet green halo behind the pill
paint(lambda x,y: ((x-128)/80)**2+((y-128)/63)**2<1, (83,150,58), 42)
# black floating capsule
paint(lambda x,y: rounded(x,y,65,88,191,168,29), (5,7,8))
# subtle edge
paint(lambda x,y: rounded(x,y,65,88,191,168,29) and not rounded(x,y,67,90,189,166,27), (73,82,77), 220)
# accent app mark
paint(lambda x,y: rounded(x,y,82,105,100,123,5), lambda x,y:(int(210-30*(y-105)/18),int(255-30*(y-105)/18),int(160-20*(y-105)/18)))
# two display strokes
paint(lambda x,y: 111<=x<=164 and abs(y-114)<=4, (226,233,225))
paint(lambda x,y: 111<=x<=142 and abs(y-141)<=3, (113,124,116))
# live status dot
paint(lambda x,y: (x-168)**2+(y-141)**2<=25, (167,243,106))

# 256x256 RGBA PNG stored directly inside the ICO container
raw=bytearray()
for y in range(H):
    raw.append(0)
    row=pixels[y*W*4:(y+1)*W*4]
    # downsample horizontally and vertically using a simple box filter
    if (y % SCALE) == SCALE-1:
        pass
# box downsample RGB; image uses full alpha where painted
small=bytearray()
for y in range(SIZE):
    small.append(0)
    for x in range(SIZE):
        acc=[0,0,0,0]
        for sy in range(SCALE):
            for sx in range(SCALE):
                i=(((y*SCALE+sy)*W)+(x*SCALE+sx))*4
                for c in range(4): acc[c]+=pixels[i+c]
        small.extend(bytes(v//(SCALE*SCALE) for v in acc))
def chunk(kind,data): return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data)&0xffffffff)
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!IIBBBBB',SIZE,SIZE,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(bytes(small),9))+chunk(b'IEND',b'')
ico=struct.pack('<HHH',0,1,1)+struct.pack('<BBBBHHII',0,0,0,0,1,32,len(png),22)+png
out=Path(__file__).resolve().parents[1]/'assets'/'dynamic-island.ico'
out.parent.mkdir(parents=True,exist_ok=True); out.write_bytes(ico)
print(out)
