import type {
    CharacterModel,
    LinearColor,
    SkinPattern,
    SkinTheme,
    Texture,
} from "@evrima-assets/models";
import type { ColorName, Palette, RGB } from "./palette";
import * as THREE from "three";
import { adultGrowth, growthAnchors } from "../viewer/growth";

const textureAt = (entry: CharacterModel, path: string | undefined) =>
    path ? entry.textures.find((texture) => texture.path === path) : null;
const stages = ["adult", "juvenile", "hatchling"] as const;
type Stage = (typeof stages)[number];
interface Pattern
    extends Omit<SkinPattern, "nativeIndex" | "textures" | "themes">,
        Partial<Record<Stage, Texture | null>> {
    nativeIndex: number | null;
    themes?: SkinTheme[];
}
function patterns(entry: CharacterModel): Pattern[] {
    if (entry.skinPatterns?.length) {
        return entry.skinPatterns.map((pattern) => ({
            ...pattern,
            ...Object.fromEntries(
                stages.map((stage) => [
                    stage,
                    textureAt(entry, pattern.textures[stage]),
                ]),
            ),
        }));
    }
    const fallback = Object.fromEntries(
        stages.map((stage) => [
            stage,
            textureAt(
                entry,
                entry.skinBindings?.[stage + "BaseColorOverlay"]?.path,
            ),
        ]),
    );
    return fallback.adult
        ? [{ name: "Material default", nativeIndex: null, ...fallback }]
        : [];
}
function nativePatternIndex(pattern: Pattern | null | undefined) {
    return pattern?.nativeIndex ?? null;
}
function choosePattern(entry: CharacterModel, stage: Stage, index: number) {
    return patterns(entry)[index]?.[stage];
}
// Keep the raw masks resident on the GPU. Recolour directly in linear RGB
// in the fragment shader instead of creating and uploading CPU-baked canvases.
const declarations = /* glsl */ `
uniform float evrimaEnabled;
uniform float evrimaRedChannel;
uniform sampler2D evrimaHatchlingPattern;
uniform sampler2D evrimaJuvenilePattern;
uniform sampler2D evrimaAdultPattern;
uniform float evrimaGrowth;
uniform float evrimaIsFemale;
uniform float evrimaJuvenilePoint;
uniform sampler2D evrimaRac;
uniform sampler2D evrimaTmc;
uniform float evrimaMaskedTmc;
uniform sampler2D evrimaDetailNormal;
uniform float evrimaDetailScale;
uniform float evrimaDetailEnabled;
uniform vec3 evrimaBody;
uniform vec3 evrimaFlank;
uniform vec3 evrimaBelly;
uniform vec3 evrimaMarkings;
uniform vec3 evrimaDisplay;
uniform vec3 evrimaDetail;
uniform vec3 evrimaTeeth;
uniform vec3 evrimaMouth;
uniform vec3 evrimaClaws;
`;
const decodePattern = /* glsl */ `
vec3 evrimaDecode(vec3 mask) {
  // Ignore a channel when the native pattern has no corresponding layers.
  // This also handles two-colour green/cyan masks without a special decoder.
  mask.r *= evrimaRedChannel;
  // Normalise non-black region hues before blending adjacent layers.
  float peak = max(mask.r, max(mask.g, mask.b));
  vec3 hue = mask / max(peak, 0.00001);
  // Merge the display layer into the markings region for females.
  vec3 display = mix(evrimaDisplay, evrimaMarkings, evrimaIsFemale);
  vec3 low = mix(mix(evrimaBody, display, hue.r),
                 mix(evrimaBelly, evrimaDetail, hue.r), hue.g);
  vec3 high = mix(mix(evrimaFlank, evrimaMarkings, hue.r),
                  evrimaBody, hue.g);
  return mix(evrimaBody, mix(low, high, hue.b), smoothstep(0.0, 16.0/255.0, peak));
}
`;
const mapFragment = /* glsl */ `
#ifdef USE_MAP
  if (evrimaEnabled > 0.5) {
    // Blend the decoded colours, not the RGB region identifiers.
    vec3 juvenile = evrimaDecode(texture2D(evrimaJuvenilePattern, vMapUv).rgb);
    vec3 skin;
    if (evrimaGrowth < evrimaJuvenilePoint) {
      vec3 hatchling = evrimaDecode(texture2D(evrimaHatchlingPattern, vMapUv).rgb);
      skin = mix(hatchling, juvenile, smoothstep(0.0, evrimaJuvenilePoint, evrimaGrowth));
    } else {
      vec3 adult = evrimaDecode(texture2D(evrimaAdultPattern, vMapUv).rgb);
      skin = mix(juvenile, adult, smoothstep(evrimaJuvenilePoint, ${adultGrowth}, evrimaGrowth));
    }
    vec4 maskSample = texture2D(evrimaTmc, vMapUv);
    if (evrimaMaskedTmc > 0.5) diffuseColor.a *= maskSample.a;
    vec3 tmc = maskSample.rgb;
    if (evrimaMaskedTmc > 0.5) {
      // Masked materials use secondary colours (magenta/cyan) on ordinary
      // skin. Only the excess of a primary channel identifies a TMC region.
      // Subtracting the competing channels preserves smooth mask boundaries.
      tmc = max(tmc - max(tmc.gbr, tmc.brg), vec3(0.0));
    }
    skin = mix(skin, evrimaTeeth, tmc.r);
    skin = mix(skin, evrimaMouth, tmc.g);
    skin = mix(skin, evrimaClaws, tmc.b);
    vec3 rac = texture2D(evrimaRac, vMapUv).rgb;
    diffuseColor.rgb *= skin * (0.38 + 0.62 * rac.g * rac.b);
  } else {
    #include <map_fragment>
  }
#endif
`;

