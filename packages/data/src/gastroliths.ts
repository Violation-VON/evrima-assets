/** Represents an X/Y coordinate or dimension pair. */
export type Vector2 = [x: number, y: number];

/** Represents zero-based column indices, start inclusive and end exclusive. */
export type GridInterval = [start: number, end: number];

/** Represents occupied gastrolith cells encoded as row intervals. */
export interface GastrolithGrid {
    /** Minimum world X/Y, in Unreal Engine units, at the corner of cell [0, 0]. */
    origin: Vector2;
    /** Width and height of each cell in Unreal Engine units. */
    cellSize: Vector2;
    /** Number of columns and rows in the grid. */
    size: Vector2;
    /** Zero-based row (Y) index and occupied column (X) intervals. Empty rows are omitted. */
    rows: [y: number, intervals: GridInterval[]][];
}

/** Represents an implicitly closed exterior boundary followed by interior holes. */
export type GastrolithPolygon = [exterior: Vector2[], ...holes: Vector2[][]];

/** Represents gastrolith locations for map rendering, in world X/Y Unreal Engine units. */
export interface Gastroliths {
    /** Centroids of deposits not represented by an area, snapped to constituent gravel when necessary. */
    positions: Vector2[];
    /** Approximate area boundaries. */
    areas: GastrolithPolygon[];
}
