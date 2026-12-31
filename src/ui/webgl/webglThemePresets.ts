import * as THREE from 'three';
import { DEFAULT_THEME_ID, type ThemeId } from '../../domain/themes';
import { getClampedDevicePixelRatio } from './webglSupport';

export interface WebGLThemePreset {
  readonly id: ThemeId;
  readonly canvasDprCap: number;
  readonly pixelatedCanvas: boolean;
  readonly textureMinFilter: THREE.MinificationTextureFilter;
  readonly textureMagFilter: THREE.MagnificationTextureFilter;
  readonly generateMipmaps: boolean;
  readonly maxAnisotropy: number;
  readonly useClothNormalMap: boolean;
  readonly useClothRoughnessMap: boolean;
  readonly useJacketRoughnessMap: boolean;
  readonly usePaperBumpMap: boolean;
  readonly coverRoughness: number;
  readonly backCoverRoughness: number;
  readonly spineRoughness: number;
  readonly coverMetalness: number;
  readonly spineMetalness: number;
  readonly boardEdgeDarkHex: number;
  readonly boardEdgeLightHex: number;
  readonly ribbonColorHex: number;
  readonly ribbonRoughness: number;
  readonly ribbonMetalness: number;
  readonly displayFontFamily: string;
  readonly bodyFontFamily: string;
  readonly lighting: {
    readonly toneMappingExposure: number;
    readonly hemiSkyHex: number;
    readonly hemiGroundHex: number;
    readonly hemiIntensity: number;
    readonly ambientHex: number;
    readonly ambientIntensity: number;
    readonly keyHex: number;
    readonly keyIntensity: number;
    readonly pointHex: number;
    readonly pointIntensity: number;
    readonly rimHex: number;
    readonly rimIntensity: number;
  };
  readonly heroLighting: {
    readonly darkExposure: number;
    readonly darkHemiSkyHex: number;
    readonly darkHemiGroundHex: number;
    readonly darkHemiIntensity: number;
    readonly darkKeyHex: number;
    readonly darkKeyIntensity: number;
    readonly darkFillHex: number;
    readonly darkFillIntensity: number;
    readonly darkRimHex: number;
    readonly darkRimIntensity: number;
  };
}

const DARK_ACADEMIA_PRESET: WebGLThemePreset = {
  id: 'dark-academia',
  canvasDprCap: 2,
  pixelatedCanvas: false,
  textureMinFilter: THREE.LinearMipmapLinearFilter,
  textureMagFilter: THREE.LinearFilter,
  generateMipmaps: true,
  maxAnisotropy: 16,
  useClothNormalMap: true,
  useClothRoughnessMap: true,
  useJacketRoughnessMap: true,
  usePaperBumpMap: true,
  coverRoughness: 0.9,
  backCoverRoughness: 0.95,
  spineRoughness: 0.92,
  coverMetalness: 0.04,
  spineMetalness: 0.85,
  boardEdgeDarkHex: 0x261d17,
  boardEdgeLightHex: 0x3b3129,
  ribbonColorHex: 0x9e2a35,
  ribbonRoughness: 0.52,
  ribbonMetalness: 0.06,
  displayFontFamily: '"Cormorant Garamond", Georgia, serif',
  bodyFontFamily: 'system-ui, -apple-system, sans-serif',
  lighting: {
    toneMappingExposure: 1.08,
    hemiSkyHex: 0x3d291a,
    hemiGroundHex: 0x140b06,
    hemiIntensity: 0.95,
    ambientHex: 0x3d291a,
    ambientIntensity: 0.35,
    keyHex: 0xffdca8,
    keyIntensity: 1.85,
    pointHex: 0xffdca8,
    pointIntensity: 1.15,
    rimHex: 0xffe6c2,
    rimIntensity: 0.65,
  },
  heroLighting: {
    darkExposure: 1.1,
    darkHemiSkyHex: 0x4a3322,
    darkHemiGroundHex: 0x140b06,
    darkHemiIntensity: 0.72,
    darkKeyHex: 0xffdca8,
    darkKeyIntensity: 1.75,
    darkFillHex: 0x7c583a,
    darkFillIntensity: 0.5,
    darkRimHex: 0xffcf96,
    darkRimIntensity: 0.7,
  },
};

const PIXEL_RPG_PRESET: WebGLThemePreset = {
  id: 'pixel-rpg',
  canvasDprCap: 2,
  pixelatedCanvas: false,
  textureMinFilter: THREE.LinearMipmapLinearFilter,
  textureMagFilter: THREE.LinearFilter,
  generateMipmaps: true,
  maxAnisotropy: 16,
  useClothNormalMap: true,
  useClothRoughnessMap: true,
  useJacketRoughnessMap: true,
  usePaperBumpMap: true,
  coverRoughness: 0.9,
  backCoverRoughness: 0.95,
  spineRoughness: 0.92,
  coverMetalness: 0.04,
  spineMetalness: 0.85,
  boardEdgeDarkHex: 0x1e162b,
  boardEdgeLightHex: 0x3a2e52,
  ribbonColorHex: 0xf6c84c,
  ribbonRoughness: 0.52,
  ribbonMetalness: 0.06,
  displayFontFamily: 'Georgia, "Times New Roman", serif',
  bodyFontFamily: 'system-ui, -apple-system, sans-serif',
  lighting: {
    toneMappingExposure: 1.12,
    hemiSkyHex: 0x4e3b6e,
    hemiGroundHex: 0x1a1226,
    hemiIntensity: 1.05,
    ambientHex: 0x2e2144,
    ambientIntensity: 0.45,
    keyHex: 0xffd678,
    keyIntensity: 1.9,
    pointHex: 0xffb347,
    pointIntensity: 1.25,
    rimHex: 0x7c8cff,
    rimIntensity: 0.95,
  },
  heroLighting: {
    darkExposure: 1.12,
    darkHemiSkyHex: 0x523f73,
    darkHemiGroundHex: 0x181024,
    darkHemiIntensity: 0.85,
    darkKeyHex: 0xffd678,
    darkKeyIntensity: 1.85,
    darkFillHex: 0x5e4b82,
    darkFillIntensity: 0.55,
    darkRimHex: 0x7c8cff,
    darkRimIntensity: 0.95,
  },
};

const PRESETS: Record<ThemeId, WebGLThemePreset> = {
  'dark-academia': DARK_ACADEMIA_PRESET,
  'pixel-rpg': PIXEL_RPG_PRESET,
};

export function getWebGLThemePreset(
  themeId: ThemeId = DEFAULT_THEME_ID,
): WebGLThemePreset {
  return PRESETS[themeId] ?? DARK_ACADEMIA_PRESET;
}

export function computeThemePixelRatio(preset: WebGLThemePreset): number {
  if (preset.canvasDprCap < 1) {
    return preset.canvasDprCap;
  }
  return getClampedDevicePixelRatio(preset.canvasDprCap);
}
