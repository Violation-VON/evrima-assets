import { characterData, animationBankData, sharedTextureData } from './generated/characters.js';

export type Diet = 'herbivore' | 'omnivore' | 'carnivore';
export interface Texture { name: string; path: string }
export interface Animation {
    name: string;
    path: string;
    duration: number;
    additiveType?: number;
    refFrame?: number;
    refPosePath?: string;
    refPoseType?: number;
}
export interface Colour { R: number; G: number; B: number; A: number; Hex: string }
export interface CurveKey {
    Time: number;
    Value: number;
    ArriveTangent: number;
    LeaveTangent: number;
    ArriveTangentWeight: number;
    LeaveTangentWeight: number;
    InterpMode: string;
    TangentMode: string;
    TangentWeightMode: string;
}
export interface NativeGrowth {
    curve: CurveKey[];
    morphs: Record<string, string>;
    flags: Record<string, boolean>;
}
export interface SkinPattern {
    name: string;
    nativeIndex: number;
    textures: Record<string, string>;
    themes: { Key: string; Value: { ColorsBySection: { Key: string; texture: string }[] } }[];
}
export interface BlendSpace {
    name: string;
    samples: { clip: string; position: number[] }[];
    interpolation: { InterpolationTime?: number; InterpolationType?: string; DampingRatio?: number }[];
}
export interface AnimationGraph {
    blendSpaces: BlendSpace[];
    transitions?: { from: string; to: string; duration: number; blendMode?: string }[];
}
export interface CharacterModel {
    id: string;
    model: string;
    animationBank: string;
    animations: Animation[];
    animationGraph: AnimationGraph;
    bytes: number;
    displayName: string;
    eyeColors: Record<string, Colour>;
    eyeScalars: Record<string, number>;
    eyeTextures: Record<string, string>;
    materialRoles: Record<string, string>;
    morphTargets: string[];
    nativeGrowth: NativeGrowth | null;
    opacityMaskClipValue: number;
    scaleCurves: { ordinary: CurveKey[]; prime: CurveKey[] } | null;
    skinBindings: Record<string, { path: string }>;
    skinColors: Record<string, Colour>;
    skinMasked: boolean;
    skinPatterns: SkinPattern[];
    skinScalars: Record<string, number>;
    textures: Texture[];
}
export interface Character extends Partial<CharacterModel> {
    name: string;
    diet: Diet;
}
export const animationBanks: Record<string, Animation[]> = animationBankData;
export const sharedTextures: Texture[] = sharedTextureData;
export const characters: Record<string, Character> = characterData;
