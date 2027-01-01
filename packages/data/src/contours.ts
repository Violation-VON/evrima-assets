// Generated from extracted game data. Do not edit by hand.

import type { Vector2 } from "./gastroliths.js";

/** Sea level in Unreal Engine units. */
export const SEA_LEVEL = 20210;

/** Represents a terrain contour. */
export interface Contour {
    /** World Z coordinate in Unreal Engine units. */
    elevation: number;
    coordinates: Vector2[];
}
