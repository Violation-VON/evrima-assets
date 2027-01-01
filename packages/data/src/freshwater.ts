import type { Vector2 } from "./geometry.js";

/** Represents a freshwater polygon. */
export interface Freshwater {
    type: "lake" | "river" | "swamp";
    /** Closed outer ring followed by holes. */
    coordinates: Vector2[][];
}
