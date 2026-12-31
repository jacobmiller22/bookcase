import type React from 'react';
import * as THREE from 'three';
import type { LibraryBook } from '../../domain/models';
import { DEFAULT_THEME_ID, type ThemeId } from '../../domain/themes';
import type { CoverCachePort } from '../../ports/CoverCachePort';
import {
  type Book3DPalette,
  deriveFallbackBookPalette,
  sampleCoverPaletteFromUrl,
} from '../components/book3dAppearance';
import {
  SHELF_VISIBLE_WINDOW,
  computeShelfBookTransform,
} from '../components/shelfCarouselPhysics';
import { BookMesh } from './bookGeometry';
import { BookTextureCache } from './bookTextures';
import { createBookEnvironmentMap } from './proceduralTextures';
import type { ShelfRowRegistration } from './ShelfWebGLContext';
import {
  type WebGLThemePreset,
  computeThemePixelRatio,
  getWebGLThemePreset,
} from './webglThemePresets';

const HEADROOM_PX = 34;
const CAMERA_FOV_DEG = 34;
const PLANK_BOTTOM_OFFSET_PX = 36;

interface ShelfBookcaseRendererOptions {
  readonly canvas: HTMLCanvasElement;
  readonly coverCache: CoverCachePort;
  readonly cabinetBodyRef: React.RefObject<HTMLDivElement | null>;
  readonly themeId?: ThemeId;
}

interface BookMeshEntry {
  readonly mesh: BookMesh;
  book: LibraryBook;
  coverUrl: string | null;
  resolvedCoverUrl: string | null;
  resolvingCover: boolean;
  palette: Book3DPalette;
  samplingPaletteForUrl: string | null;
  title: string;
  authorsKey: string;
  pageCount: number | null;
  publishedYear: number | null;
  width: number;
  height: number;
  depth: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class ShelfBookcaseRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly coverCache: CoverCachePort;
  private readonly cabinetBodyRef: React.RefObject<HTMLDivElement | null>;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textureCache: BookTextureCache;
  private readonly maxAnisotropy: number;

  private readonly hemiFill: THREE.HemisphereLight;
  private readonly ambientFill: THREE.AmbientLight;
  private readonly sconceKey: THREE.DirectionalLight;
  private readonly sconcePoint: THREE.PointLight;
  private readonly rimLight: THREE.DirectionalLight;

  private envMap: THREE.Texture | null = null;
  private currentThemeId: ThemeId;
  private currentPreset: WebGLThemePreset;

  private rows: ReadonlyMap<string, ShelfRowRegistration> = new Map();
  private readonly rowMeshes = new Map<string, Map<string, BookMeshEntry>>();
  private liveRowId: string | null = null;
  private readonly dirtyInactiveRows = new Set<string>();
  private liveRowDirty = true;
  private rafId: number | null = null;
  private disposed = false;
  private lastBandW = 0;
  private lastBandH = 0;
  private lastDpr = 0;

