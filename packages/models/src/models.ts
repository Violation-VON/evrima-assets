export interface Texture {
    name: string;
    path: string;
}

export interface Animation {
    name: string;
    path: string;
    duration: number;
    additiveType?: number;
    refFrame?: number;
    refPosePath?: string;
    refPoseType?: number;
}

export interface LinearColor {
    r: number;
    g: number;
    b: number;
    a: number;
}

export interface CurveKey {
    time: number;
    value: number;
    arriveTangent: number;
    leaveTangent: number;
    arriveTangentWeight: number;
    leaveTangentWeight: number;
    interpMode: string;
    tangentMode: string;
    tangentWeightMode: string;
}

export interface NativeGrowth {
    curve: CurveKey[];
    morphs: Record<string, string>;
    flags: Record<string, boolean>;
}

export interface PaletteSection {
    key: string;
    texture: string;
}

export interface SkinTheme {
    key: string;
    value: {
        colorsBySection: PaletteSection[];
    };
}

export interface SkinPattern {
    name: string;
    nativeIndex: number;
    textures: Record<string, string>;
    themes: SkinTheme[];
}

export interface BlendSample {
    clip: string;
    position: number[];
}

export interface BlendInterpolation {
    interpolationTime?: number;
    interpolationType?: string;
    dampingRatio?: number;
}

export interface BlendSpace {
    name: string;
    samples: BlendSample[];
    interpolation: BlendInterpolation[];
}

export interface AnimationTransition {
    from: string;
    to: string;
    duration: number;
    blendMode?: string;
}

export interface AnimationGraph {
    blendSpaces: BlendSpace[];
    transitions?: AnimationTransition[];
}

export interface CharacterModel {
    id: string;
    name: string;
    model: string;
    animationBank: string;
    animations: Animation[];
    animationGraph: AnimationGraph;
    bytes: number;
    displayName: string;
    eyeColors: Record<string, LinearColor>;
    eyeScalars: Record<string, number>;
    eyeTextures: Record<string, string>;
    materialRoles: Record<string, string>;
    morphTargets: string[];
    nativeGrowth: NativeGrowth | null;
    opacityMaskClipValue: number;
    scaleCurves: {
        ordinary: CurveKey[];
        prime: CurveKey[];
    } | null;
    skinBindings: Record<string, { path: string }>;
    skinColors: Record<string, LinearColor>;
    skinMasked: boolean;
    skinPatterns: SkinPattern[];
    skinScalars: Record<string, number>;
    textures: Texture[];
}
