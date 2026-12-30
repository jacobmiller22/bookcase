import * as THREE from 'three';
import { DEFAULT_THEME_ID, type ThemeId } from '../../domain/themes';
import type { Book3DPalette } from '../components/book3dAppearance';
import { BookMesh } from './bookGeometry';
import { BookTextureCache } from './bookTextures';
import { createBookEnvironmentMap } from './proceduralTextures';
import {
  type WebGLThemePreset,
  computeThemePixelRatio,
  getWebGLThemePreset,
} from './webglThemePresets';

const HERO_CAMERA_FOV_DEG = 32;
const DEFAULT_OVERHANG_PX = 24;

export interface HeroBookRendererOptions {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly overhangPx?: number;
  readonly tone: 'dark' | 'light';
  readonly title: string;
  readonly authors: readonly string[];
  readonly pageCount?: number | null;
  readonly publishedYear?: number | null;
  readonly coverUrl: string | null;
  readonly palette: Book3DPalette;
  readonly hideShadow?: boolean;
  readonly showBookmarkRibbon?: boolean;
  readonly themeId?: ThemeId;
  readonly onContextLost?: () => void;
}

export interface HeroBookRendererUpdateOptions {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly tone: 'dark' | 'light';
  readonly title: string;
  readonly authors: readonly string[];
  readonly pageCount?: number | null;
  readonly publishedYear?: number | null;
  readonly coverUrl: string | null;
  readonly palette: Book3DPalette;
  readonly hideShadow?: boolean;
  readonly showBookmarkRibbon?: boolean;
  readonly themeId?: ThemeId;
}

