import * as THREE from 'three';
import { DEFAULT_THEME_ID } from '../../domain/themes';
import type { BookTextureBundle } from './bookTextures';
import { getSharedProceduralTextures } from './proceduralTextures';
import {
  type WebGLThemePreset,
  getWebGLThemePreset,
} from './webglThemePresets';

export interface BookMeshDimensions {
  readonly width: number; // cover width in CSS px (1 world unit = 1 CSS px)
  readonly height: number; // book height in CSS px
  readonly depth: number; // spine thickness in CSS px
}

const OVERHANG_Y = 2.2;
const OVERHANG_X = 2.5;

function createCurvedSpineGeometry(
  width: number,
  height: number,
  depth: number,
  yCenter: number,
): THREE.BufferGeometry {
  const zSegments = 16;
  const ySegments = 1;
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  const halfHeight = height / 2;
  const spineBulge = Math.max(1.5, depth * 0.14);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= ySegments; iy += 1) {
    const v = iy / ySegments;
    const y = yCenter - halfHeight + v * height;

    for (let iz = 0; iz <= zSegments; iz += 1) {
      const u = iz / zSegments;
      const theta = u * Math.PI;
      const z = -halfDepth * Math.cos(theta);
      const frenchGroove =
        0.45 *
        (Math.exp(-Math.pow((u - 0.09) / 0.035, 2)) +
          Math.exp(-Math.pow((u - 0.91) / 0.035, 2)));
      const x = -halfWidth - spineBulge * Math.sin(theta) + frenchGroove;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const rowStride = zSegments + 1;
  for (let iy = 0; iy < ySegments; iy += 1) {
    for (let iz = 0; iz < zSegments; iz += 1) {
      const a = iy * rowStride + iz;
      const b = a + 1;
      const c = a + rowStride + 1;
      const d = a + rowStride;

      // Counter-clockwise winding for outward (-X) normals
      indices.push(a, b, c, a, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createBookmarkRibbonGeometry(
  width: number,
  height: number,
  depth: number,
  yCenter: number,
): THREE.BufferGeometry {
  const ribbonWidth = Math.max(5, Math.min(9, width * 0.065));
  const halfRW = ribbonWidth / 2;
  const xCenter = Math.max(-width * 0.1, Math.min(width * 0.2, width * 0.08));
  const topPageY = yCenter + height / 2 - OVERHANG_Y;
  const peakY = yCenter + height / 2 + 4.5;
  const frontZ = depth / 2 + 0.6;
  const tailBottomY = yCenter + height / 2 - Math.min(26, height * 0.16);
  const notchY = tailBottomY + 4.2;

  // Strip goes from inside top of page block -> arches over top -> hangs down front with V-notch
  const positions = new Float32Array([
    // Top-inside to peak
    xCenter - halfRW, topPageY, 0,
    xCenter + halfRW, topPageY, 0,
    xCenter + halfRW, peakY, frontZ * 0.45,
    xCenter - halfRW, peakY, frontZ * 0.45,
    // Peak to front top
    xCenter - halfRW, peakY - 1.5, frontZ,
    xCenter + halfRW, peakY - 1.5, frontZ,
    // Front hanging tail with V-notch at bottom
    xCenter - halfRW, tailBottomY, frontZ,
    xCenter, notchY, frontZ,
    xCenter + halfRW, tailBottomY, frontZ,
  ]);

  const indices = [
    0, 1, 2, 0, 2, 3,
    3, 2, 5, 3, 5, 4,
    4, 5, 7,
    4, 7, 6,
    5, 8, 7,
  ];

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export class BookMesh {
  readonly root: THREE.Group;
  readonly pivot: THREE.Group;
  readonly shadowMesh: THREE.Mesh;

  private readonly originMode: 'bottom-center' | 'center';
  private readonly showShadow: boolean;

  private readonly frontCoverMesh: THREE.Mesh;
  private readonly backCoverMesh: THREE.Mesh;
  private readonly spineMesh: THREE.Mesh;
  private readonly pageBlockMesh: THREE.Mesh;
  private readonly ribbonMesh: THREE.Mesh;

  private readonly frontCoverMaterial: THREE.MeshStandardMaterial;
  private readonly backCoverMaterial: THREE.MeshStandardMaterial;
  private readonly boardEdgeMaterial: THREE.MeshStandardMaterial;
  private readonly spineMaterial: THREE.MeshStandardMaterial;
  private readonly pageBlockMaterial: THREE.MeshStandardMaterial;
  private readonly ribbonMaterial: THREE.MeshStandardMaterial;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;

  private currentDims: BookMeshDimensions = { width: 120, height: 180, depth: 26 };
  private currentTone: 'dark' | 'light' = 'dark';
  private currentPreset: WebGLThemePreset = getWebGLThemePreset(DEFAULT_THEME_ID);

  constructor(options?: {
    readonly originMode?: 'bottom-center' | 'center';
    readonly showShadow?: boolean;
  }) {
    this.originMode = options?.originMode ?? 'bottom-center';
    this.showShadow = options?.showShadow ?? true;

    this.root = new THREE.Group();
    this.pivot = new THREE.Group();
    this.root.add(this.pivot);

    const shared = getSharedProceduralTextures();

    this.frontCoverMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughnessMap: shared.jacketRoughnessMap,
      roughness: 0.9,
      metalness: 0.04,
    });

    this.backCoverMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughnessMap: shared.jacketRoughnessMap,
      roughness: 0.95,
      metalness: 0.03,
    });

    this.boardEdgeMaterial = new THREE.MeshStandardMaterial({
      color: 0x261d17,
      roughness: 0.88,
      metalness: 0.02,
    });

    this.spineMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: shared.clothNormalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: shared.clothRoughnessMap,
      roughness: 0.92,
      metalness: 0.85,
    });

    this.pageBlockMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: shared.paperEdgeColorMap,
      bumpMap: shared.paperEdgeBumpMap,
      bumpScale: 0.35,
      roughness: 0.92,
      metalness: 0.0,
    });

    this.ribbonMaterial = new THREE.MeshStandardMaterial({
      color: 0x9e2a35,
      roughness: 0.52,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });

    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: shared.contactShadowMap,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });

    const frontMaterials = [
      this.boardEdgeMaterial,
      this.boardEdgeMaterial,
      this.boardEdgeMaterial,
      this.boardEdgeMaterial,
      this.frontCoverMaterial,
      this.boardEdgeMaterial,
    ];

    const backMaterials = [
      this.boardEdgeMaterial,
      this.boardEdgeMaterial,
      this.boardEdgeMaterial,
      this.boardEdgeMaterial,
      this.boardEdgeMaterial,
      this.backCoverMaterial,
    ];

    this.frontCoverMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      frontMaterials,
    );
    this.backCoverMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      backMaterials,
    );
    this.spineMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      this.spineMaterial,
    );
    this.pageBlockMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      this.pageBlockMaterial,
    );
    this.ribbonMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      this.ribbonMaterial,
    );
    this.ribbonMesh.visible = false;

    this.pivot.add(
      this.frontCoverMesh,
      this.backCoverMesh,
      this.spineMesh,
      this.pageBlockMesh,
      this.ribbonMesh,
    );

    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMaterial);
    this.shadowMesh.position.y = 0.2;
    this.shadowMesh.visible = this.showShadow;
    this.root.add(this.shadowMesh);

    this.setDimensions(this.currentDims);
  }

  setDimensions(dims: BookMeshDimensions): void {
    const width = Math.max(20, dims.width);
    const height = Math.max(40, dims.height);
    const depth = Math.max(10, dims.depth);

    this.currentDims = { width, height, depth };

    const yCenter = this.originMode === 'bottom-center' ? height / 2 : 0;
    const boardThickness = Math.min(
      depth * 0.2,
      Math.max(1.6, depth * 0.07),
    );

    // Front cover board (+Z)
    this.frontCoverMesh.geometry.dispose();
    this.frontCoverMesh.geometry = new THREE.BoxGeometry(
      width,
      height,
      boardThickness,
    );
    this.frontCoverMesh.position.set(
      0,
      yCenter,
      depth / 2 - boardThickness / 2,
    );

    // Back cover board (-Z)
    this.backCoverMesh.geometry.dispose();
    this.backCoverMesh.geometry = new THREE.BoxGeometry(
      width,
      height,
      boardThickness,
    );
    this.backCoverMesh.position.set(
      0,
      yCenter,
      -depth / 2 + boardThickness / 2,
    );

    // Curved spine (-X)
    this.spineMesh.geometry.dispose();
    this.spineMesh.geometry = createCurvedSpineGeometry(
      width,
      height,
      depth,
      yCenter,
    );

    // Recessed cream page block
    const pageWidth = Math.max(4, width - OVERHANG_X);
    const pageHeight = Math.max(8, height - OVERHANG_Y * 2);
    const pageDepth = Math.max(2, depth - boardThickness * 2);
    this.pageBlockMesh.geometry.dispose();
    this.pageBlockMesh.geometry = new THREE.BoxGeometry(
      pageWidth,
      pageHeight,
      pageDepth,
    );
    this.pageBlockMesh.position.set(-OVERHANG_X / 2, yCenter, 0);

    // Bookmark ribbon
    this.ribbonMesh.geometry.dispose();
    this.ribbonMesh.geometry = createBookmarkRibbonGeometry(
      width,
      height,
      depth,
      yCenter,
    );

    // Contact shadow plane
    const shadowWidth = Math.max(depth * 1.9, 32);
    const shadowDepth = Math.max(width * 1.15, 48);
    this.shadowMesh.geometry.dispose();
    const shadowGeo = new THREE.PlaneGeometry(shadowWidth, shadowDepth);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadowMesh.geometry = shadowGeo;
  }

  applyThemeStyle(preset: WebGLThemePreset): void {
    this.currentPreset = preset;
    const shared = getSharedProceduralTextures();

    this.frontCoverMaterial.roughnessMap = preset.useJacketRoughnessMap
      ? shared.jacketRoughnessMap
      : null;
    this.frontCoverMaterial.roughness = preset.coverRoughness;
    this.frontCoverMaterial.metalness = preset.coverMetalness;
    this.frontCoverMaterial.needsUpdate = true;

    this.backCoverMaterial.roughnessMap = preset.useJacketRoughnessMap
      ? shared.jacketRoughnessMap
      : null;
    this.backCoverMaterial.roughness = preset.backCoverRoughness;
    this.backCoverMaterial.metalness = preset.coverMetalness;
    this.backCoverMaterial.needsUpdate = true;

    this.spineMaterial.normalMap = preset.useClothNormalMap
      ? shared.clothNormalMap
      : null;
    this.spineMaterial.roughnessMap = preset.useClothRoughnessMap
      ? shared.clothRoughnessMap
      : null;
    this.spineMaterial.roughness = preset.spineRoughness;
    this.spineMaterial.metalness = preset.spineMetalness;
    this.spineMaterial.needsUpdate = true;

    this.pageBlockMaterial.bumpMap = preset.usePaperBumpMap
      ? shared.paperEdgeBumpMap
      : null;
    this.pageBlockMaterial.needsUpdate = true;

    this.boardEdgeMaterial.color.setHex(
      this.currentTone === 'dark'
        ? preset.boardEdgeDarkHex
        : preset.boardEdgeLightHex,
    );

    this.ribbonMaterial.color.setHex(preset.ribbonColorHex);
    this.ribbonMaterial.roughness = preset.ribbonRoughness;
    this.ribbonMaterial.metalness = preset.ribbonMetalness;
  }

  applyTextures(bundle: BookTextureBundle, tone: 'dark' | 'light'): void {
    this.currentTone = tone;
    this.frontCoverMaterial.map = bundle.coverMap;
    this.frontCoverMaterial.needsUpdate = true;

    this.spineMaterial.map = bundle.spineColorMap;
    this.spineMaterial.metalnessMap = bundle.spineMetalnessMap;
    this.spineMaterial.needsUpdate = true;

    this.backCoverMaterial.map = bundle.backCoverMap;
    this.backCoverMaterial.needsUpdate = true;

    this.boardEdgeMaterial.color.setHex(
      tone === 'dark'
        ? this.currentPreset.boardEdgeDarkHex
        : this.currentPreset.boardEdgeLightHex,
    );
  }

  setBookmarkRibbon(visible: boolean): void {
    this.ribbonMesh.visible = visible;
  }

  setShadowOpacity(opacity: number, widthScale = 1): void {
    if (!this.showShadow) {
      this.shadowMesh.visible = false;
      return;
    }
    const clamped = Math.max(0, Math.min(1, opacity));
    this.shadowMaterial.opacity = clamped;
    this.shadowMesh.scale.x = Math.max(0.25, widthScale);
    this.shadowMesh.visible = clamped > 0.005;
  }

  dispose(): void {
    this.frontCoverMesh.geometry.dispose();
    this.backCoverMesh.geometry.dispose();
    this.spineMesh.geometry.dispose();
    this.pageBlockMesh.geometry.dispose();
    this.ribbonMesh.geometry.dispose();
    this.shadowMesh.geometry.dispose();

    this.frontCoverMaterial.dispose();
    this.backCoverMaterial.dispose();
    this.boardEdgeMaterial.dispose();
    this.spineMaterial.dispose();
    this.pageBlockMaterial.dispose();
    this.ribbonMaterial.dispose();
    this.shadowMaterial.dispose();
  }
}