function solidTexture(value: number) {
    const t = new THREE.DataTexture(
        new Uint8Array([value, value, value, 255]),
        1,
        1,
    );
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
}
// The cooked export exposes eye textures and material parameters, not the
// complete Unreal eye graph. Reconstruct the visible iris/pupil/sclera layers.
const eyeDeclarations = /* glsl */ `
uniform sampler2D evrimaPupilMap;
uniform vec3 evrimaIrisPrimary;
uniform vec3 evrimaIrisSecondary;
uniform vec3 evrimaSclera;
uniform float evrimaIrisScale;
uniform float evrimaPupilScale;
uniform float evrimaIrisOutline;
`;
const eyeFragment = /* glsl */ `
#ifdef USE_MAP
  vec2 centred=vMapUv-vec2(0.5);
  vec2 irisUv=centred/max(evrimaIrisScale,0.01)+vec2(0.5);
  vec3 irisDetail=texture2D(map,irisUv).rgb;
  float radius=length(irisUv-vec2(0.5));
  float irisMask=1.0-smoothstep(0.475,0.5,radius);
  float detail=clamp(irisDetail.g*2.0,0.0,1.0);
  vec3 iris=mix(evrimaIrisPrimary,evrimaIrisSecondary,detail);
  iris*=mix(0.45,1.0,clamp(irisDetail.r*2.0,0.0,1.0));
  iris*=mix(0.35,1.0,1.0-smoothstep(evrimaIrisOutline*0.5,0.5,radius));
  vec3 eye=mix(evrimaSclera,iris,irisMask);
  // The exported pupil masks have a neutral 0.5 exterior and a dark
  // pupil in the red channel; preserve each texture's native shape.
  vec2 pupilUv=centred/max(evrimaPupilScale,0.01)+vec2(0.5);
  float pupilSample=texture2D(evrimaPupilMap,pupilUv).r;
  float pupil=(1.0-smoothstep(0.05,0.40,pupilSample))*irisMask;
  diffuseColor.rgb*=mix(eye,vec3(0.002),pupil);
#else
  #include <map_fragment>
#endif
`;
function eyeColour(value: LinearColor | undefined, fallback: RGB): RGB {
    return value && [value.r, value.g, value.b].every(Number.isFinite)
        ? [value.r, value.g, value.b]
        : fallback;
}
function eyeScalar(value: number, fallback: number) {
    return Number.isFinite(value) && value > 0
        ? THREE.MathUtils.clamp(value, 0.01, 0.99)
        : fallback;
}
const paletteKeys: Record<string, ColorName> = {
    evrimaBody: "body",
    evrimaFlank: "flank",
    evrimaBelly: "underbelly",
    evrimaMarkings: "markings",
    evrimaDisplay: "maleDisplay",
    evrimaDetail: "detail",
    evrimaTeeth: "teeth",
    evrimaMouth: "mouth",
    evrimaClaws: "claws",
};