export class HeroBookRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textureCache: BookTextureCache;
  private readonly bookMesh: BookMesh;
  private readonly overhangPx: number;
  private readonly onContextLost?: () => void;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;

  private envMap: THREE.Texture | null = null;
  private currentTone: 'dark' | 'light';
  private currentThemeId: ThemeId;
  private currentPreset: WebGLThemePreset;
  private currentWidth: number;
  private currentHeight: number;
  private currentDepth: number;
  private currentHideShadow: boolean;
  private currentAngleDeg = 26;
  private currentTiltXDeg = 0;
  private disposed = false;
  private contextLost = false;
  private lastBookKey = '';

  constructor(canvas: HTMLCanvasElement, options: HeroBookRendererOptions) {
    this.canvas = canvas;
    this.overhangPx = options.overhangPx ?? DEFAULT_OVERHANG_PX;
    this.onContextLost = options.onContextLost;
    this.currentTone = options.tone;
    this.currentThemeId = options.themeId ?? DEFAULT_THEME_ID;
    this.currentPreset = getWebGLThemePreset(this.currentThemeId);
    this.currentWidth = options.width;
    this.currentHeight = options.height;
    this.currentDepth = options.depth;
    this.currentHideShadow = Boolean(options.hideShadow);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(computeThemePixelRatio(this.currentPreset));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(HERO_CAMERA_FOV_DEG, 1, 10, 4000);

    this.hemiLight = new THREE.HemisphereLight(0xfffcf7, 0xe2e8f0, 0.85);
    this.keyLight = new THREE.DirectionalLight(0xfffaf0, 1.55);
    this.fillLight = new THREE.DirectionalLight(0xf1f5f9, 0.65);
    this.rimLight = new THREE.DirectionalLight(0xffffff, 0.55);
    this.scene.add(this.hemiLight, this.keyLight, this.fillLight, this.rimLight);

    this.textureCache = new BookTextureCache();
    this.bookMesh = new BookMesh({
      originMode: 'center',
      showShadow: !this.currentHideShadow,
    });
    this.scene.add(this.bookMesh.root);

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
    );

    this.applyToneLighting(options.tone, this.currentThemeId);
    this.syncViewportAndCamera(options.width, options.height);
    this.bookMesh.setDimensions({
      width: options.width,
      height: options.height,
      depth: options.depth,
    });
    this.bookMesh.applyThemeStyle(this.currentPreset);
    this.bookMesh.shadowMesh.position.y = -options.height / 2 - 3;
    this.bookMesh.setBookmarkRibbon(Boolean(options.showBookmarkRibbon));
    this.applyBookTextures({
      title: options.title,
      authors: options.authors,
      pageCount: options.pageCount,
      publishedYear: options.publishedYear,
      coverUrl: options.coverUrl,
      palette: options.palette,
      width: options.width,
      height: options.height,
      depth: options.depth,
      tone: options.tone,
      themeId: this.currentThemeId,
    });
    this.applyShadowForAngle(this.currentAngleDeg);
    this.render();
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.onContextLost?.();
  };

  private readonly handleContextRestored = (): void => {
    if (this.disposed) return;
    this.contextLost = false;
    this.applyToneLighting(this.currentTone, this.currentThemeId);
    this.render();
  };

  private syncViewportAndCamera(width: number, height: number): void {
    const canvasWidth = width + this.overhangPx * 2;
    const canvasHeight = height + this.overhangPx * 2;

    this.renderer.setSize(canvasWidth, canvasHeight, false);

    const fovRad = THREE.MathUtils.degToRad(HERO_CAMERA_FOV_DEG);
    const cameraZ = canvasHeight / (2 * Math.tan(fovRad / 2));

    this.camera.aspect = canvasWidth / canvasHeight;
    this.camera.near = Math.max(10, cameraZ * 0.1);
    this.camera.far = cameraZ + 2000;
    this.camera.position.set(0, 0, cameraZ);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  private applyToneLighting(
    tone: 'dark' | 'light',
    themeId: ThemeId = this.currentThemeId,
  ): void {
    this.currentTone = tone;
    if (this.envMap) {
      this.envMap.dispose();
      this.envMap = null;
    }
    this.envMap = createBookEnvironmentMap(
      this.renderer,
      tone === 'light' ? 'light' : themeId,
    );
    this.scene.environment = this.envMap;

    if (tone === 'light') {
      this.renderer.toneMappingExposure = 1.06;
      this.hemiLight.color.setHex(0xfffcf7);
      this.hemiLight.groundColor.setHex(0xe2e8f0);
      this.hemiLight.intensity = 0.85;

      this.keyLight.color.setHex(0xfffaf0);
      this.keyLight.intensity = 1.55;
      this.keyLight.position.set(160, 220, 280);

      this.fillLight.color.setHex(0xf1f5f9);
      this.fillLight.intensity = 0.65;
      this.fillLight.position.set(-200, 40, 180);

      this.rimLight.color.setHex(0xffffff);
      this.rimLight.intensity = 0.55;
      this.rimLight.position.set(0, 160, -240);
    } else {
      const { heroLighting } = this.currentPreset;
      this.renderer.toneMappingExposure = heroLighting.darkExposure;
      this.hemiLight.color.setHex(heroLighting.darkHemiSkyHex);
      this.hemiLight.groundColor.setHex(heroLighting.darkHemiGroundHex);
      this.hemiLight.intensity = heroLighting.darkHemiIntensity;

      this.keyLight.color.setHex(heroLighting.darkKeyHex);
      this.keyLight.intensity = heroLighting.darkKeyIntensity;
      this.keyLight.position.set(120, 240, 220);

      this.fillLight.color.setHex(heroLighting.darkFillHex);
      this.fillLight.intensity = heroLighting.darkFillIntensity;
      this.fillLight.position.set(-180, -20, 140);

      this.rimLight.color.setHex(heroLighting.darkRimHex);
      this.rimLight.intensity = heroLighting.darkRimIntensity;
      this.rimLight.position.set(-80, 160, -220);
    }
  }

  private buildBookKey(options: {
    readonly title: string;
    readonly authors: readonly string[];
    readonly pageCount?: number | null;
    readonly publishedYear?: number | null;
    readonly coverUrl: string | null;
    readonly palette: Book3DPalette;
    readonly width: number;
    readonly height: number;
    readonly depth: number;
    readonly tone: 'dark' | 'light';
    readonly themeId: ThemeId;
  }): string {
    return JSON.stringify([
      options.themeId,
      options.coverUrl ?? '',
      options.title,
      options.authors,
      options.pageCount ?? null,
      options.publishedYear ?? null,
      options.palette.spineBg,
      options.palette.spineText,
      options.palette.spineAccent,
      options.palette.backCoverBg,
      options.width,
      options.height,
      options.depth,
      options.tone,
    ]);
  }

  private applyBookTextures(options: {
    readonly title: string;
    readonly authors: readonly string[];
    readonly pageCount?: number | null;
    readonly publishedYear?: number | null;
    readonly coverUrl: string | null;
    readonly palette: Book3DPalette;
    readonly width: number;
    readonly height: number;
    readonly depth: number;
    readonly tone: 'dark' | 'light';
    readonly themeId: ThemeId;
  }): void {
    const nextKey = this.buildBookKey(options);
    if (nextKey === this.lastBookKey) {
      return;
    }
    this.lastBookKey = nextKey;

    const maxAnisotropy = Math.min(
      16,
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    const bundle = this.textureCache.acquire(
      {
        title: options.title,
        authors: options.authors,
        pageCount: options.pageCount ?? null,
        publishedYear: options.publishedYear ?? null,
        resolvedCoverUrl: options.coverUrl,
        palette: options.palette,
        width: options.width,
        height: options.height,
        depth: options.depth,
        tone: options.tone,
        themeId: options.themeId,
      },
      maxAnisotropy,
      (updatedBundle) => {
        if (!this.disposed && nextKey === this.lastBookKey) {
          this.bookMesh.applyTextures(updatedBundle, options.tone);
          this.render();
        }
      },
    );

    this.bookMesh.applyTextures(bundle, options.tone);
  }

  private applyShadowForAngle(angleDeg: number): void {
    if (this.currentHideShadow) {
      this.bookMesh.setShadowOpacity(0, 1);
      return;
    }
    const rad = THREE.MathUtils.degToRad(angleDeg);
    const edgeFactor = Math.abs(Math.sin(rad));
    const opacity =
      (this.currentTone === 'light' ? 0.34 : 0.62) * (1 - edgeFactor * 0.2);
    this.bookMesh.shadowMesh.rotation.y = rad - Math.PI / 2;
    this.bookMesh.setShadowOpacity(opacity, 1);
  }

  public setRotation(angleDeg: number, tiltXDeg: number): void {
    this.currentAngleDeg = angleDeg;
    this.currentTiltXDeg = tiltXDeg;
    this.bookMesh.pivot.rotation.y = THREE.MathUtils.degToRad(angleDeg);
    this.bookMesh.pivot.rotation.x = THREE.MathUtils.degToRad(-tiltXDeg);
    this.applyShadowForAngle(angleDeg);
    this.render();
  }

  public updateBook(options: HeroBookRendererUpdateOptions): void {
    if (this.disposed) return;

    const dimsChanged =
      options.width !== this.currentWidth ||
      options.height !== this.currentHeight ||
      options.depth !== this.currentDepth;

    if (
      options.width !== this.currentWidth ||
      options.height !== this.currentHeight
    ) {
      this.currentWidth = options.width;
      this.currentHeight = options.height;
      this.syncViewportAndCamera(options.width, options.height);
    }

    this.currentDepth = options.depth;

    if (dimsChanged) {
      this.bookMesh.setDimensions({
        width: options.width,
        height: options.height,
        depth: options.depth,
      });
      this.bookMesh.shadowMesh.position.y = -options.height / 2 - 3;
    }

    const nextThemeId = options.themeId ?? this.currentThemeId;
    const themeChanged = nextThemeId !== this.currentThemeId;

    if (themeChanged) {
      this.currentThemeId = nextThemeId;
      this.currentPreset = getWebGLThemePreset(nextThemeId);
      this.renderer.setPixelRatio(computeThemePixelRatio(this.currentPreset));
      this.syncViewportAndCamera(options.width, options.height);
      this.bookMesh.applyThemeStyle(this.currentPreset);
      this.applyToneLighting(options.tone, nextThemeId);
    } else if (options.tone !== this.currentTone) {
      this.applyToneLighting(options.tone, nextThemeId);
    }

    this.currentHideShadow = Boolean(options.hideShadow);
    this.bookMesh.setBookmarkRibbon(Boolean(options.showBookmarkRibbon));
    this.applyBookTextures({
      title: options.title,
      authors: options.authors,
      pageCount: options.pageCount,
      publishedYear: options.publishedYear,
      coverUrl: options.coverUrl,
      palette: options.palette,
      width: options.width,
      height: options.height,
      depth: options.depth,
      tone: options.tone,
      themeId: nextThemeId,
    });
    this.applyShadowForAngle(this.currentAngleDeg);
    this.bookMesh.pivot.rotation.y = THREE.MathUtils.degToRad(
      this.currentAngleDeg,
    );
    this.bookMesh.pivot.rotation.x = THREE.MathUtils.degToRad(
      -this.currentTiltXDeg,
    );
    this.render();
  }

  public render(): void {
    if (this.disposed || this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
    );

    this.bookMesh.dispose();
    this.textureCache.dispose();

    if (this.envMap) {
      this.envMap.dispose();
      this.envMap = null;
    }

    this.renderer.dispose();
  }
}
