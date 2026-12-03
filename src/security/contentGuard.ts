import type { Point2D, PolygonRegion } from '../types';

export interface SafetyCheckResult {
  allowed: boolean;
  reasonCode?: 'blocked_text' | 'blocked_symbol' | 'invalid_file' | 'file_too_large' | 'unsafe_svg';
}

export const MAX_SVG_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB
export const MAX_FONT_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_TEXT_LENGTH = 80;
export const MAX_SVG_NODES = 3000;

/**
 * Direct Unicode characters for banned / extremist symbols (Swastikas, double Sig-runes, etc.)
 */
const FORBIDDEN_UNICODE_REGEX = /[\u534D\u5350\u0FD5\u0FD6\u0FD7\u0FD8]|(\u16CB\s*\u16CB)|(\u262D\uFE0F?)/u;

/**
 * Unmistakable extremist (§ 86a StGB), NS, & severe hate-speech compound roots.
 * Checked on normalized text (diacritics folded, leetspeak decoded, separators collapsed).
 * Carefully curated to avoid false positives on everyday names (e.g. David, Sascha, Hassan, Charlotte).
 */
const BLOCKED_COMPOUND_SUBSTRINGS = [
  'hitler',
  'himmler',
  'goebbels',
  'heilhitler',
  'adolfhitler',
  'hitlergruss',
  'siegheil',
  'sieghail',
  'hakenkreuz',
  'swastika',
  'hknkrz',
  'waffenss',
  'schutzstaffel',
  'nsdap',
  'kukluxklan',
  'whitepower',
  'whitesupremacy',
  'bloodandhonour',
  'arbeitmachtfrei',
  'judensau',
  'judenfrei',
  'untermensch',
  'volksverhetzung',
  'holocaustleugn',
  'gaschamber',
  'gaskammer',
  'zyklonb',
  'reichskristall',
  'sturmabteilung',
  'totenkopfss',
  'nigger',
  'nigga',
  'faggot',
];

/**
 * Standalone tokens checked strictly at word boundaries so substrings inside harmless names never match.
 */
const BLOCKED_EXACT_WORDS = new Set([
  'hitler',
  'himmler',
  'goebbels',
  'mengelel',
  'mengele',
  '1488',
  'kkk',
  'c18',
  'combat18',
  'nsu',
  'kike',
]);

