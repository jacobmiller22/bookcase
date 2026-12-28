import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BookMesh } from '../bookGeometry';
import { BookTextureCache } from '../bookTextures';
import { getSharedProceduralTextures } from '../proceduralTextures';
import { getWebGLThemePreset } from '../webglThemePresets';
import { deriveFallbackBookPalette } from '../../components/book3dAppearance';

function getBoundingBoxOfBookBody(mesh: BookMesh): THREE.Box3 {
  mesh.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  // children[0..3] are frontCover, backCover, spine, pageBlock (excluding hidden ribbon)
  for (let i = 0; i < 4; i += 1) {
    box.expandByObject(mesh.pivot.children[i]);
  }
  return box;
}

describe('BookMesh', () => {
  it('positions bottom-center origin flush at y = 0 and center origin around y = 0', () => {
    const bottomMesh = new BookMesh({ originMode: 'bottom-center' });
    bottomMesh.setDimensions({ width: 120, height: 180, depth: 28 });

    const bottomBox = getBoundingBoxOfBookBody(bottomMesh);
    expect(bottomBox.min.y).toBeCloseTo(0, 3);
    expect(bottomBox.max.y).toBeCloseTo(180, 3);

    const centerMesh = new BookMesh({ originMode: 'center' });
    centerMesh.setDimensions({ width: 120, height: 180, depth: 28 });

    const centerBox = getBoundingBoxOfBookBody(centerMesh);
    expect(centerBox.min.y).toBeCloseTo(-90, 3);
    expect(centerBox.max.y).toBeCloseTo(90, 3);

    bottomMesh.dispose();
    centerMesh.dispose();
  });

  it('builds curved spine with outward -X normals and non-mirrored UVs', () => {
    const mesh = new BookMesh({ originMode: 'bottom-center' });
    mesh.setDimensions({ width: 120, height: 180, depth: 30 });

    const spineMesh = mesh.pivot.children[2] as THREE.Mesh;
    const geom = spineMesh.geometry;
    const pos = geom.getAttribute('position');
    const normal = geom.getAttribute('normal');
    const uv = geom.getAttribute('uv');

    expect(pos.count).toBeGreaterThan(10);

    // Every vertex normal on the curved spine should face outward toward -X
    for (let i = 0; i < normal.count; i += 1) {
      expect(normal.getX(i)).toBeLessThan(0);
    }

    // At bottom row (v = 0), u should increase monotonically as z goes from -depth/2 to +depth/2
    const rowCount = pos.count / 2;
    for (let i = 1; i < rowCount; i += 1) {
      expect(uv.getX(i)).toBeGreaterThan(uv.getX(i - 1));
      expect(pos.getZ(i)).toBeGreaterThan(pos.getZ(i - 1));
      expect(uv.getY(i)).toBeCloseTo(0, 5);
    }

    // Top row has v = 1
    expect(uv.getY(rowCount)).toBeCloseTo(1, 5);

    mesh.dispose();
  });

  it('recesses page block inside overhanging front and back cover boards', () => {
    const mesh = new BookMesh({ originMode: 'bottom-center' });
    mesh.setDimensions({ width: 120, height: 180, depth: 28 });

    const pageBlock = mesh.pivot.children[3] as THREE.Mesh;
    mesh.root.updateMatrixWorld(true);
    const pageBox = new THREE.Box3().setFromObject(pageBlock);

    expect(pageBox.min.y).toBeGreaterThanOrEqual(2);
    expect(pageBox.max.y).toBeLessThanOrEqual(178);
    expect(pageBox.max.x).toBeLessThanOrEqual(60 - 2);

    mesh.dispose();
  });

  it('toggles bookmark ribbon and shadow opacity/widthScale', () => {
    const mesh = new BookMesh({ showShadow: true });
    const ribbonMesh = mesh.pivot.children[4] as THREE.Mesh;
    expect(ribbonMesh.visible).toBe(false);

    mesh.setBookmarkRibbon(true);
    expect(ribbonMesh.visible).toBe(true);

    mesh.setShadowOpacity(0.75, 1.5);
    const shadowMat = mesh.shadowMesh.material as THREE.MeshBasicMaterial;
    expect(shadowMat.opacity).toBeCloseTo(0.75, 5);
    expect(mesh.shadowMesh.scale.x).toBeCloseTo(1.5, 5);
    expect(mesh.shadowMesh.visible).toBe(true);

    mesh.setShadowOpacity(0);
    expect(mesh.shadowMesh.visible).toBe(false);

    const noShadowMesh = new BookMesh({ showShadow: false });
    noShadowMesh.setShadowOpacity(0.8, 1.2);
    expect(noShadowMesh.shadowMesh.visible).toBe(false);

    mesh.dispose();
    noShadowMesh.dispose();
  });

  it('disposes per-instance resources without disposing shared procedural textures', () => {
    const shared = getSharedProceduralTextures();
    const clothSpy = vi.spyOn(shared.clothNormalMap, 'dispose');
    const paperSpy = vi.spyOn(shared.paperEdgeColorMap, 'dispose');
    const shadowSpy = vi.spyOn(shared.contactShadowMap, 'dispose');

    const cache = new BookTextureCache(4);
    const bundle = cache.acquire(
      {
        title: 'The Secret History',
        authors: ['Donna Tartt'],
        publishedYear: 1992,
        pageCount: 559,
        resolvedCoverUrl: null,
        palette: deriveFallbackBookPalette('The Secret History'),
        width: 120,
        height: 180,
        depth: 32,
        tone: 'dark',
      },
      4,
      () => {},
    );

    const mesh = new BookMesh();
    mesh.applyTextures(bundle, 'dark');
    mesh.dispose();

    expect(clothSpy).not.toHaveBeenCalled();
    expect(paperSpy).not.toHaveBeenCalled();
    expect(shadowSpy).not.toHaveBeenCalled();

    cache.dispose();
    vi.restoreAllMocks();
  });

  it('applies theme style to update board edge, ribbon color, roughness/metalness, and cloth/bump maps', () => {
    const mesh = new BookMesh();
    const shared = getSharedProceduralTextures();

    const pixelPreset = getWebGLThemePreset('pixel-rpg');
    mesh.applyThemeStyle(pixelPreset);

    const frontMat = (mesh.pivot.children[0] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial[];
    const spineMat = (mesh.pivot.children[2] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    const pageMat = (mesh.pivot.children[3] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    const ribbonMat = (mesh.pivot.children[4] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;

    expect(frontMat[0]?.color.getHex()).toBe(pixelPreset.boardEdgeDarkHex);
    expect(frontMat[4]?.roughnessMap).toBe(shared.jacketRoughnessMap);
    expect(spineMat.normalMap).toBe(shared.clothNormalMap);
    expect(spineMat.roughnessMap).toBe(shared.clothRoughnessMap);
    expect(pageMat.bumpMap).toBe(shared.paperEdgeBumpMap);
    expect(ribbonMat.color.getHex()).toBe(pixelPreset.ribbonColorHex);

    mesh.applyThemeStyle({
      ...pixelPreset,
      useClothNormalMap: false,
      useClothRoughnessMap: false,
      useJacketRoughnessMap: false,
      usePaperBumpMap: false,
    });
    expect(frontMat[4]?.roughnessMap).toBeNull();
    expect(spineMat.normalMap).toBeNull();
    expect(spineMat.roughnessMap).toBeNull();
    expect(pageMat.bumpMap).toBeNull();

    const academiaPreset = getWebGLThemePreset('dark-academia');
    mesh.applyThemeStyle(academiaPreset);

    expect(frontMat[0]?.color.getHex()).toBe(academiaPreset.boardEdgeDarkHex);
    expect(frontMat[4]?.roughnessMap).toBe(shared.jacketRoughnessMap);
    expect(spineMat.normalMap).toBe(shared.clothNormalMap);
    expect(spineMat.roughnessMap).toBe(shared.clothRoughnessMap);
    expect(pageMat.bumpMap).toBe(shared.paperEdgeBumpMap);
    expect(ribbonMat.color.getHex()).toBe(academiaPreset.ribbonColorHex);

    mesh.dispose();
  });
});