  constructor(options: ShelfBookcaseRendererOptions) {
    this.canvas = options.canvas;
    this.coverCache = options.coverCache;
    this.cabinetBodyRef = options.cabinetBodyRef;
    this.currentThemeId = options.themeId ?? DEFAULT_THEME_ID;
    this.currentPreset = getWebGLThemePreset(this.currentThemeId);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    const dpr = computeThemePixelRatio(this.currentPreset);
    this.renderer.setPixelRatio(dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setScissorTest(false);
    this.renderer.autoClear = true;
    this.lastDpr = dpr;

    this.maxAnisotropy = Math.min(
      16,
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    this.scene = new THREE.Scene();

    this.hemiFill = new THREE.HemisphereLight(0x3d291a, 0x140b06, 0.95);
    this.scene.add(this.hemiFill);

    this.ambientFill = new THREE.AmbientLight(0x3d291a, 0.35);
    this.scene.add(this.ambientFill);

    this.sconceKey = new THREE.DirectionalLight(0xffdca8, 1.85);
    this.sconceKey.position.set(35, 220, 260);
    this.scene.add(this.sconceKey);

    this.sconcePoint = new THREE.PointLight(0xffdca8, 1.15, 680, 1.4);
    this.sconcePoint.position.set(0, 130, 180);
    this.scene.add(this.sconcePoint);

    this.rimLight = new THREE.DirectionalLight(0xffe6c2, 0.65);
    this.rimLight.position.set(-130, 85, -180);
    this.scene.add(this.rimLight);

    this.applyThemeLighting(this.currentPreset);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 10, 4000);
    this.textureCache = new BookTextureCache();
  }

  private applyThemeLighting(preset: WebGLThemePreset): void {
    if (this.envMap) {
      this.envMap.dispose();
      this.envMap = null;
    }
    this.envMap = createBookEnvironmentMap(this.renderer, preset.id);
    this.scene.environment = this.envMap;

    const { lighting } = preset;
    this.renderer.toneMappingExposure = lighting.toneMappingExposure;

    this.hemiFill.color.setHex(lighting.hemiSkyHex);
    this.hemiFill.groundColor.setHex(lighting.hemiGroundHex);
    this.hemiFill.intensity = lighting.hemiIntensity;

    this.ambientFill.color.setHex(lighting.ambientHex);
    this.ambientFill.intensity = lighting.ambientIntensity;

    this.sconceKey.color.setHex(lighting.keyHex);
    this.sconceKey.intensity = lighting.keyIntensity;

    this.sconcePoint.color.setHex(lighting.pointHex);
    this.sconcePoint.intensity = lighting.pointIntensity;

    this.rimLight.color.setHex(lighting.rimHex);
    this.rimLight.intensity = lighting.rimIntensity;
  }

  setTheme(themeId: ThemeId): void {
    if (this.disposed || themeId === this.currentThemeId) return;
    this.currentThemeId = themeId;
    this.currentPreset = getWebGLThemePreset(themeId);
    this.applyThemeLighting(this.currentPreset);

    const dpr = computeThemePixelRatio(this.currentPreset);
    if (dpr !== this.lastDpr) {
      this.lastDpr = dpr;
      this.renderer.setPixelRatio(dpr);
      if (this.lastBandW > 0 && this.lastBandH > 0) {
        this.renderer.setSize(this.lastBandW, this.lastBandH, false);
      }
    }

    for (const [rowId, bookMap] of this.rowMeshes.entries()) {
      for (const entry of bookMap.values()) {
        entry.mesh.applyThemeStyle(this.currentPreset);
        this.applyBookTextures(rowId, entry, entry.book);
      }
    }

    this.markDirty();
  }

  syncRows(rows: ReadonlyMap<string, ShelfRowRegistration>): void {
    this.rows = rows;

    // Dispose meshes for rows that are no longer registered
    for (const [rowId, bookMap] of this.rowMeshes.entries()) {
      if (!rows.has(rowId)) {
        for (const entry of bookMap.values()) {
          this.scene.remove(entry.mesh.root);
          entry.mesh.dispose();
        }
        this.rowMeshes.delete(rowId);
      }
    }

    for (const rowId of this.dirtyInactiveRows) {
      if (!rows.has(rowId)) {
        this.dirtyInactiveRows.delete(rowId);
      }
    }

    if (this.liveRowId !== null && !rows.has(this.liveRowId)) {
      this.liveRowId = null;
      this.liveRowDirty = true;
    }
  }

  setLiveRow = (nextRowId: string): void => {
    if (this.disposed || nextRowId === this.liveRowId) return;
    const nextRow = this.rows.get(nextRowId);
    if (!nextRow || nextRow.books.length === 0) return;

    if (this.liveRowId !== null) {
      const oldRow = this.rows.get(this.liveRowId);
      if (oldRow && oldRow.books.length > 0) {
        if (this.renderSingleRow(oldRow)) {
          this.blitToRowCanvas(oldRow);
        }
        if (oldRow.canvasRef.current) {
          oldRow.canvasRef.current.style.visibility = 'visible';
        }
      }
    }

    this.liveRowId = nextRowId;
    this.dirtyInactiveRows.delete(nextRowId);

    this.positionLiveCanvasOverRow(nextRow);
    this.renderSingleRow(nextRow);
    if (nextRow.canvasRef.current) {
      nextRow.canvasRef.current.style.visibility = 'hidden';
    }
    this.liveRowDirty = false;
  };

  markDirty = (rowId?: string): void => {
    if (this.disposed) return;

    if (rowId !== undefined) {
      if (rowId === this.liveRowId) {
        this.liveRowDirty = true;
      } else {
        this.dirtyInactiveRows.add(rowId);
      }
    } else {
      for (const id of this.rows.keys()) {
        if (id !== this.liveRowId) {
          this.dirtyInactiveRows.add(id);
        }
      }
      this.liveRowDirty = true;
    }

    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(this.renderFrame);
    }
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const bookMap of this.rowMeshes.values()) {
      for (const entry of bookMap.values()) {
        this.scene.remove(entry.mesh.root);
        entry.mesh.dispose();
      }
    }
    this.rowMeshes.clear();
    this.textureCache.dispose();
    if (this.envMap) {
      this.envMap.dispose();
      this.envMap = null;
    }
    this.renderer.dispose();
  }

  private ensureBandSize(bandW: number, bandH: number): void {
    const dpr = computeThemePixelRatio(this.currentPreset);
    if (
      bandW !== this.lastBandW ||
      bandH !== this.lastBandH ||
      dpr !== this.lastDpr
    ) {
      this.lastBandW = bandW;
      this.lastBandH = bandH;
      this.lastDpr = dpr;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(bandW, bandH, false);
    }
  }

  private positionLiveCanvasOverRow(row: ShelfRowRegistration): void {
    const stageEl = row.stageRef.current;
    const cabinetEl = this.cabinetBodyRef.current;
    if (!stageEl || !cabinetEl) return;

    const stageRect = stageEl.getBoundingClientRect();
    const cabinetRect = cabinetEl.getBoundingClientRect();
    const relTop = stageRect.top - cabinetRect.top - HEADROOM_PX;
    const bandH = stageEl.clientHeight + HEADROOM_PX;

    this.canvas.style.top = `${relTop}px`;
    this.canvas.style.height = `${bandH}px`;
  }

  private blitToRowCanvas(row: ShelfRowRegistration): void {
    const targetCanvas = row.canvasRef.current;
    if (!targetCanvas) return;

    if (
      targetCanvas.width !== this.canvas.width ||
      targetCanvas.height !== this.canvas.height
    ) {
      targetCanvas.width = this.canvas.width;
      targetCanvas.height = this.canvas.height;
    }

    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    ctx.drawImage(this.canvas, 0, 0);
  }

  private getOrCreateBookMesh(
    rowId: string,
    book: LibraryBook,
    width: number,
    height: number,
    depth: number,
  ): BookMeshEntry {
    let bookMap = this.rowMeshes.get(rowId);
    if (!bookMap) {
      bookMap = new Map();
      this.rowMeshes.set(rowId, bookMap);
    }

    const authorsKey = book.authors.join(', ');
    const cachedCoverUrl = book.coverUrl
      ? (this.coverCache.getCachedUrl(book.coverUrl) ?? null)
      : null;

    let entry = bookMap.get(book.id);
    if (!entry) {
      const mesh = new BookMesh({
        originMode: 'bottom-center',
        showShadow: true,
      });
      mesh.setDimensions({ width, height, depth });
      mesh.applyThemeStyle(this.currentPreset);
      entry = {
        mesh,
        book,
        coverUrl: book.coverUrl,
        resolvedCoverUrl: cachedCoverUrl,
        resolvingCover: false,
        palette: deriveFallbackBookPalette(book.title),
        samplingPaletteForUrl: null,
        title: book.title,
        authorsKey,
        pageCount: book.pageCount,
        publishedYear: book.publishedYear,
        width,
        height,
        depth,
      };
      bookMap.set(book.id, entry);
      this.applyBookTextures(rowId, entry, book);
    } else {
      let needsTextures = false;
      if (
        entry.width !== width ||
        entry.height !== height ||
        entry.depth !== depth
      ) {
        entry.width = width;
        entry.height = height;
        entry.depth = depth;
        entry.mesh.setDimensions({ width, height, depth });
        needsTextures = true;
      }
      entry.book = book;
      if (
        entry.coverUrl !== book.coverUrl ||
        entry.title !== book.title ||
        entry.authorsKey !== authorsKey ||
        entry.pageCount !== book.pageCount ||
        entry.publishedYear !== book.publishedYear ||
        (cachedCoverUrl !== null && entry.resolvedCoverUrl !== cachedCoverUrl)
      ) {
        if (entry.title !== book.title) {
          entry.palette = deriveFallbackBookPalette(book.title);
          entry.samplingPaletteForUrl = null;
        }
        entry.coverUrl = book.coverUrl;
        entry.resolvedCoverUrl = cachedCoverUrl ?? entry.resolvedCoverUrl;
        entry.title = book.title;
        entry.authorsKey = authorsKey;
        entry.pageCount = book.pageCount;
        entry.publishedYear = book.publishedYear;
        needsTextures = true;
      }
      if (needsTextures) {
        this.applyBookTextures(rowId, entry, book);
      }
    }

    if (book.coverUrl && !entry.resolvedCoverUrl && !entry.resolvingCover) {
      entry.resolvingCover = true;
      void this.coverCache.resolveCoverUrl(book.coverUrl).then((resolved) => {
        if (this.disposed) return;
        entry!.resolvingCover = false;
        if (resolved && resolved !== entry!.resolvedCoverUrl) {
          entry!.resolvedCoverUrl = resolved;
          this.applyBookTextures(rowId, entry!, book);
          this.samplePaletteIfNeeded(rowId, entry!, book);
          this.markDirty(rowId);
        }
      });
    }

    this.samplePaletteIfNeeded(rowId, entry, book);

    return entry;
  }

  private samplePaletteIfNeeded(
    rowId: string,
    entry: BookMeshEntry,
    book: LibraryBook,
  ): void {
    const sampledUrl = entry.resolvedCoverUrl;
    if (!sampledUrl || entry.samplingPaletteForUrl === sampledUrl) {
      return;
    }
    entry.samplingPaletteForUrl = sampledUrl;
    void sampleCoverPaletteFromUrl(sampledUrl, book.title).then(
      (sampledPalette) => {
        if (!this.disposed && entry.resolvedCoverUrl === sampledUrl) {
          entry.palette = sampledPalette;
          this.applyBookTextures(rowId, entry, book);
          this.markDirty(rowId);
        }
      },
    );
  }

  private applyBookTextures(
    rowId: string,
    entry: BookMeshEntry,
    book: LibraryBook,
  ): void {
    const requestedUrl = entry.resolvedCoverUrl;
    const bundle = this.textureCache.acquire(
      {
        resolvedCoverUrl: requestedUrl,
        title: book.title,
        authors: book.authors,
        pageCount: book.pageCount,
        publishedYear: book.publishedYear,
        palette: entry.palette,
        width: entry.width,
        height: entry.height,
        depth: entry.depth,
        tone: 'dark',
        themeId: this.currentThemeId,
      },
      this.maxAnisotropy,
      (updatedBundle) => {
        if (!this.disposed && entry.resolvedCoverUrl === requestedUrl) {
          entry.mesh.applyTextures(updatedBundle, 'dark');
          this.markDirty(rowId);
        }
      },
    );
    entry.mesh.applyTextures(bundle, 'dark');
  }

  private renderSingleRow(row: ShelfRowRegistration): boolean {
    const stageEl = row.stageRef.current;
    if (!stageEl || row.books.length === 0) return false;

    const bandW = stageEl.clientWidth;
    const bandH = stageEl.clientHeight + HEADROOM_PX;
    if (bandW <= 0 || bandH <= 0) return false;

    this.ensureBandSize(bandW, bandH);

    const fovRad = THREE.MathUtils.degToRad(CAMERA_FOV_DEG);
    const tanHalfFov = Math.tan(fovRad / 2);
    const cameraZ = bandH / (2 * tanHalfFov);

    this.camera.position.set(0, 0, cameraZ);
    this.camera.lookAt(0, 0, 0);
    this.camera.aspect = bandW / bandH;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();

    this.renderer.setViewport(0, 0, bandW, bandH);

    const maxIndex = Math.max(0, row.books.length - 1);
    const clampedScroll = clamp(
      row.scrollIndexRef.current,
      -0.4,
      maxIndex + 0.4,
    );
    const selectedIndex = Math.round(clamp(clampedScroll, 0, maxIndex));
    const windowStart = Math.max(0, selectedIndex - SHELF_VISIBLE_WINDOW);
    const windowEnd = Math.min(maxIndex, selectedIndex + SHELF_VISIBLE_WINDOW);

    const plankWorldY = -(bandH / 2) + PLANK_BOTTOM_OFFSET_PX;
    const activeMeshes: BookMesh[] = [];

    for (let index = windowStart; index <= windowEnd; index += 1) {
      const book = row.books[index];
      const metric = row.metrics[index];
      if (!book || !metric) continue;

      const transform = computeShelfBookTransform(
        index,
        clampedScroll,
        row.metrics,
        row.dragVelocityRef.current,
      );

      const entry = this.getOrCreateBookMesh(
        row.rowId,
        book,
        metric.coverWidth,
        metric.height,
        metric.spineWidth,
      );

      entry.mesh.root.position.set(
        transform.x,
        plankWorldY - transform.y,
        transform.z,
      );
      entry.mesh.pivot.rotation.set(
        0,
        THREE.MathUtils.degToRad(transform.rotateY),
        -THREE.MathUtils.degToRad(transform.tiltZ),
      );
      entry.mesh.setBookmarkRibbon(book.reading.status === 'reading');

      const shadowOpacity = 0.45 + transform.pullOut * 0.35;
      const widthScale = Math.max(
        0.25,
        transform.hitWidth / Math.max(1, metric.coverWidth),
      );
      entry.mesh.setShadowOpacity(shadowOpacity, widthScale);

      this.scene.add(entry.mesh.root);
      activeMeshes.push(entry.mesh);
    }

    this.renderer.render(this.scene, this.camera);

    for (const mesh of activeMeshes) {
      this.scene.remove(mesh.root);
    }

    return true;
  }

  private renderFrame = (): void => {
    this.rafId = null;
    if (this.disposed) return;

    let liveRow = this.liveRowId ? this.rows.get(this.liveRowId) : undefined;
    if (!liveRow || liveRow.books.length === 0) {
      liveRow = undefined;
      this.liveRowId = null;
      for (const row of this.rows.values()) {
        if (row.books.length > 0) {
          liveRow = row;
          this.liveRowId = row.rowId;
          this.liveRowDirty = true;
          break;
        }
      }
    }

    if (this.dirtyInactiveRows.size > 0) {
      const toRender = Array.from(this.dirtyInactiveRows);
      this.dirtyInactiveRows.clear();
      for (const rowId of toRender) {
        if (rowId === this.liveRowId) continue;
        const row = this.rows.get(rowId);
        if (!row || row.books.length === 0) continue;
        if (this.renderSingleRow(row)) {
          this.blitToRowCanvas(row);
          if (row.canvasRef.current) {
            row.canvasRef.current.style.visibility = 'visible';
          }
          this.liveRowDirty = true;
        }
      }
    }

    if (this.liveRowDirty && liveRow) {
      this.liveRowDirty = false;
      this.positionLiveCanvasOverRow(liveRow);
      if (liveRow.canvasRef.current) {
        liveRow.canvasRef.current.style.visibility = 'hidden';
      }
      this.renderSingleRow(liveRow);
    } else if (!liveRow) {
      this.renderer.clear();
    }
  };
}
