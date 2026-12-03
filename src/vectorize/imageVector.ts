import { polygonArea2D } from '../geometry/clipperOps';
import type { ImageTraceConfig, Point2D } from '../types';

/**
 * Loads an HTMLImageElement from a File/Blob or URL.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
    img.src = src;
  });
}

/**
 * Extracts a grayscale scalar field (0..255, where LOWER values = dark foreground by default)
 * with 1px white padding border so boundary shapes always close cleanly.
 */
export function extractImageScalarField(
  img: HTMLImageElement,
  blurRadius: number,
  maxDim = 560
): { width: number; height: number; field: Float32Array; previewDataUrl: string } {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW > 8192 || natH > 8192 || natW <= 0 || natH <= 0) {
    throw new Error('Bildauflösung zu groß (maximal 8192 × 8192 px erlaubt).');
  }
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const innerW = Math.max(16, Math.round(natW * scale));
  const innerH = Math.max(16, Math.round(natH * scale));

  // Add 2px border around image so shapes touching image edges form closed contours
  const pad = 2;
  const width = innerW + pad * 2;
  const height = innerH + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D-Canvas nicht verfügbar.');

  // Clear transparent canvas first so we can inspect alpha channel accurately
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, pad, pad, innerW, innerH);

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // Detect if image relies on alpha transparency with light-colored artwork
  let transparentCount = 0;
  let opaqueLumSum = 0;
  let opaqueCount = 0;
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3];
    if (a < 30) {
      transparentCount++;
    } else if (a > 200) {
      const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
      opaqueLumSum += lum;
      opaqueCount++;
    }
  }
  const hasTransparency = transparentCount > width * height * 0.05;
  const avgOpaqueLum = opaqueCount > 0 ? opaqueLumSum / opaqueCount : 0;
  const useAlphaMask = hasTransparency && avgOpaqueLum > 185;

  // Luminance: 0 (foreground) .. 255 (background)
  let field = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const a = data[i * 4 + 3] / 255;
    if (useAlphaMask) {
      field[i] = 255 * (1 - a);
    } else {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      field[i] = lum * a + 255 * (1 - a);
    }
  }

  // Render preview with white background for transparent PNGs (or dark if white-on-transparent)
  const prevCanvas = document.createElement('canvas');
  prevCanvas.width = width;
  prevCanvas.height = height;
  const prevCtx = prevCanvas.getContext('2d');
  let previewDataUrl = '';
  if (prevCtx) {
    prevCtx.fillStyle = useAlphaMask ? '#1e293b' : '#ffffff';
    prevCtx.fillRect(0, 0, width, height);
    prevCtx.drawImage(img, pad, pad, innerW, innerH);
    previewDataUrl = prevCanvas.toDataURL();
  }

  // Optional separable box blur for smooth anti-aliased contours
  const r = Math.max(0, Math.min(6, Math.round(blurRadius)));
  if (r > 0) {
    const tmp = new Float32Array(width * height);
    const out = new Float32Array(width * height);
    const win = r * 2 + 1;

    // Horizontal pass
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) {
          const sx = Math.max(0, Math.min(width - 1, x + k));
          sum += field[row + sx];
        }
        tmp[row + x] = sum / win;
      }
    }
    // Vertical pass
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) {
          const sy = Math.max(0, Math.min(height - 1, y + k));
          sum += tmp[sy * width + x];
        }
        out[y * width + x] = sum / win;
      }
    }
    field = out;
  }

  // Ensure border stays background (255) after blur
  for (let x = 0; x < width; x++) {
    field[x] = 255;
    field[(height - 1) * width + x] = 255;
  }
  for (let y = 0; y < height; y++) {
    field[y * width] = 255;
    field[y * width + (width - 1)] = 255;
  }

  return { width, height, field, previewDataUrl };
}

/**
 * Ramer-Douglas-Peucker polyline simplification for closed loops.
 */
function rdpClosed(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 4 || epsilon <= 0) return pts;

  const rdpOpen = (arr: Point2D[], eps: number): Point2D[] => {
    if (arr.length <= 2) return arr;
    const first = arr[0];
    const last = arr[arr.length - 1];
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const len = Math.hypot(dx, dy);

    let maxDist = -1;
    let maxIdx = 0;
    for (let i = 1; i < arr.length - 1; i++) {
      const p = arr[i];
      const dist =
        len > 1e-8
          ? Math.abs((p.x - first.x) * dy - (p.y - first.y) * dx) / len
          : Math.hypot(p.x - first.x, p.y - first.y);
      if (dist > maxDist) {
        maxDist = dist;
        maxIdx = i;
      }
    }

    if (maxDist > eps) {
      const left = rdpOpen(arr.slice(0, maxIdx + 1), eps);
      const right = rdpOpen(arr.slice(maxIdx), eps);
      return [...left.slice(0, -1), ...right];
    }
    return [first, last];
  };

  // Split at the two farthest opposite points on the loop
  const half = Math.floor(pts.length / 2);
  const seg1 = rdpOpen([...pts.slice(0, half + 1)], epsilon);
  const seg2 = rdpOpen([...pts.slice(half), pts[0]], epsilon);
  return [...seg1.slice(0, -1), ...seg2.slice(0, -1)];
}

/**
 * Chaikin corner-cutting smoothing for closed loops.
 */
