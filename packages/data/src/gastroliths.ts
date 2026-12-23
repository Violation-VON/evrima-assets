/** Represents an X/Y coordinate or dimension pair. */
export type Vector2 = [x: number, y: number];

/** Represents a row interval with an exclusive end. */
export type GridInterval = [start: number, end: number];

/** Represents gravel collision cells encoded as row intervals. */
export interface GastrolithGrid {
    material: string;
    /** World-space corner of the first cell, in Unreal Engine units. */
    origin: Vector2;
    /** Cell dimensions in Unreal Engine units. */
    cellSize: Vector2;
    /** Grid dimensions in cells. */
    size: Vector2;
    rows: [y: number, intervals: GridInterval[]][];
}

/** Represents an implicitly closed world-space boundary. */
export type GastrolithRing = Vector2[];

/** Represents an exterior boundary followed by interior holes. */
export type GastrolithPolygon = [exterior: GastrolithRing, ...holes: GastrolithRing[]];

/** Represents gastrolith locations for map rendering. */
export interface Gastroliths {
    /** Centroids of deposits not represented by an area, snapped to constituent gravel when necessary. */
    positions: Vector2[];
    /** Generalized native gravel areas. */
    areas: GastrolithPolygon[];
}
