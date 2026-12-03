import * as THREE from 'three';

let cachedSoftwareGl: boolean | null = null;

export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedSoftwareGl;
  } catch {
    cachedSoftwareGl = true;
    return true;
  }
}

export function createRadialShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(2, 6, 23, 0.52)');
    grad.addColorStop(0.55, 'rgba(2, 6, 23, 0.18)');
    grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function formatChartNumber(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val - Math.round(val)) < 0.005) {
    return Math.round(val).toLocaleString();
  }
  return Number(val.toFixed(1)).toLocaleString();
}

export function formatFieldLabel(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function computeNiceAxisScale(maxValue: number, tickIntervals = 4): {
  niceMax: number;
  ticks: number[];
} {
  const safeMax = Math.max(1, maxValue);
  const rawStep = safeMax / tickIntervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const fraction = rawStep / magnitude;

  let niceFraction = 1;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;

  const step = niceFraction * magnitude;
  const niceMax = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  const stepsCount = Math.round(niceMax / step);
  for (let i = 0; i <= stepsCount; i++) {
    ticks.push(Number((i * step).toFixed(4)));
  }
  return { niceMax, ticks };
}

export function wrapShortLabel(label: string, maxCharsPerLine = 12, maxLines = 2): string[] {
  const clean = label.trim() || 'Unknown';
  if (clean.length <= maxCharsPerLine) return [clean];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (word.length > maxCharsPerLine) {
        current = `${word.slice(0, maxCharsPerLine - 1)}…`;
      } else {
        current = word;
      }
      if (lines.length >= maxLines) break;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (lines.length === maxLines && current && !lines[maxLines - 1].endsWith('…')) {
    const last = lines[maxLines - 1];
    if (last.length >= maxCharsPerLine) {
      lines[maxLines - 1] = `${last.slice(0, maxCharsPerLine - 1)}…`;
    }
  }

  return lines.slice(0, maxLines);
}

export interface CanvasSpriteOptions {
  fontSize?: number;
  fontWeight?: string;
  textColor?: string;
  bgColor?: string | null;
  borderColor?: string | null;
  worldHeight?: number;
  anisotropy?: number;
  depthTest?: boolean;
  paddingX?: number;
  paddingY?: number;
}

export function createTextBadgeSprite(
  linesInput: string | string[],
  options: CanvasSpriteOptions = {}
): THREE.Sprite {
  const lines = Array.isArray(linesInput) ? linesInput : [linesInput];
  const {
    fontSize = 26,
    fontWeight = '600',
    textColor = '#0f172a',
    bgColor = 'rgba(255, 255, 255, 0.94)',
    borderColor = 'rgba(148, 163, 184, 0.45)',
    worldHeight = 0.32,
    anisotropy = 4,
    depthTest = true,
    paddingX = 16,
    paddingY = 10,
  } = options;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${fontWeight} ${fontSize}px Inter, ui-sans-serif, system-ui, -apple-system, sans-serif`;

  let maxLineWidth = 40;
  if (ctx) {
    ctx.font = font;
    for (const line of lines) {
      maxLineWidth = Math.max(maxLineWidth, ctx.measureText(line).width);
    }
  }

  const lineHeight = Math.round(fontSize * 1.24);
  const width = Math.ceil(maxLineWidth + paddingX * 2);
  const height = Math.ceil(lines.length * lineHeight + paddingY * 2);

  canvas.width = width;
  canvas.height = height;

  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    if (bgColor) {
      const r = Math.min(14, height / 2);
      ctx.beginPath();
      ctx.roundRect(1.5, 1.5, width - 3, height - 3, r);
      ctx.fillStyle = bgColor;
      ctx.fill();
      if (borderColor) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = borderColor;
        ctx.stroke();
      }
    }

    ctx.font = font;
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      const y = paddingY + lineHeight * (idx + 0.5);
      ctx.fillText(line, width / 2, y);
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  const aspect = width / Math.max(1, height);
  const finalWorldHeight = worldHeight * (lines.length > 1 ? 1.38 : 1);
  sprite.scale.set(finalWorldHeight * aspect, finalWorldHeight, 1);
  sprite.renderOrder = 5;
  return sprite;
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => disposeMaterial(m));
    } else if (mat) {
      disposeMaterial(mat);
    }
  });
}

function disposeMaterial(mat: THREE.Material): void {
  const anyMat = mat as unknown as Record<string, unknown>;
  for (const key of Object.keys(anyMat)) {
    const val = anyMat[key];
    if (val && val instanceof THREE.Texture) {
      val.dispose();
    }
  }
  mat.dispose();
}
