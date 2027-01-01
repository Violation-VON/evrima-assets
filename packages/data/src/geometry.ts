/** Represents an X/Y coordinate or dimension pair. */
export type Vector2 = [x: number, y: number];

/** Represents a three-dimensional vector in Unreal Engine units. */
export type Vector3 = [x: number, y: number, z: number];

/** Alias for the three-dimensional vector type. */
export type Vector = Vector3;

/** Represents Euler angles in degrees, applied in yaw, pitch, roll order. */
export interface Rotation {
    /** Rotation about the Y axis; positive angles pitch upwards. */
    pitch: number;
    /**
     * Rotation about the Z axis, clockwise when viewed from above.
     * East is 0°, south 90°, west ±180°, and north -90°.
     */
    yaw: number;
    /** Rotation about the X axis; positive angles roll clockwise when viewed along +X. */
    roll: number;
}
