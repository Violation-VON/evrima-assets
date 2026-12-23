/** Represents a horizontal collision-grid coordinate. */
export type GridPoint = [x: number, y: number];

/** Represents a row interval with an exclusive end. */
export type GridInterval = [start: number, end: number];

/** Represents gravel collision cells encoded as row intervals. */
export interface GastrolithGrid {
    material: string;
    origin: GridPoint;
    cellSize: GridPoint;
    size: GridPoint;
    rows: [y: number, intervals: GridInterval[]][];
}

/** Represents an implicitly closed boundary in potentially fractional grid coordinates. */
export type GastrolithRing = GridPoint[];

/** Represents an exterior boundary followed by interior holes. */
export type GastrolithPolygon = [exterior: GastrolithRing, ...holes: GastrolithRing[]];

/** Represents simplified landscape outlines for map rendering. */
export interface GastrolithPolygons {
    origin: GridPoint;
    cellSize: GridPoint;
    size: GridPoint;
    /** Polyline simplification tolerance in Unreal units, excluding smoothing. */
    tolerance: number;
    /** Minimum retained source area in squared Unreal units. */
    minimumArea: number;
    /** Morphological closing radius in Unreal units. */
    closingRadius: number;
    /** Maximum Gaussian smoothing standard deviation in Unreal units. */
    smoothingSigma: number;
    polygons: GastrolithPolygon[];
}

/** Identifies the server build from which the landscape data was extracted. */
export const gastrolithServerBuild = "27525464";