function chaikinClosed(pts: Point2D[], passes: number): Point2D[] {
  let curr = pts;
  for (let p = 0; p < passes; p++) {
    if (curr.length < 3) break;
    const next: Point2D[] = [];
    const n = curr.length;
    for (let i = 0; i < n; i++) {
      const a = curr[i];
      const b = curr[(i + 1) % n];
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    curr = next;
  }
  return curr;
}

/**
 * Traces a scalar field into smooth closed Y-up contours using Marching Squares.
 */
export function traceFieldToContours(
  width: number,
  height: number,
  field: Float32Array,
  config: ImageTraceConfig
): Point2D[][] {
  const { threshold, invert, simplifyTolerance, smoothingPasses, minAreaPx } = config;

  // Foreground value is > 0 when inside shape; keep 1px outer pad strictly background (-1)
  const valAt = (x: number, y: number): number => {
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
      return -1;
    }
    const raw = field[y * width + x];
    return invert ? raw - threshold : threshold - raw;
  };

  // Build segments from Marching Squares cells
  interface Seg {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    k1: string;
    k2: string;
  }

  const segments: Seg[] = [];
  const key = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;

  const interp = (v1: number, v2: number): number => {
    const diff = v2 - v1;
    if (Math.abs(diff) < 1e-6) return 0.5;
    return Math.max(0.01, Math.min(0.99, -v1 / diff));
  };

  const addSeg = (p1: Point2D, p2: Point2D) => {
    const k1 = key(p1.x, p1.y);
    const k2 = key(p2.x, p2.y);
    if (k1 === k2) return;
    segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, k1, k2 });
  };

  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const tl = valAt(x, y);
      const tr = valAt(x + 1, y);
      const br = valAt(x + 1, y + 1);
      const bl = valAt(x, y + 1);

      const mask =
        (tl > 0 ? 8 : 0) |
        (tr > 0 ? 4 : 0) |
        (br > 0 ? 2 : 0) |
        (bl > 0 ? 1 : 0);

      if (mask === 0 || mask === 15) continue;

      const top = (): Point2D => ({ x: x + interp(tl, tr), y });
      const right = (): Point2D => ({ x: x + 1, y: y + interp(tr, br) });
      const bottom = (): Point2D => ({ x: x + interp(bl, br), y: y + 1 });
      const left = (): Point2D => ({ x, y: y + interp(tl, bl) });

      switch (mask) {
        case 1:
          addSeg(left(), bottom());
          break;
        case 2:
          addSeg(bottom(), right());
          break;
        case 3:
          addSeg(left(), right());
          break;
        case 4:
          addSeg(right(), top());
          break;
        case 5: {
          const avg = (tl + tr + br + bl) * 0.25;
          if (avg > 0) {
            addSeg(left(), top());
            addSeg(right(), bottom());
          } else {
            addSeg(left(), bottom());
            addSeg(right(), top());
          }
          break;
        }
        case 6:
          addSeg(bottom(), top());
          break;
        case 7:
          addSeg(left(), top());
          break;
        case 8:
          addSeg(top(), left());
          break;
        case 9:
          addSeg(top(), bottom());
          break;
        case 10: {
          const avg = (tl + tr + br + bl) * 0.25;
          if (avg > 0) {
            addSeg(top(), right());
            addSeg(bottom(), left());
          } else {
            addSeg(top(), left());
            addSeg(bottom(), right());
          }
          break;
        }
        case 11:
          addSeg(top(), right());
          break;
        case 12:
          addSeg(right(), left());
          break;
        case 13:
          addSeg(right(), bottom());
          break;
        case 14:
          addSeg(bottom(), left());
          break;
      }
    }
  }

  // Stitch segments into closed loops using adjacency map
  const adj = new Map<string, number[]>();
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (!adj.has(s.k1)) adj.set(s.k1, []);
    adj.get(s.k1)!.push(i);
    if (!adj.has(s.k2)) adj.set(s.k2, []);
    adj.get(s.k2)!.push(i);
  }

  const used = new Uint8Array(segments.length);
  const loops: Point2D[][] = [];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s0 = segments[i];
    const loop: Point2D[] = [
      { x: s0.x1, y: -s0.y1 }, // Flip Y for 3D Y-up
      { x: s0.x2, y: -s0.y2 },
    ];
    let currKey = s0.k2;
    const startKey = s0.k1;

    let guard = 0;
    while (currKey !== startKey && guard < segments.length + 2) {
      guard++;
      const neighbors = adj.get(currKey);
      if (!neighbors) break;
      let nextIdx = -1;
      for (const ni of neighbors) {
        if (!used[ni]) {
          nextIdx = ni;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const ns = segments[nextIdx];
      if (ns.k1 === currKey) {
        loop.push({ x: ns.x2, y: -ns.y2 });
        currKey = ns.k2;
      } else {
        loop.push({ x: ns.x1, y: -ns.y1 });
        currKey = ns.k1;
      }
    }

    if (loop.length >= 4 && currKey === startKey) {
      loop.pop(); // remove closing duplicate
      if (Math.abs(polygonArea2D(loop)) >= minAreaPx) {
        let processed = rdpClosed(loop, simplifyTolerance);
        if (smoothingPasses > 0) {
          processed = chaikinClosed(processed, Math.min(3, smoothingPasses));
        }
        if (processed.length >= 3 && Math.abs(polygonArea2D(processed)) >= minAreaPx * 0.5) {
          loops.push(processed);
        }
      }
    }
  }

  return loops;
}
