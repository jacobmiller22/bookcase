import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  computeThemePixelRatio,
  getWebGLThemePreset,
} from '../webglThemePresets';

describe('webglThemePresets', () => {
  it('returns dark-academia preset with smooth PBR and serif typography', () => {
    const preset = getWebGLThemePreset('dark-academia');
    expect(preset.id).toBe('dark-academia');
    expect(preset.useClothNormalMap).toBe(true);
    expect(preset.textureMinFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(preset.textureMagFilter).toBe(THREE.LinearFilter);
    expect(preset.generateMipmaps).toBe(true);
    expect(preset.maxAnisotropy).toBe(16);
    expect(preset.canvasDprCap).toBe(2);
    expect(preset.pixelatedCanvas).toBe(false);
    expect(preset.lighting.keyHex).toBe(0xffdca8);
    expect(preset.ribbonColorHex).toBe(0x9e2a35);
    expect(preset.displayFontFamily).toContain('Cormorant Garamond');
    expect(computeThemePixelRatio(preset)).toBeGreaterThanOrEqual(1);
  });

  it('returns pixel-rpg preset preserving full-res crisp artwork with tavern torch + indigo rim lighting and quest-gold ribbon', () => {
    const preset = getWebGLThemePreset('pixel-rpg');
    expect(preset.id).toBe('pixel-rpg');
    expect(preset.useClothNormalMap).toBe(true);
    expect(preset.textureMinFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(preset.textureMagFilter).toBe(THREE.LinearFilter);
    expect(preset.generateMipmaps).toBe(true);
    expect(preset.maxAnisotropy).toBe(16);
    expect(preset.canvasDprCap).toBe(2);
    expect(preset.pixelatedCanvas).toBe(false);
    expect(preset.lighting.keyHex).toBe(0xffd678);
    expect(preset.lighting.pointHex).toBe(0xffb347);
    expect(preset.lighting.rimHex).toBe(0x7c8cff);
    expect(preset.boardEdgeDarkHex).toBe(0x1e162b);
    expect(preset.boardEdgeLightHex).toBe(0x3a2e52);
    expect(preset.ribbonColorHex).toBe(0xf6c84c);
    expect(preset.displayFontFamily).toContain('Georgia');
    expect(computeThemePixelRatio(preset)).toBeGreaterThanOrEqual(1);
  });
});