class SkinPreview {
    private readonly entry: CharacterModel;
    private readonly renderer: THREE.WebGLRenderer;
    private readonly url: (path: string) => string;
    private readonly loader: THREE.TextureLoader;
    private readonly cache: Map<string, Promise<THREE.Texture | null>>;
    private disposed: boolean;
    private readonly black: THREE.DataTexture;
    private readonly white: THREE.DataTexture;
    private readonly uniforms: Record<string, THREE.IUniform>;
    private readonly eyeUniforms: Record<string, THREE.IUniform>;
    constructor(
        entry: CharacterModel,
        renderer: THREE.WebGLRenderer,
        url: (path: string) => string,
        palette: Palette,
    ) {
        this.entry = entry;
        this.renderer = renderer;
        this.url = url;
        this.loader = new THREE.TextureLoader();
        this.cache = new Map();
        this.disposed = false;
        this.black = solidTexture(0);
        this.white = solidTexture(255);
        this.uniforms = {
            evrimaEnabled: { value: 1 },
            evrimaRedChannel: { value: 0 },
            evrimaHatchlingPattern: { value: this.black },
            evrimaJuvenilePattern: { value: this.black },
            evrimaAdultPattern: { value: this.black },
            evrimaGrowth: { value: 0.75 },
            evrimaJuvenilePoint: { value: 0.33 },
            evrimaIsFemale: { value: 0 },
            evrimaRac: { value: this.white },
            evrimaTmc: { value: this.black },
            evrimaMaskedTmc: { value: entry.skinMasked ? 1 : 0 },
            evrimaDetailNormal: { value: this.black },
            evrimaDetailScale: { value: 1 },
            evrimaDetailEnabled: { value: 0 },
        };
        for (const key of Object.keys(paletteKeys))
            this.uniforms[key] = { value: new THREE.Vector3() };
        const colors = entry.eyeColors ?? {},
            scalars = entry.eyeScalars ?? {};
        this.eyeUniforms = {
            evrimaPupilMap: { value: this.white },
            evrimaIrisPrimary: { value: new THREE.Vector3(...palette.eyes) },
            evrimaIrisSecondary: {
                value: new THREE.Vector3(
                    ...eyeColour(colors.colorIrisSecondary, palette.eyes),
                ),
            },
            evrimaSclera: {
                value: new THREE.Vector3(
                    ...eyeColour(colors.colorSclera, [0.015, 0.015, 0.015]),
                ),
            },
            evrimaIrisScale: { value: eyeScalar(scalars.irisScale, 0.6) },
            evrimaPupilScale: { value: eyeScalar(scalars["pupilScale"], 0.4) },
            evrimaIrisOutline: {
                value: eyeScalar(scalars.irisOutlineScale, 0.8),
            },
        };
        this.setPalette(palette);
    }
    setPalette(palette: Palette) {
        for (const [uniform, key] of Object.entries(paletteKeys))
            this.uniforms[uniform].value.fromArray(palette[key]);
        this.eyeUniforms.evrimaIrisPrimary.value.fromArray(palette.eyes);
    }
    texture(asset: Texture | null | undefined): Promise<THREE.Texture | null> {
        if (!asset || this.disposed) return Promise.resolve(null);
        if (!this.cache.has(asset.path)) {
            const promise = this.loader
                .loadAsync(this.url(asset.path))
                .then((t) => {
                    if (this.disposed) {
                        t.dispose();
                        return null;
                    }
                    t.flipY = false;
                    t.colorSpace = THREE.NoColorSpace;
                    // Force upload before the growth control becomes interactive.
                    this.renderer.initTexture(t);
                    return t;
                })
                .catch((e) => {
                    console.warn("Skin texture unavailable:", asset.name, e);
                    return null;
                });
            this.cache.set(asset.path, promise);
        }
        return this.cache.get(asset.path)!;
    }
    async prepare(index: number) {
        const entry = this.entry;
        if (this.disposed) return null;
        const referenced = (key: string) =>
            textureAt(entry, entry.skinBindings?.[key]?.path);
        const normal = referenced("baseNormalMap");
        const rac = referenced("baseRoughAlbedoCavityMap");
        const tmc = referenced("baseMask");
        const detail = referenced("detailNormalMap");
        const detailScale = Number(entry.skinScalars?.detailScale);
        const point = Number(entry.skinScalars?.hatchlingToJuvenilePoint);
        const juvenilePoint =
            Number.isFinite(point) && point > 0 && point < adultGrowth
                ? point
                : growthAnchors.juvenile;
        const pattern = patterns(entry)[index];
        const sections = new Set(
            (pattern?.themes ?? []).flatMap((t) =>
                (t.value?.colorsBySection ?? []).map((c) =>
                    c.key.toLowerCase(),
                ),
            ),
        );
        const redChannel =
            !sections.size ||
            ["male display", "markings", "accents", "accent", "detail"].some(
                (section) => sections.has(section),
            );
        const sources = stages.map((stage) => {
            const key = stage + "BaseColorOverlay";
            return choosePattern(entry, stage, index) ?? referenced(key);
        });
        const eyeReference = (key: string) =>
            textureAt(entry, entry.eyeTextures?.[key]);
        const [
            normalMap,
            racMap,
            tmcMap,
            detailMap,
            irisMap,
            pupilMap,
            ...maps
        ] = await Promise.all([
            this.texture(normal),
            this.texture(rac),
            this.texture(tmc),
            this.texture(detail),
            this.texture(eyeReference("irisTexture")),
            this.texture(eyeReference("pupilTexture")),
            ...sources.map((t) => this.texture(t)),
        ]);
        if (detailMap) {
            detailMap.wrapS = detailMap.wrapT = THREE.RepeatWrapping;
            detailMap.needsUpdate = true;
            this.renderer.initTexture(detailMap);
        }
        if (this.disposed) return null;
        return {
            normalMap,
            racMap,
            tmcMap,
            detailMap,
            irisMap,
            pupilMap,
            redChannel,
            detailScale:
                Number.isFinite(detailScale) && detailScale > 0
                    ? detailScale
                    : 1,
            juvenilePoint,
            variants: Object.fromEntries(
                stages.map((stage, i) => [stage, maps[i]]),
            ),
        };
    }
    installEye(material: THREE.MeshStandardMaterial) {
        if (material.userData.evrimaEyeShader) return;
        const uniforms = this.eyeUniforms;
        material.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.fragmentShader =
                eyeDeclarations +
                shader.fragmentShader.replace(
                    "#include <map_fragment>",
                    eyeFragment,
                );
        };
        material.customProgramCacheKey = () => "evrima-eye-v1";
        material.userData.evrimaEyeShader = true;
        material.needsUpdate = true;
    }
    install(material: THREE.MeshStandardMaterial) {
        if (material.userData.role === "eyes" || material.userData.evrimaShader)
            return;
        const uniforms = this.uniforms;
        material.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.fragmentShader =
                declarations +
                decodePattern +
                shader.fragmentShader
                    .replace("#include <map_fragment>", mapFragment)
                    .replace(
                        "#include <roughnessmap_fragment>",
                        THREE.ShaderChunk.roughnessmap_fragment.replace(
                            "texelRoughness.g",
                            "(evrimaEnabled > 0.5 ? texelRoughness.r : texelRoughness.g)",
                        ),
                    )
                    .replace(
                        "#include <normal_fragment_maps>",
                        THREE.ShaderChunk.normal_fragment_maps.replace(
                            "mapN.xy *= normalScale;",
                            `mapN.xy *= normalScale;
          if(evrimaEnabled > 0.5 && evrimaDetailEnabled > 0.5){
            vec3 detailN = texture2D(evrimaDetailNormal, vNormalMapUv * evrimaDetailScale).xyz * 2.0 - 1.0;
            mapN = normalize(vec3(mapN.xy + detailN.xy * 0.35,mapN.z * max(0.1,detailN.z)));
          }`,
                        ),
                    );
        };
        material.customProgramCacheKey = () => "evrima-mask-v10-sex";
        material.userData.evrimaShader = true;
        material.needsUpdate = true;
    }
    setSex(female: boolean) {
        this.uniforms.evrimaIsFemale.value = female ? 1 : 0;
    }
    setGrowth(growth: number) {
        this.uniforms.evrimaGrowth.value = THREE.MathUtils.clamp(growth, 0, 1);
    }
    show(
        prepared: Awaited<ReturnType<SkinPreview["prepare"]>>,
        growth: number,
        materials: ReadonlySet<THREE.MeshStandardMaterial>,
        palette: Palette,
    ) {
        if (this.disposed || !prepared) return;
        const { adult, juvenile, hatchling } = prepared.variants;
        this.setPalette(palette);
        this.setGrowth(growth);
        this.uniforms.evrimaEnabled.value = 1;
        this.uniforms.evrimaRedChannel.value = prepared.redChannel ? 1 : 0;
        this.uniforms.evrimaJuvenilePoint.value = prepared.juvenilePoint;
        this.uniforms.evrimaAdultPattern.value =
            adult ?? juvenile ?? hatchling ?? this.black;
        this.uniforms.evrimaJuvenilePattern.value =
            juvenile ?? adult ?? hatchling ?? this.black;
        this.uniforms.evrimaHatchlingPattern.value =
            hatchling ?? juvenile ?? adult ?? this.black;
        this.uniforms.evrimaRac.value = prepared.racMap ?? this.white;
        this.uniforms.evrimaTmc.value = prepared.tmcMap ?? this.black;
        this.uniforms.evrimaDetailNormal.value =
            prepared.detailMap ?? this.black;
        this.uniforms.evrimaDetailScale.value = prepared.detailScale;
        this.uniforms.evrimaDetailEnabled.value = prepared.detailMap ? 1 : 0;
        for (const mat of materials) {
            const eye = mat.userData.role === "eyes";
            const texturedEye = eye && prepared.irisMap && prepared.pupilMap;
            if (texturedEye) {
                this.eyeUniforms.evrimaPupilMap.value = prepared.pupilMap;
                this.installEye(mat);
            } else this.install(mat);
            const color: RGB = eye && !texturedEye ? palette.eyes : [1, 1, 1];
            mat.color.setRGB(...color);
            const map = eye
                ? texturedEye
                    ? prepared.irisMap
                    : null
                : this.black;
            const normal = eye ? null : prepared.normalMap;
            const rough = eye ? null : prepared.racMap;
            const changed =
                !!mat.map !== !!map ||
                (mat.isMeshStandardMaterial &&
                    (!!mat.normalMap !== !!normal ||
                        !!mat.roughnessMap !== !!rough));
            mat.map = map;
            if (
                !eye &&
                this.entry.skinMasked &&
                Number.isFinite(this.entry.opacityMaskClipValue)
            ) {
                mat.alphaTest = this.entry.opacityMaskClipValue;
            }
            if (mat.isMeshStandardMaterial) {
                mat.normalMap = normal;
                mat.roughnessMap = rough;
                mat.roughness = eye ? 0.38 : 0.96;
                mat.metalness = 0;
            }
            if (changed) mat.needsUpdate = true;
        }
    }
    dispose() {
        this.disposed = true;
        this.black.dispose();
        this.white.dispose();
        for (const p of this.cache.values()) p.then((t) => t?.dispose());
        this.cache.clear();
    }
}

export { nativePatternIndex, patterns, SkinPreview };
