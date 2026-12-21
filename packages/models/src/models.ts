/** Represents an exported texture. */
export interface Texture {
    /** File name including extension. */
    name: string;
    /** Package-relative WebP file path. */
    path: string;
}

/** Represents an exported animation clip. */
export interface Animation {
    /** Clip name within the GLB asset. */
    name: string;
    /** Package-relative GLB file path. */
    path: string;
    /** Duration in seconds. */
    duration: number;
    /** Native additive animation type (EAdditiveAnimationType). */
    additiveType?: number;
    /** Native reference-pose frame index. */
    refFrame?: number;
    /** Unresolved Unreal object path of the reference animation, not a package-relative path. */
    refPosePath?: string;
    /** Native additive reference-pose type (EAdditiveBasePoseType). */
    refPoseType?: number;
}

/** Represents an RGBA color in linear color space. */
export interface LinearColor {
    r: number;
    g: number;
    b: number;
    a: number;
}

/** Represents an Unreal rich-curve key. */
export interface CurveKey {
    /** Input coordinate on the curve's time axis. */
    time: number;
    value: number;
    /** Incoming tangent slope. */
    arriveTangent: number;
    /** Outgoing tangent slope. */
    leaveTangent: number;
    arriveTangentWeight: number;
    leaveTangentWeight: number;
    /** Native interpolation mode for the segment following this key. */
    interpMode: string;
    /** Native tangent mode. */
    tangentMode: string;
    /** Native tangent weighting mode. */
    tangentWeightMode: string;
}

/** Represents extracted visual growth metadata. */
export interface NativeGrowth {
    /** Visual growth curve keys. */
    curve: CurveKey[];
    /** Morph target names indexed by growth or sex binding. */
    morphs: Record<string, string>;
    /** Native Boolean properties indexed by normalized name. */
    flags: Record<string, boolean>;
}

/** Represents a color palette section in a skin theme. */
export interface PaletteSection {
    /** Native section identifier. */
    key: string;
    /** Package-relative palette texture path. */
    texture: string;
}

/** Represents a skin color theme. */
export interface SkinTheme {
    /** Native theme identifier. */
    key: string;
    value: {
        /** Palette sections in native table order. */
        colorsBySection: PaletteSection[];
    };
}

/** Represents a skin pattern definition. */
export interface SkinPattern {
    name: string;
    /** Zero-based index in the native species pattern table. */
    nativeIndex: number;
    /** Package-relative pattern texture paths indexed by growth stage. */
    textures: Record<string, string>;
    themes: SkinTheme[];
}

/** Represents an animation sample in a blend space. */
export interface BlendSample {
    /** Animation clip name. */
    clip: string;
    /** Sample coordinates in native blend-space axis order. */
    position: number[];
}

/** Represents native interpolation settings for one blend-space axis. */
export interface BlendInterpolation {
    /** Interpolation time in seconds. */
    interpolationTime?: number;
    /** Native interpolation type. */
    interpolationType?: string;
    dampingRatio?: number;
}

/** Represents an exported animation blend space. */
export interface BlendSpace {
    name: string;
    samples: BlendSample[];
    /** Interpolation settings in native axis order. */
    interpolation: BlendInterpolation[];
}

/** Represents an animation state transition definition. */
export interface AnimationTransition {
    /** Source state name. */
    from: string;
    /** Destination state name. */
    to: string;
    /** Configured blend duration in seconds. */
    duration: number;
    /** Native blend mode. */
    blendMode?: string;
}

/** Represents extracted animation graph metadata. */
export interface AnimationGraph {
    blendSpaces: BlendSpace[];
    transitions?: AnimationTransition[];
}

/** Represents a character's exported model and associated asset metadata. */
export interface CharacterModel {
    /** Model identifier used as the key in `models`. */
    id: string;
    /** Species name. */
    name: string;
    /** Package-relative GLB model path. */
    model: string;
    /** Key of the corresponding entry in `animationBanks`. */
    animationBank: string;
    animations: Animation[];
    animationGraph: AnimationGraph;
    /** GLB model file size in bytes. */
    bytes: number;
    displayName: string;
    /** Linear eye material color parameters indexed by normalized name. */
    eyeColors: Record<string, LinearColor>;
    /** Eye material scalar parameters indexed by normalized name. */
    eyeScalars: Record<string, number>;
    /** Package-relative eye texture paths indexed by normalized parameter name. */
    eyeTextures: Record<string, string>;
    /** Material roles indexed by normalized material name. */
    materialRoles: Record<string, string>;
    /** Morph target names as stored in the GLB. */
    morphTargets: string[];
    /** Extracted visual growth metadata, or null if unavailable. */
    nativeGrowth: NativeGrowth | null;
    /** Native opacity mask clipping threshold. */
    opacityMaskClipValue: number;
    /** Extracted scale curve keys, or null if unavailable. */
    scaleCurves: {
        ordinary: CurveKey[];
        prime: CurveKey[];
    } | null;
    /** Package-relative texture bindings indexed by normalized skin parameter name. */
    skinBindings: Record<string, { path: string }>;
    /** Linear skin material color parameters indexed by normalized name. */
    skinColors: Record<string, LinearColor>;
    /** Indicates masked opacity in the exported skin material settings. */
    skinMasked: boolean;
    skinPatterns: SkinPattern[];
    /** Skin material scalar parameters indexed by normalized name. */
    skinScalars: Record<string, number>;
    textures: Texture[];
}
