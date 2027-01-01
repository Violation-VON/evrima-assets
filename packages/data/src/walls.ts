import type { Vector2 } from "./gastroliths.js";

/** Represents Gateway perimeter geometry in world X/Y Unreal Engine units. */
export interface Walls {
    /** Ordered wall centre lines. */
    walls: Vector2[][];
    /** Gate frame centres. */
    gates: Vector2[];
    /** Centres of broken wall sections. */
    breaks: Vector2[];
}
