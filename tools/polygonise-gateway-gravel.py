"""Convert the verified gravel grid into exact map polygon rings."""
import json
from pathlib import Path
from collections import defaultdict

def convert(data):
    width, height = data["size"]
    stride = width + 2
    grid = bytearray(stride * (height + 2))
    for y, spans in data["rows"]:
        for a, b in spans:
            start = (y + 1) * stride + a + 1
            grid[start:start+b-a] = b"\1" * (b-a)
    edges = {}
    for y, spans in data["rows"]:
        for a, b in spans:
            for x in range(a, b):
                p = (y+1)*stride+x+1
                for test, vertex, direction in ((p-stride,p,0),(p+1,p+1,1),(p+stride,p+stride+1,2),(p-1,p+stride,3)):
                    if not grid[test]:
                        edges[vertex*4+direction] = None
    delta = (1,stride,-1,-stride)
    rings = []
    while edges:
        start = edge = next(iter(edges))
        p, direction = divmod(edge,4)
        points = []
        while True:
            del edges[edge]
            q = p+delta[direction]
            nd = next(k for k in ((direction+1)%4,direction,(direction+3)%4,(direction+2)%4)
                      if q*4+k == start or q*4+k in edges)
            if nd != direction:
                points.append([q%stride-1,q//stride-1])
            p,direction = q,nd
            edge = p*4+direction
            if edge == start:
                break
        area = sum(x*b-y*a for (x,y),(a,b) in zip(points,points[1:]+points[:1]))
        rings.append((area,points))
    rows = defaultdict(list)
    for _, points in rings:
        for (x,y),(a,b) in zip(points,points[1:]+points[:1]):
            if x == a:
                for j in range(min(y,b),max(y,b)):
                    rows[j].append(x)
    actual = [[y,[xs[i:i+2] for i in range(0,len(xs),2)]] for y, values in sorted(rows.items()) for xs in [sorted(values)]]
    if actual != data["rows"]:
        raise ValueError("Polygon rasterisation differs from source")
    outer = []
    for area, points in rings:
        if area > 0:
            xs,ys = zip(*points)
            outer.append((area,[points],min(xs),max(xs),min(ys),max(ys)))
    def inside(points,x,y):
        return sum((b>y)!=(d>y) and x<(c-a)*(y-b)/(d-b)+a
                   for (a,b),(c,d) in zip(points,points[1:]+points[:1]))%2
    for area, points in rings:
        if area >= 0:
            continue
        (a,b),(c,d) = points[:2]
        length = abs(d-b or c-a)
        x,y = (a+c)/2+(d-b)/length*.25,(b+d)/2-(c-a)/length*.25
        parent = min((r for r in outer if r[2]<x<r[3] and r[4]<y<r[5] and inside(r[1][0],x,y)),key=lambda r:r[0])
        parent[1].append(points)
    return [r[1] for r in outer]

if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]/"research"
    data = json.loads((root/"gateway-gravel.json").read_text())
    polygons = convert(data)
    out = root/"gastrolith-polygons"
    out.mkdir(exist_ok=True)
    parts = []
    for i in range(0,len(polygons),2000):
        name = f"part-{i//2000:02}.json"
        (out/name).write_text(json.dumps(polygons[i:i+2000],separators=(",",":"))+"\n")
        parts.append(name)
    index = {k:data[k] for k in ("origin","cellSize","size")}
    index.update(polygonCount=len(polygons),holeCount=sum(len(p)-1 for p in polygons),
                 cellCount=sum(b-a for _,s in data["rows"] for a,b in s),parts=parts)
    (out/"index.json").write_text(json.dumps(index,indent=2)+"\n")
