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

/** Represents longitude (X) and latitude (Y) in Unreal Engine units. */
export type Vector2 = [x: number, y: number];

/** Represents an implicitly closed world-space boundary. */
export type GastrolithRing = Vector2[];

/** Represents an exterior boundary followed by interior holes. */
export type GastrolithPolygon = [exterior: GastrolithRing, ...holes: GastrolithRing[]];

/** Represents gastrolith locations for map rendering. */
export interface Gastroliths {
    /** Geometric centroids of individual or clustered native deposits not represented by an area. */
    positions: Vector2[];
    /** Generalized native gravel areas. */
    areas: GastrolithPolygon[];
}

/** Identifies the server build from which the landscape data was extracted. */
export const gastrolithServerBuild = "27525464";
