import type { Vector2 } from "./gastroliths.js";

/** Represents a terrain contour. */
export interface Contour {
    /** World Z coordinate in Unreal Engine units. */
    elevation: number;
    coordinates: Vector2[];
}
