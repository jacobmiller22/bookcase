import type React from 'react';
import * as THREE from 'three';
import type { LibraryBook } from '../../domain/models';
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
import { getClampedDevicePixelRatio } from './webglSupport';

const HEADROOM_PX = 34;
const CAMERA_FOV_DEG = 34;
const PLANK_BOTTOM_OFFSET_PX = 36;

interface ShelfBookcaseRendererOptions {
  readonly canvas: HTMLCanvasElement;
  readonly coverCache: CoverCachePort;
  readonly cabinetBodyRef: React.RefObject<HTMLDivElement | null>;
  readonly corniceRef: React.RefObject<HTMLDivElement | null>;
  readonly switcherRef: React.RefObject<HTMLDivElement | null>;
  readonly bottomPlinthRef: React.RefObject<HTMLDivElement | null>;
}

interface BookMeshEntry {
  readonly mesh: BookMesh;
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
  private readonly corniceRef: React.RefObject<HTMLDivElement | null>;
  private readonly switcherRef: React.RefObject<HTMLDivElement | null>;
  private readonly bottomPlinthRef: React.RefObject<HTMLDivElement | null>;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envMap: THREE.Texture;
  private readonly textureCache: BookTextureCache;
  private readonly maxAnisotropy: number;

  private rows: ReadonlyMap<string, ShelfRowRegistration> = new Map();
  private readonly rowMeshes = new Map<string, Map<string, BookMeshEntry>>();
  private rafId: number | null = null;
  private disposed = false;
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastDpr = 0;

  constructor(options: ShelfBookcaseRendererOptions) {
    this.canvas = options.canvas;
    this.coverCache = options.coverCache;
    this.cabinetBodyRef = options.cabinetBodyRef;
    this.corniceRef = options.corniceRef;
    this.switcherRef = options.switcherRef;
    this.bottomPlinthRef = options.bottomPlinthRef;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    const dpr = getClampedDevicePixelRatio(2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setScissorTest(true);
    this.renderer.autoClear = false;
    this.lastDpr = dpr;

    this.maxAnisotropy = Math.min(
      8,
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    this.scene = new THREE.Scene();
    this.envMap = createBookEnvironmentMap(this.renderer, 'dark');
    this.scene.environment = this.envMap;

    // Warm Dark Academia Lighting Rig
    const hemiFill = new THREE.HemisphereLight(0x3d291a, 0x140b06, 0.95);
    this.scene.add(hemiFill);

    const ambientFill = new THREE.AmbientLight(0x3d291a, 0.35);
    this.scene.add(ambientFill);

    // Overhead brass cabinet sconce (directional + local warm point light)
    const sconceKey = new THREE.DirectionalLight(0xffdca8, 1.85);
    sconceKey.position.set(35, 220, 260);
    this.scene.add(sconceKey);

    const sconcePoint = new THREE.PointLight(0xffdca8, 1.15, 680, 1.4);
    sconcePoint.position.set(0, 130, 180);
    this.scene.add(sconcePoint);

    // Subtle rim light to separate dark spines from the mahogany recess
    const rimLight = new THREE.DirectionalLight(0xffe6c2, 0.65);
    rimLight.position.set(-130, 85, -180);
    this.scene.add(rimLight);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 10, 4000);
    this.textureCache = new BookTextureCache();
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
  }

  markDirty = (): void => {
    if (this.disposed || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.renderFrame);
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
    this.envMap.dispose();
    this.renderer.dispose();
  }

  private ensureSize(): { width: number; height: number } {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = getClampedDevicePixelRatio(2);
    if (
      width !== this.lastViewportW ||
      height !== this.lastViewportH ||
      dpr !== this.lastDpr
    ) {
      this.lastViewportW = width;
      this.lastViewportH = height;
      this.lastDpr = dpr;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(width, height, false);
    }
    return { width, height };
  }

  private computeCabinetClipRect(
    viewportW: number,
    viewportH: number,
  ): { left: number; top: number; right: number; bottom: number } | null {
    const cabinetEl = this.cabinetBodyRef.current;
    if (!cabinetEl) return null;

    const cabinetRect = cabinetEl.getBoundingClientRect();
    const headerEl = document.querySelector('header');
    const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
    const corniceBottom = this.corniceRef.current
      ? this.corniceRef.current.getBoundingClientRect().bottom
      : 0;
    const switcherBottom = this.switcherRef.current
      ? this.switcherRef.current.getBoundingClientRect().bottom
      : 0;
    const plinthTop = this.bottomPlinthRef.current
      ? this.bottomPlinthRef.current.getBoundingClientRect().top
      : viewportH;

    const left = Math.max(0, cabinetRect.left);
    const right = Math.min(viewportW, cabinetRect.right);
    const top = Math.max(
      0,
      cabinetRect.top,
      headerBottom,
      corniceBottom,
      switcherBottom,
    );
    const bottom = Math.min(viewportH, cabinetRect.bottom, plinthTop);

    if (right <= left || bottom <= top) {
      return null;
    }
    return { left, top, right, bottom };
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
      entry = {
        mesh,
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
      this.applyBookTextures(entry, book);
    } else {
      if (
        entry.width !== width ||
        entry.height !== height ||
        entry.depth !== depth
      ) {
        entry.width = width;
        entry.height = height;
        entry.depth = depth;
        entry.mesh.setDimensions({ width, height, depth });
      }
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
        this.applyBookTextures(entry, book);
      }
    }

    if (book.coverUrl && !entry.resolvedCoverUrl && !entry.resolvingCover) {
      entry.resolvingCover = true;
      void this.coverCache.resolveCoverUrl(book.coverUrl).then((resolved) => {
        if (this.disposed) return;
        entry!.resolvingCover = false;
        if (resolved && resolved !== entry!.resolvedCoverUrl) {
          entry!.resolvedCoverUrl = resolved;
          this.applyBookTextures(entry!, book);
          this.samplePaletteIfNeeded(entry!, book);
          this.markDirty();
        }
      });
    }

    this.samplePaletteIfNeeded(entry, book);

    return entry;
  }

