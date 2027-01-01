"""Generate terrain contours at intervals relative to the ocean surface."""
from osgeo import gdal, ogr
import numpy as np

CONTOUR_INTERVAL = 2500
MIN_EXTENT = 1500
MIN_CLOSED_AREA = 1_000_000
SPECK_TEST_SIMPLIFY = 200
SIMPLIFY = 800


def contours(grid, sea_level):
    """Return contour lines with native world elevations."""
    z, origin, step = grid
    dx, dy = step
    x, y = origin
    ds = gdal.GetDriverByName("MEM").Create("", z.shape[1], z.shape[0], 1, gdal.GDT_Float64)
    ds.SetGeoTransform((x - dx/2, dx, 0, y - dy/2, 0, dy))
    band = ds.GetRasterBand(1)
    # Work in metres to keep contour levels aligned with the ocean.
    band.WriteArray((z - sea_level) / 100)
    mem = ogr.GetDriverByName("Memory").CreateDataSource("")
    layer = mem.CreateLayer("contour", geom_type=ogr.wkbLineString)
    layer.CreateField(ogr.FieldDefn("meters", ogr.OFTReal))
    gdal.ContourGenerate(band, CONTOUR_INTERVAL / 100, 0, [], 0, 0, layer, -1, 0)

    rejected = 0
    levels = []
    network = ogr.Geometry(ogr.wkbMultiLineString)
    for feature in layer:
        height = float(feature.GetField(0)) * 100 + sea_level
        height = int(height) if height.is_integer() else height
        raw = feature.GetGeometryRef()
        line = raw.Simplify(SPECK_TEST_SIMPLIFY)
        points = np.rint(line.GetPoints()).astype(int)
        extent = np.linalg.norm(np.ptp(points, axis=0))
        closed = np.array_equal(points[0], points[-1])
        area = abs(np.sum(points[:,0]*np.roll(points[:,1],1)-points[:,1]*np.roll(points[:,0],1)))/2
        if extent < MIN_EXTENT or (closed and area < MIN_CLOSED_AREA):
            rejected += 1
            continue
        coords = np.rint(raw.GetPoints()).astype(int)
        coords = coords[np.r_[True, np.any(np.diff(coords, axis=0) != 0, axis=1)]]
        original = ogr.Geometry(ogr.wkbLineString)
        for x, y in coords:
            original.AddPoint_2D(float(x), float(y))
        network.AddGeometry(original)
        levels.append(height)

    print("Filtered contour specks:", rejected)
    print("Original contour vertices:", sum(g.GetPointCount() for g in network))
    # Simplify the collection together so nearby contours constrain one another.
    simplified = network.SimplifyPreserveTopology(SIMPLIFY)
    if simplified.GetGeometryCount() != len(levels):
        raise ValueError("Contour count changed during simplification")
    result = []
    for height, raw, line in zip(levels, network, simplified):
        if raw.GetPoint_2D(0) != line.GetPoint_2D(0) or raw.GetPoint_2D(raw.GetPointCount()-1) != line.GetPoint_2D(line.GetPointCount()-1):
            raise ValueError("Contour endpoints changed during simplification")
        result.append({"elevation": height, "coordinates": np.rint(line.GetPoints()).astype(int).tolist()})
    return result