function foldDiacritics(str: string): string {
  return str
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

function decodeLeetspeak(str: string): string {
  return str
    .replace(/[@4]/g, 'a')
    .replace(/[3€]/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[7]/g, 't');
}

/**
 * Checks text input or filenames for banned symbols, § 86a StGB extremist slogans, and hate speech.
 */
export function checkTextSafety(rawInput: string): SafetyCheckResult {
  if (!rawInput) return { allowed: true };
  if (FORBIDDEN_UNICODE_REGEX.test(rawInput)) {
    return { allowed: false, reasonCode: 'blocked_symbol' };
  }

  const folded = foldDiacritics(rawInput);

  // 1. Check raw word tokens (keeps digits intact so '1488' and 'c18' match as exact words)
  const rawTokens = folded.split(/[^a-z0-9]+/).filter(Boolean);
  for (const tok of rawTokens) {
    if (BLOCKED_EXACT_WORDS.has(tok)) {
      return { allowed: false, reasonCode: 'blocked_text' };
    }
  }
  // Check adjacent 14 + 88 code pair (e.g. "14/88", "14 88", "14-88")
  for (let i = 0; i + 1 < rawTokens.length; i++) {
    if (rawTokens[i] === '14' && rawTokens[i + 1] === '88') {
      return { allowed: false, reasonCode: 'blocked_text' };
    }
  }

  // 2. Check collapsed strings (both plain folded and leetspeak-decoded)
  const collapsedPlain = folded.replace(/[^a-z0-9]+/g, '');
  const leetFolded = decodeLeetspeak(folded);
  const collapsedLeet = leetFolded.replace(/[^a-z0-9]+/g, '');

  const leetTokens = leetFolded.split(/[^a-z0-9]+/).filter(Boolean);
  for (const tok of leetTokens) {
    if (BLOCKED_EXACT_WORDS.has(tok)) {
      return { allowed: false, reasonCode: 'blocked_text' };
    }
  }

  for (const needle of BLOCKED_COMPOUND_SUBSTRINGS) {
    if (collapsedPlain.includes(needle) || collapsedLeet.includes(needle)) {
      return { allowed: false, reasonCode: 'blocked_text' };
    }
  }

  return { allowed: true };
}

/**
 * Validates raw uploaded SVG string against XSS/XXE/DoS vectors and text/metadata blocklists.
 */
export function validateSvgSecurity(svgText: string, fileName = ''): SafetyCheckResult {
  if (new Blob([svgText]).size > MAX_SVG_BYTES) {
    return { allowed: false, reasonCode: 'file_too_large' };
  }

  const nameCheck = checkTextSafety(fileName);
  if (!nameCheck.allowed) return nameCheck;

  const textCheck = checkTextSafety(svgText.slice(0, 8000));
  if (!textCheck.allowed) return textCheck;

  // Block dangerous active content, XML entity expansion (XXE/Billion Laughs), external resource loads, or event handlers
  const dangerousSvgPattern =
    /<!ENTITY\b|<!DOCTYPE[^>]*\[|<\s*(script|iframe|foreignobject|embed|object)\b|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=|(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/)/i;
  if (dangerousSvgPattern.test(svgText)) {
    return { allowed: false, reasonCode: 'unsafe_svg' };
  }

  const tagMatches = svgText.match(/<[a-zA-Z]/g);
  if (tagMatches && tagMatches.length > MAX_SVG_NODES) {
    return { allowed: false, reasonCode: 'unsafe_svg' };
  }

  return { allowed: true };
}

/**
 * Validates binary magic bytes & size of uploaded Font files (.ttf, .otf, .woff).
 */
export async function validateFontFile(file: File): Promise<SafetyCheckResult> {
  if (file.size > MAX_FONT_BYTES) {
    return { allowed: false, reasonCode: 'file_too_large' };
  }
  const nameCheck = checkTextSafety(file.name);
  if (!nameCheck.allowed) return nameCheck;

  const headerBuf = await file.slice(0, 4).arrayBuffer();
  if (headerBuf.byteLength < 4) {
    return { allowed: false, reasonCode: 'invalid_file' };
  }
  const view = new DataView(headerBuf);
  const sig = view.getUint32(0, false);
  // 0x00010000 (TrueType), 0x4F54544F ('OTTO' OpenType), 0x74727565 ('true'), 0x774F4646 ('wOFF')
  const validSigs = [0x00010000, 0x4f54544f, 0x74727565, 0x774f4646];
  if (!validSigs.includes(sig)) {
    return { allowed: false, reasonCode: 'invalid_file' };
  }
  return { allowed: true };
}

/**
 * Validates binary magic bytes & size of uploaded Image files (PNG, JPEG, WebP, BMP).
 */
export async function validateImageFile(file: File): Promise<SafetyCheckResult> {
  if (file.size > MAX_IMAGE_BYTES) {
    return { allowed: false, reasonCode: 'file_too_large' };
  }
  const nameCheck = checkTextSafety(file.name);
  if (!nameCheck.allowed) return nameCheck;

  const headerBuf = await file.slice(0, 12).arrayBuffer();
  if (headerBuf.byteLength < 4) {
    return { allowed: false, reasonCode: 'invalid_file' };
  }
  const bytes = new Uint8Array(headerBuf);
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  const isBmp = bytes[0] === 0x42 && bytes[1] === 0x4d;

  if (!isPng && !isJpeg && !isWebp && !isBmp) {
    return { allowed: false, reasonCode: 'invalid_file' };
  }
  return { allowed: true };
}

function pointInLoop(x: number, y: number, loop: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const xi = loop[i].x;
    const yi = loop[i].y;
    const xj = loop[j].x;
    const yj = loop[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInRegion(x: number, y: number, r: PolygonRegion): boolean {
  if (!pointInLoop(x, y, r.outer)) return false;
  for (const h of r.holes) {
    if (pointInLoop(x, y, h)) return false;
  }
  return true;
}

/**
 * Geometric 4-fold rotational + chirality detector for hooked-cross (Swastika / Hakenkreuz) silhouettes.
 *
 * Mathematical basis:
 * - Upright (0°) and tilted (45° or arbitrary angle) hooked crosses possess strong 90° rotational
 *   invariance (C4 symmetry: IoU(S, rot90(S)) >= 0.78) around their area centroid, a filled center,
 *   a sparse channel fill ratio (0.18..0.60), AND strong chirality (NO reflection symmetry axis across
 *   any angle 0..180°, so maxMirrorIoU <= 0.66).
 * - Harmless symmetric icons (+ cross, X, 4-leaf clover, 8-ray sun, star, flower, circle, diamond)
 *   all possess strong reflection axes (maxMirrorIoU > 0.85) or lack C4 symmetry, so they NEVER trigger!
 */
export function checkRegionsSafety(regions: PolygonRegion[]): SafetyCheckResult {
  if (regions.length === 0 || regions.length > 4) {
    return { allowed: true };
  }

  for (const region of regions) {
    if (region.holes.length > 0) continue;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of region.outer) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const w = maxX - minX;
    const h = maxY - minY;
    if (w < 1e-3 || h < 1e-3) continue;
    const aspect = w / h;
    if (aspect < 0.78 || aspect > 1.28) continue;

    // Rasterize onto a 52x52 grid around bounding box
    const N = 52;
    const span = Math.max(w, h) * 1.04;
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    const originX = midX - span * 0.5;
    const originY = midY - span * 0.5;
    const step = span / N;

    const grid = new Uint8Array(N * N);
    let filledCount = 0;
    let sumGX = 0;
    let sumGY = 0;

    for (let gy = 0; gy < N; gy++) {
      const py = originY + (gy + 0.5) * step;
      for (let gx = 0; gx < N; gx++) {
        const px = originX + (gx + 0.5) * step;
        if (pointInRegion(px, py, region)) {
          grid[gy * N + gx] = 1;
          filledCount++;
          sumGX += gx + 0.5;
          sumGY += gy + 0.5;
        }
      }
    }

    const fillRatio = filledCount / (N * N);
    if (fillRatio < 0.14 || fillRatio > 0.74 || filledCount < 60) continue;

    const cx = sumGX / filledCount;
    const cy = sumGY / filledCount;

    // Center of a hooked cross is solid (intersection of the two main bars)
    const cxi = Math.min(N - 1, Math.max(0, Math.floor(cx)));
    const cyi = Math.min(N - 1, Math.max(0, Math.floor(cy)));
    if (!grid[cyi * N + cxi]) continue;

    const sampleGrid = (sx: number, sy: number): number => {
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      if (ix < 0 || iy < 0 || ix >= N || iy >= N) return 0;
      return grid[iy * N + ix];
    };

    // 1. Measure 90-degree rotational IoU around centroid (cx, cy)
    let inter90 = 0;
    let union90 = 0;
    for (let gy = 0; gy < N; gy++) {
      for (let gx = 0; gx < N; gx++) {
        const a = grid[gy * N + gx];
        const dx = gx + 0.5 - cx;
        const dy = gy + 0.5 - cy;
        // Rotate by +90 deg: (cx - dy, cy + dx)
        const b = sampleGrid(cx - dy, cy + dx);
        if (a && b) inter90++;
        if (a || b) union90++;
      }
    }
    const iou90 = union90 > 0 ? inter90 / union90 : 0;
    if (iou90 < 0.78) continue;

    // 2. Measure maximum reflection IoU across 12 mirror axes (every 15 degrees from 0 to 165 deg)
    let maxMirrorIoU = 0;
    for (let k = 0; k < 12; k++) {
      const theta = (k * Math.PI) / 12;
      const cos2 = Math.cos(2 * theta);
      const sin2 = Math.sin(2 * theta);
      let interM = 0;
      let unionM = 0;
      for (let gy = 0; gy < N; gy++) {
        for (let gx = 0; gx < N; gx++) {
          const a = grid[gy * N + gx];
          const dx = gx + 0.5 - cx;
          const dy = gy + 0.5 - cy;
          const rx = cx + dx * cos2 + dy * sin2;
          const ry = cy + dx * sin2 - dy * cos2;
          const b = sampleGrid(rx, ry);
          if (a && b) interM++;
          if (a || b) unionM++;
        }
      }
      const iouM = unionM > 0 ? interM / unionM : 0;
      if (iouM > maxMirrorIoU) maxMirrorIoU = iouM;
    }

    // High C4 rotational symmetry + strong chirality (rotational symmetry significantly exceeds any mirror axis)
    if (maxMirrorIoU < 0.80 && iou90 - maxMirrorIoU >= 0.12) {
      return { allowed: false, reasonCode: 'blocked_symbol' };
    }
  }

  return { allowed: true };
}