  private samplePaletteIfNeeded(entry: BookMeshEntry, book: LibraryBook): void {
    const sampledUrl = entry.resolvedCoverUrl;
    if (!sampledUrl || entry.samplingPaletteForUrl === sampledUrl) {
      return;
    }
    entry.samplingPaletteForUrl = sampledUrl;
    void sampleCoverPaletteFromUrl(sampledUrl, book.title).then(
      (sampledPalette) => {
        if (!this.disposed && entry.resolvedCoverUrl === sampledUrl) {
          entry.palette = sampledPalette;
          this.applyBookTextures(entry, book);
          this.markDirty();
        }
      },
    );
  }

  private applyBookTextures(entry: BookMeshEntry, book: LibraryBook): void {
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
      },
      this.maxAnisotropy,
      (updatedBundle) => {
        if (!this.disposed && entry.resolvedCoverUrl === requestedUrl) {
          entry.mesh.applyTextures(updatedBundle, 'dark');
          this.markDirty();
        }
      },
    );
    entry.mesh.applyTextures(bundle, 'dark');
  }

  private renderFrame = (): void => {
    this.rafId = null;
    if (this.disposed) return;

    const { width: viewportW, height: viewportH } = this.ensureSize();
    if (viewportW <= 0 || viewportH <= 0) return;

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, viewportW, viewportH);
    this.renderer.clear(true, true, true);
    this.renderer.setScissorTest(true);

    const clip = this.computeCabinetClipRect(viewportW, viewportH);
    if (!clip) return;

    const fovRad = THREE.MathUtils.degToRad(CAMERA_FOV_DEG);
    const tanHalfFov = Math.tan(fovRad / 2);

    for (const row of this.rows.values()) {
      const stageEl = row.stageRef.current;
      if (!stageEl || row.books.length === 0) continue;

      const stageRect = stageEl.getBoundingClientRect();
      if (stageRect.width <= 0 || stageRect.height <= 0) continue;

      const fullLeft = stageRect.left;
      const fullRight = stageRect.right;
      const fullTop = stageRect.top - HEADROOM_PX;
      const fullBottom = stageRect.bottom;
      const fullBandWidth = fullRight - fullLeft;
      const fullBandHeight = fullBottom - fullTop;
      if (fullBandWidth <= 0 || fullBandHeight <= 0) continue;

      const visLeft = Math.max(fullLeft, clip.left);
      const visRight = Math.min(fullRight, clip.right);
      const visTop = Math.max(fullTop, clip.top);
      const visBottom = Math.min(fullBottom, clip.bottom);
      const visWidth = visRight - visLeft;
      const visHeight = visBottom - visTop;
      if (visWidth <= 0 || visHeight <= 0) continue;

      const cameraZ = fullBandHeight / (2 * tanHalfFov);
      this.camera.position.set(0, 0, cameraZ);
      this.camera.lookAt(0, 0, 0);
      this.camera.aspect = fullBandWidth / fullBandHeight;

      if (
        visLeft !== fullLeft ||
        visTop !== fullTop ||
        visWidth !== fullBandWidth ||
        visHeight !== fullBandHeight
      ) {
        this.camera.setViewOffset(
          fullBandWidth,
          fullBandHeight,
          visLeft - fullLeft,
          visTop - fullTop,
          visWidth,
          visHeight,
        );
      } else {
        this.camera.clearViewOffset();
      }
      this.camera.updateProjectionMatrix();

      const vpY = viewportH - visBottom;
      this.renderer.setViewport(visLeft, vpY, visWidth, visHeight);
      this.renderer.setScissor(visLeft, vpY, visWidth, visHeight);
      this.renderer.clearDepth();

      const maxIndex = Math.max(0, row.books.length - 1);
      const clampedScroll = clamp(
        row.scrollIndexRef.current,
        -0.4,
        maxIndex + 0.4,
      );
      const selectedIndex = Math.round(clamp(clampedScroll, 0, maxIndex));
      const windowStart = Math.max(0, selectedIndex - SHELF_VISIBLE_WINDOW);
      const windowEnd = Math.min(maxIndex, selectedIndex + SHELF_VISIBLE_WINDOW);

      const plankWorldY = -(fullBandHeight / 2) + PLANK_BOTTOM_OFFSET_PX;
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
    }
  };
}
