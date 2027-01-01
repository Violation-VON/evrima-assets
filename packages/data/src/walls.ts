import type { Vector2 } from "./gastroliths.js";

/** Represents Gateway perimeter geometry. */
export interface Walls {
    /** Ordered wall centre lines. */
    walls: Vector2[][];
    /** Gate locations. */
    gates: Vector2[];
    /** Locations of broken wall sections. */
    broken: Vector2[];
}
