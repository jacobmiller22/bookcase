import * as THREE from 'three';
import type { ThemeId } from '../../domain/themes';

export interface SharedBookProceduralTextures {
  readonly clothNormalMap: THREE.CanvasTexture;
  readonly clothRoughnessMap: THREE.CanvasTexture;
  readonly paperEdgeColorMap: THREE.CanvasTexture;
  readonly paperEdgeBumpMap: THREE.CanvasTexture;
  readonly jacketRoughnessMap: THREE.CanvasTexture;
  readonly contactShadowMap: THREE.CanvasTexture;
}

let cachedProceduralTextures: SharedBookProceduralTextures | null = null;

function createCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return { width, height } as unknown as HTMLCanvasElement;
}

function get2DContext(
  canvas: HTMLCanvasElement,
): CanvasRenderingContext2D | null {
  if (typeof canvas.getContext !== 'function') {
    return null;
  }
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function createClothNormalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = createCanvas(size, size);
  const ctx = get2DContext(canvas);

  if (ctx) {
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = (y * size + x) * 4;
        const warp = Math.sin((x / size) * Math.PI * 32) * 0.14;
        const weft = Math.sin((y / size) * Math.PI * 32) * 0.14;
        const grain = (hash2d(x, y) - 0.5) * 0.08;
        const nx = Math.max(-1, Math.min(1, warp + grain));
        const ny = Math.max(-1, Math.min(1, weft - grain));
        data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[idx + 2] = 250;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 5);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createClothRoughnessTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = createCanvas(size, size);
  const ctx = get2DContext(canvas);

  if (ctx) {
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = (y * size + x) * 4;
        const weave =
          0.5 +
          0.25 * Math.sin((x / size) * Math.PI * 32) +
          0.25 * Math.sin((y / size) * Math.PI * 32);
        const grain = (hash2d(x + 17, y + 31) - 0.5) * 14;
        const val = Math.max(185, Math.min(242, Math.round(202 + weave * 26 + grain)));
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 5);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createPaperEdgeColorTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 256;
  const canvas = createCanvas(width, height);
  const ctx = get2DContext(canvas);

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#f5efe0');
    grad.addColorStop(0.55, '#f3ecdc');
    grad.addColorStop(1, '#e2d8c2');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    for (let y = 0; y < height; y += 2) {
      const shade = hash2d(y, 9);
      ctx.fillStyle =
        shade > 0.5
          ? `rgba(170, 152, 120, ${0.04 + shade * 0.05})`
          : `rgba(255, 252, 245, ${0.06 + shade * 0.05})`;
      ctx.fillRect(0, y, width, 1);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createPaperEdgeBumpTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 256;
  const canvas = createCanvas(width, height);
  const ctx = get2DContext(canvas);

  if (ctx) {
    const imgData = ctx.createImageData(width, height);
    const data = imgData.data;
    for (let y = 0; y < height; y += 1) {
      const pageRidge = Math.sin(y * 1.65) * 28 + (hash2d(y, 3) - 0.5) * 20;
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        const fine = (hash2d(x, y) - 0.5) * 14;
        const v = Math.max(0, Math.min(255, Math.round(132 + pageRidge + fine)));
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createJacketRoughnessTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = createCanvas(size, size);
  const ctx = get2DContext(canvas);

  if (ctx) {
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = (y * size + x) * 4;
        const satin = 108 + (hash2d(x + 5, y + 11) - 0.5) * 16;
        const v = Math.max(84, Math.min(132, Math.round(satin)));
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 3);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = createCanvas(size, size);
  const ctx = get2DContext(canvas);

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0, 'rgba(8, 5, 2, 0.92)');
    grad.addColorStop(0.45, 'rgba(10, 6, 3, 0.58)');
    grad.addColorStop(0.78, 'rgba(10, 6, 3, 0.16)');
    grad.addColorStop(1, 'rgba(10, 6, 3, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Returns singleton procedural textures shared across all BookMesh instances.
 * These textures must never be disposed by individual BookMesh instances.
 */
export function getSharedProceduralTextures(): SharedBookProceduralTextures {
  if (cachedProceduralTextures) {
    return cachedProceduralTextures;
  }

  cachedProceduralTextures = {
    clothNormalMap: createClothNormalTexture(),
    clothRoughnessMap: createClothRoughnessTexture(),
    paperEdgeColorMap: createPaperEdgeColorTexture(),
    paperEdgeBumpMap: createPaperEdgeBumpTexture(),
    jacketRoughnessMap: createJacketRoughnessTexture(),
    contactShadowMap: createContactShadowTexture(),
  };

  return cachedProceduralTextures;
}

export type BookEnvironmentToneOrTheme = 'dark' | 'light' | ThemeId;

/**
 * Generates a procedural PMREM environment map for warm Dark Academia sconces,
 * 16-bit Pixel RPG tavern torchlight, or bright studio lighting without external HDRI requests.
 */
export function createBookEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  toneOrTheme: BookEnvironmentToneOrTheme,
): THREE.Texture {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const backgroundHex =
    toneOrTheme === 'light'
      ? '#efeae2'
      : toneOrTheme === 'pixel-rpg'
        ? '#1a1226'
        : '#160d07';
  envScene.background = new THREE.Color(backgroundHex);

  const disposables: Array<{ dispose: () => void }> = [];

  const addPanel = (
    color: string,
    intensity: number,
    size: [number, number, number],
    position: [number, number, number],
  ) => {
    const geom = new THREE.BoxGeometry(size[0], size[1], size[2]);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(position[0], position[1], position[2]);
    envScene.add(mesh);
    disposables.push(geom, mat);
  };

  if (toneOrTheme === 'light') {
    // Soft bright studio overhead & side softboxes
    addPanel('#fff8ee', 2.0, [10, 0.5, 7], [0, 7, 2]);
    addPanel('#f4eadc', 1.2, [0.5, 7, 8], [-7, 1, 2]);
    addPanel('#dde7f3', 0.95, [0.5, 7, 8], [7, 1, 2]);
    addPanel('#ffffff', 0.7, [10, 4, 0.5], [0, 2, -7]);
  } else if (toneOrTheme === 'pixel-rpg') {
    // Warm tavern torch overhead key
    addPanel('#ffd678', 2.2, [8, 0.5, 5], [0, 7, 3]);
    // Torch amber bounce from left wall
    addPanel('#d4833b', 1.0, [0.5, 6, 8], [-7, 1, 1]);
    // Twilight indigo bounce & rim from right/back
    addPanel('#7c8cff', 1.05, [0.5, 6, 8], [7, 0.5, 1]);
    addPanel('#7c8cff', 0.95, [10, 4, 0.5], [0, 3, -7]);
  } else {
    // Overhead brass sconce warm key
    addPanel('#ffdca8', 2.4, [8, 0.5, 5], [0, 7, 3]);
    // Warm mahogany bounce from left/right library walls
    addPanel('#b87842', 1.1, [0.5, 6, 8], [-7, 1, 1]);
    addPanel('#8c562c', 0.85, [0.5, 6, 8], [7, 0.5, 1]);
    // Subtle cool-neutral rim behind to separate dark spines
    addPanel('#7b889c', 0.65, [10, 4, 0.5], [0, 3, -7]);
  }

  const renderTarget = pmremGenerator.fromScene(envScene, 0.04);

  for (const item of disposables) {
    item.dispose();
  }
  pmremGenerator.dispose();

  return renderTarget.texture;
}
