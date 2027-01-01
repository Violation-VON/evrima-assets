import type { Vector2 } from "./gastroliths.js";

/** Represents a route through Gateway. */
export interface Road {
    type: "road" | "path" | "cavePath" | "bridge" | "tunnel";
    /** Ordered vertices along the centre line. */
    coordinates: Vector2[];
}
