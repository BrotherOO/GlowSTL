import ClipperLib from 'clipper-lib';
import type { Font } from 'opentype.js';
import type {
  GeneratedSignResult,
  ModularConfig,
  ModularLetterPart,
  Point2D,
  PolygonRegion,
  SignGeometryDebug,
  SignLandmarks,
  SignParams,
  TriangleMesh,
  WallMountStyle,
} from '../types';
import { extractPerCharContours } from '../vectorize/fontVector';
import { computeCustomCableExitCut, makeOrientedRect, pointInRegions } from './chamberTunnels';
import {
  CLIPPER_SCALE,
  diffRegions,
  getRegionsBounds,
  intersectRegions,
  offsetRegions,
  polygonArea2D,
  polyTreeToRegions,
  toClipperPath,
  unionRegions,
  type SlabLayer,
} from './clipperOps';
import { buildMeshFromSlabs } from './mesher';

/**
 * Stroke an open polyline into a round-capped 2D PolygonRegion[] using ClipperOffset.
 */
function strokePolyline(points: Point2D[], widthMm: number): PolygonRegion[] {
  if (points.length < 2 || widthMm <= 0.1) return [];
  const co = new ClipperLib.ClipperOffset(2.5, 0.04 * CLIPPER_SCALE);
  co.AddPath(
    toClipperPath(points),
    ClipperLib.JoinType.jtRound,
    ClipperLib.EndType.etOpenRound
  );
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, widthMm * 0.5 * CLIPPER_SCALE);
  return polyTreeToRegions(tree);
}

function makeCircleRegion(cx: number, cy: number, radius: number, segs = 28): PolygonRegion[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return [{ outer: pts, holes: [] }];
}

function translateRegions(regions: PolygonRegion[], dx: number, dy: number): PolygonRegion[] {
  return regions.map((r) => ({
    outer: r.outer.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    holes: r.holes.map((h) => h.map((p) => ({ x: p.x + dx, y: p.y + dy }))),
  }));
}

function translateMesh(mesh: TriangleMesh, dx: number, dy: number, dz = 0): TriangleMesh {
  if (mesh.triangleCount === 0) return mesh;
  const pos = new Float32Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    pos[i] = mesh.positions[i] + dx;
    pos[i + 1] = mesh.positions[i + 1] + dy;
    pos[i + 2] = mesh.positions[i + 2] + dz;
  }
  return {
    positions: pos,
    normals: mesh.normals.slice(),
    triangleCount: mesh.triangleCount,
    bounds: {
      minX: mesh.bounds.minX + dx,
      minY: mesh.bounds.minY + dy,
      minZ: mesh.bounds.minZ + dz,
      maxX: mesh.bounds.maxX + dx,
      maxY: mesh.bounds.maxY + dy,
      maxZ: mesh.bounds.maxZ + dz,
    },
  };
}

function centerMeshXY(mesh: TriangleMesh): TriangleMesh {
  if (mesh.triangleCount === 0) return mesh;
  const cx = Math.round(((mesh.bounds.minX + mesh.bounds.maxX) * 0.5) * 1000) / 1000;
  const cy = Math.round(((mesh.bounds.minY + mesh.bounds.maxY) * 0.5) * 1000) / 1000;
  return translateMesh(mesh, -cx, -cy, 0);
}

function mergeMeshes(meshes: TriangleMesh[]): TriangleMesh {
  const valid = meshes.filter((m) => m.triangleCount > 0);
  if (valid.length === 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      triangleCount: 0,
      bounds: { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 },
    };
  }
  let totalLen = 0;
  let totalTris = 0;
  for (const m of valid) {
    totalLen += m.positions.length;
    totalTris += m.triangleCount;
  }
  const positions = new Float32Array(totalLen);
  const normals = new Float32Array(totalLen);
  let offset = 0;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const m of valid) {
    positions.set(m.positions, offset);
    normals.set(m.normals, offset);
    offset += m.positions.length;
    if (m.bounds.minX < minX) minX = m.bounds.minX;
    if (m.bounds.minY < minY) minY = m.bounds.minY;
    if (m.bounds.minZ < minZ) minZ = m.bounds.minZ;
    if (m.bounds.maxX > maxX) maxX = m.bounds.maxX;
    if (m.bounds.maxY > maxY) maxY = m.bounds.maxY;
    if (m.bounds.maxZ > maxZ) maxZ = m.bounds.maxZ;
  }

  return {
    positions,
    normals,
    triangleCount: totalTris,
    bounds: { minX, minY, minZ, maxX, maxY, maxZ },
  };
}

/**
 * Vector stroke paths for digits 0-9 in normalized [0..1] x [0..1] Y-up coordinates
 * for crisp nozzle-friendly sequence numbering embossed on the inner floor.
 */
const DIGIT_STROKES: Record<string, Point2D[][]> = {
  '0': [
    [
      { x: 0.15, y: 0.2 },
      { x: 0.15, y: 0.8 },
      { x: 0.5, y: 0.95 },
      { x: 0.85, y: 0.8 },
      { x: 0.85, y: 0.2 },
      { x: 0.5, y: 0.05 },
      { x: 0.15, y: 0.2 },
    ],
  ],
  '1': [
    [
      { x: 0.25, y: 0.72 },
      { x: 0.55, y: 0.95 },
      { x: 0.55, y: 0.05 },
    ],
    [
      { x: 0.25, y: 0.05 },
      { x: 0.85, y: 0.05 },
    ],
  ],
  '2': [
    [
      { x: 0.15, y: 0.75 },
      { x: 0.45, y: 0.95 },
      { x: 0.82, y: 0.82 },
      { x: 0.82, y: 0.58 },
      { x: 0.15, y: 0.05 },
      { x: 0.88, y: 0.05 },
    ],
  ],
  '3': [
    [
      { x: 0.18, y: 0.82 },
      { x: 0.5, y: 0.95 },
      { x: 0.82, y: 0.78 },
      { x: 0.52, y: 0.52 },
      { x: 0.85, y: 0.25 },
      { x: 0.5, y: 0.05 },
      { x: 0.18, y: 0.18 },
    ],
  ],
  '4': [
    [
      { x: 0.7, y: 0.05 },
      { x: 0.7, y: 0.95 },
      { x: 0.12, y: 0.32 },
      { x: 0.88, y: 0.32 },
    ],
  ],
  '5': [
    [
      { x: 0.82, y: 0.95 },
      { x: 0.2, y: 0.95 },
      { x: 0.18, y: 0.55 },
      { x: 0.58, y: 0.58 },
      { x: 0.85, y: 0.35 },
      { x: 0.55, y: 0.05 },
      { x: 0.18, y: 0.15 },
    ],
  ],
  '6': [
    [
      { x: 0.78, y: 0.88 },
      { x: 0.42, y: 0.95 },
      { x: 0.15, y: 0.55 },
      { x: 0.18, y: 0.18 },
      { x: 0.52, y: 0.05 },
      { x: 0.85, y: 0.25 },
      { x: 0.55, y: 0.52 },
      { x: 0.18, y: 0.45 },
    ],
  ],
  '7': [
    [
      { x: 0.15, y: 0.95 },
      { x: 0.85, y: 0.95 },
      { x: 0.38, y: 0.05 },
    ],
  ],
  '8': [
    [
      { x: 0.5, y: 0.52 },
      { x: 0.2, y: 0.72 },
      { x: 0.5, y: 0.95 },
      { x: 0.8, y: 0.72 },
      { x: 0.5, y: 0.52 },
      { x: 0.16, y: 0.26 },
      { x: 0.5, y: 0.05 },
      { x: 0.84, y: 0.26 },
      { x: 0.5, y: 0.52 },
    ],
  ],
  '9': [
    [
      { x: 0.82, y: 0.55 },
      { x: 0.48, y: 0.45 },
      { x: 0.18, y: 0.68 },
      { x: 0.5, y: 0.95 },
      { x: 0.82, y: 0.72 },
      { x: 0.8, y: 0.32 },
      { x: 0.45, y: 0.05 },
      { x: 0.2, y: 0.12 },
    ],
  ],
};

function makeNumberRegions(label: string, cx: number, cy: number, heightMm: number): PolygonRegion[] {
  const digits = Array.from(label).filter((d) => DIGIT_STROKES[d]);
  if (digits.length === 0) return [];
  const charW = heightMm * 0.62;
  const gap = heightMm * 0.18;
  const totalW = digits.length * charW + (digits.length - 1) * gap;
  const startX = cx - totalW * 0.5;
  const startY = cy - heightMm * 0.5;
  const strokeW = Math.max(0.95, heightMm * 0.19);

  const all: PolygonRegion[] = [];
  digits.forEach((d, idx) => {
    const ox = startX + idx * (charW + gap);
    for (const poly of DIGIT_STROKES[d]) {
      const scaled = poly.map((p) => ({
        x: ox + p.x * charW,
        y: startY + p.y * heightMm,
      }));
      all.push(...strokePolyline(scaled, strokeW));
    }
  });

  return unionRegions(all);
}

/**
 * Intersects a horizontal scanline `y` with a set of PolygonRegions, returning sorted [xEnter, xExit] spans.
 */
function scanlineSpans(regions: PolygonRegion[], y: number): [number, number][] {
  const xs: number[] = [];
  for (const r of regions) {
    const loops = [r.outer, ...r.holes];
    for (const loop of loops) {
      for (let i = 0, n = loop.length; i < n; i++) {
        const p1 = loop[i];
        const p2 = loop[(i + 1) % n];
        if ((p1.y <= y && p2.y > y) || (p2.y <= y && p1.y > y)) {
          const t = (y - p1.y) / (p2.y - p1.y);
          xs.push(p1.x + t * (p2.x - p1.x));
        }
      }
    }
  }
  xs.sort((a, b) => a - b);
  const spans: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] > xs[i] + 1e-4) {
      spans.push([xs[i], xs[i + 1]]);
    }
  }
  return spans;
}

/**
 * Intersects a vertical scanline `x` with PolygonRegions, returning sorted [yEnter, yExit] spans.
 */
function verticalScanlineSpans(regions: PolygonRegion[], x: number): [number, number][] {
  const ys: number[] = [];
  for (const r of regions) {
    const loops = [r.outer, ...r.holes];
    for (const loop of loops) {
      for (let i = 0, n = loop.length; i < n; i++) {
        const p1 = loop[i];
        const p2 = loop[(i + 1) % n];
        if ((p1.x <= x && p2.x > x) || (p2.x <= x && p1.x > x)) {
          const t = (x - p1.x) / (p2.x - p1.x);
          ys.push(p1.y + t * (p2.y - p1.y));
        }
      }
    }
  }
  ys.sort((a, b) => a - b);
  const spans: [number, number][] = [];
  for (let i = 0; i + 1 < ys.length; i += 2) {
    if (ys[i + 1] > ys[i] + 1e-4) {
      spans.push([ys[i], ys[i + 1]]);
    }
  }
  return spans;
}

/**
 * Finds the best widest interior point inside `regions` within normalized Y range [yFracMin, yFracMax].
 */
function findBestInteriorSpot(
  regions: PolygonRegion[],
  yFracMin = 0.15,
  yFracMax = 0.85,
  samples = 24
): { pt: Point2D; spanWidth: number } | null {
  if (regions.length === 0) return null;
  const b = getRegionsBounds(regions);
  if (b.maxY <= b.minY + 0.5) return null;

  let bestPt: Point2D | null = null;
  let bestW = 0;

  for (let i = 0; i <= samples; i++) {
    const t = yFracMin + ((yFracMax - yFracMin) * i) / samples;
    const y = b.minY + (b.maxY - b.minY) * t;
    const spans = scanlineSpans(regions, y);
    for (const [x0, x1] of spans) {
      const w = x1 - x0;
      if (w > bestW) {
        bestW = w;
        bestPt = { x: (x0 + x1) * 0.5, y };
      }
    }
  }

  return bestPt ? { pt: bestPt, spanWidth: bestW } : null;
}

/**
 * Finds the exact X-shift `dx` for `rightRegions` so that `leftRegions` and `translate(rightRegions, dx, 0)`
 * just touch horizontally along their shared Y-band.
 */
function computeHorizontalTouchShift(
  leftRegions: PolygonRegion[],
  rightRegions: PolygonRegion[]
): number {
  const bL = getRegionsBounds(leftRegions);
  const bR = getRegionsBounds(rightRegions);
  const yLow = Math.max(bL.minY, bR.minY);
  const yHigh = Math.min(bL.maxY, bR.maxY);

  if (yHigh <= yLow + 0.4) {
    return bL.maxX - bR.minX;
  }

  let maxShift = -Infinity;
  const steps = 72;
  for (let i = 1; i < steps; i++) {
    const y = yLow + ((yHigh - yLow) * i) / steps;
    const spansL = scanlineSpans(leftRegions, y);
    const spansR = scanlineSpans(rightRegions, y);
    if (spansL.length > 0 && spansR.length > 0) {
      const rightmostL = spansL[spansL.length - 1][1];
      const leftmostR = spansR[0][0];
      const shift = rightmostL - leftmostR;
      if (shift > maxShift) {
        maxShift = shift;
      }
    }
  }

  if (!Number.isFinite(maxShift)) {
    return bL.maxX - bR.minX;
  }
  return maxShift;
}

/**
 * Connects floating character islands (such as 'i'-dot, 'j'-dot, umlaut dots 'ä'/'ö'/'ü', '!')
 * to the main stem of the same character so each character prints as a single cohesive housing.
 */
function connectFloatingSatelliteIslands(
  footprint: PolygonRegion[],
  cavities: PolygonRegion[],
  outerWallMm: number,
  channelWidthMm: number
): { footprint: PolygonRegion[]; dotChannels: PolygonRegion[] } {
  if (footprint.length <= 1) {
    return { footprint, dotChannels: [] };
  }

  // Sort components by area descending so index 0 is the main letter stem/body
  const sorted = [...footprint].sort(
    (a, b) => Math.abs(polygonArea2D(b.outer)) - Math.abs(polygonArea2D(a.outer))
  );
  let mergedFootprint: PolygonRegion[] = [sorted[0]];
  const dotChannels: PolygonRegion[] = [];

  for (let s = 1; s < sorted.length; s++) {
    const sat = sorted[s];
    let bestD = Infinity;
    let bestMainPt: Point2D = sorted[0].outer[0];
    let bestSatPt: Point2D = sat.outer[0];

    for (const comp of mergedFootprint) {
      for (const pm of comp.outer) {
        for (const ps of sat.outer) {
          const d = Math.hypot(pm.x - ps.x, pm.y - ps.y);
          if (d < bestD) {
            bestD = d;
            bestMainPt = pm;
            bestSatPt = ps;
          }
        }
      }
    }

    const dx = bestSatPt.x - bestMainPt.x;
    const dy = bestSatPt.y - bestMainPt.y;
    const len = Math.max(1e-4, Math.hypot(dx, dy));
    const ux = dx / len;
    const uy = dy / len;

    // Extend bridge slightly into both shapes for clean boolean union
    const pA = { x: bestMainPt.x - ux * 2.5, y: bestMainPt.y - uy * 2.5 };
    const pB = { x: bestSatPt.x + ux * 2.5, y: bestSatPt.y + uy * 2.5 };
    const bridgeWidth = Math.max(4.5, outerWallMm * 1.45);
    const neckPoly = strokePolyline([pA, pB], bridgeWidth);

    mergedFootprint = unionRegions([...mergedFootprint, sat, ...neckPoly]);

    // If both main body and dot have cavities and bridge is wide enough, add internal wire/light channel
    if (cavities.length > 1 && bridgeWidth >= 6.4) {
      const innerCutW = Math.min(channelWidthMm * 0.5, bridgeWidth - 3.0);
      if (innerCutW >= 2.6) {
        const pCa = { x: bestMainPt.x - ux * (outerWallMm + 2.0), y: bestMainPt.y - uy * (outerWallMm + 2.0) };
        const pCb = { x: bestSatPt.x + ux * (outerWallMm + 2.0), y: bestSatPt.y + uy * (outerWallMm + 2.0) };
        const rawDotTunnel = strokePolyline([pCa, pCb], innerCutW);
        const safeEnvelope = offsetRegions(mergedFootprint, -1.4, 'round');
        dotChannels.push(...intersectRegions(rawDotTunnel, safeEnvelope));
      }
    }
  }

  return { footprint: mergedFootprint, dotChannels };
}

/**
 * Computes an automatic, flush-walled LED cable channel connecting `shelfInnerA` and `shelfInnerB`
 * across their shared glue joint, tracking curved walls across the full tunnel height so no
 * protruding lips or cylindrical stubs block the passage, while keeping glue margins ("Futter") intact.
 */
function computeInterLetterChannel(
  footprintA: PolygonRegion[],
  footprintB: PolygonRegion[],
  shelfInnerA: PolygonRegion[],
  shelfInnerB: PolygonRegion[],
  targetWidthMm: number
): PolygonRegion[] {
  const combinedOuter = unionRegions([...footprintA, ...footprintB]);
  const safeInteriorEnvelope = offsetRegions(combinedOuter, -1.8, 'round');
  if (safeInteriorEnvelope.length === 0) return [];

  const bA = getRegionsBounds(shelfInnerA);
  const bB = getRegionsBounds(shelfInnerB);
  const yLow = Math.max(bA.minY, bB.minY);
  const yHigh = Math.min(bA.maxY, bB.maxY);

  // Build list of candidate widths from targetWidthMm down to 4.5 mm (prefer widest clean corridor)
  const candidateWidths: number[] = [];
  for (let w = Math.max(4.5, targetWidthMm); w >= 4.5; w -= 1.5) {
    candidateWidths.push(Math.round(w * 10) / 10);
  }
  if (candidateWidths[candidateWidths.length - 1] > 4.5) {
    candidateWidths.push(4.5);
  }

  let bestCandidate: {
    ribbon: PolygonRegion[];
    score: number;
  } | null = null;

  const numSub = 7;

  if (yHigh > yLow + 5.0) {
    const samples = 48;
    for (let i = 2; i < samples - 1; i++) {
      const frac = i / samples;
      const yCenter = yLow + (yHigh - yLow) * frac;

      for (const w of candidateWidths) {
        const yMinBand = yCenter - w * 0.5;
        const yMaxBand = yCenter + w * 0.5;
        if (yMinBand < yLow + 0.3 || yMaxBand > yHigh - 0.3) continue;

        let validBand = true;
        const leftPts: Point2D[] = [];
        const rightPts: Point2D[] = [];
        let minMarginV = Infinity;
        let maxGap = 0;

        for (let s = 0; s < numSub; s++) {
          const ys = yMinBand + (w * s) / (numSub - 1);
          const spansA = scanlineSpans(shelfInnerA, ys);
          const spansB = scanlineSpans(shelfInnerB, ys);
          if (spansA.length === 0 || spansB.length === 0) {
            validBand = false;
            break;
          }

          const rightSpanA = spansA[spansA.length - 1];
          const leftSpanB = spansB[0];
          if (rightSpanA[1] - rightSpanA[0] < 2.0 || leftSpanB[1] - leftSpanB[0] < 2.0) {
            validBand = false;
            break;
          }

          const x1 = rightSpanA[1];
          const x2 = leftSpanB[0];
          const gapLen = x2 - x1;
          if (gapLen <= 0.2 || gapLen > 38) {
            validBand = false;
            break;
          }
          if (gapLen > maxGap) maxGap = gapLen;

          // Verify horizontal passage [x1, x2] stays strictly inside safeInteriorEnvelope
          const envSpans = scanlineSpans(safeInteriorEnvelope, ys);
          const envCovered = envSpans.some(([ex0, ex1]) => ex0 <= x1 - 0.1 && ex1 >= x2 + 0.1);
          if (!envCovered) {
            validBand = false;
            break;
          }

          // Check solid vertical glue margins ("Futter") >= 2.0 mm at bridge midpoint
          const xMid = (x1 + x2) * 0.5;
          const vSpans = verticalScanlineSpans(combinedOuter, xMid);
          const containingV = vSpans.find(([vy0, vy1]) => vy0 <= yMinBand && vy1 >= yMaxBand);
          if (!containingV) {
            validBand = false;
            break;
          }
          const mBot = yMinBand - containingV[0];
          const mTop = containingV[1] - yMaxBand;
          const mMin = Math.min(mBot, mTop);
          if (mMin < 2.0) {
            validBand = false;
            break;
          }
          if (mMin < minMarginV) minMarginV = mMin;

          const lx = Math.max(rightSpanA[0] + 0.8, x1 - 2.2);
          const rx = Math.min(leftSpanB[1] - 0.8, x2 + 2.2);
          if (rx <= lx + 0.5) {
            validBand = false;
            break;
          }
          leftPts.push({ x: lx, y: ys });
          rightPts.push({ x: rx, y: ys });
        }

        if (!validBand) continue;

        const poly: PolygonRegion[] = [
          {
            outer: [...leftPts, ...rightPts.slice().reverse()],
            holes: [],
          },
        ];
        const cleanRibbon = intersectRegions(unionRegions(poly), safeInteriorEnvelope);
        if (cleanRibbon.length === 0) continue;

        const heightPenalty = Math.abs(frac - 0.36) * 8;
        const score = w * 2.2 + Math.min(6, minMarginV) * 1.4 - maxGap * 0.7 - heightPenalty;
        if (!bestCandidate || score > bestCandidate.score) {
          bestCandidate = { ribbon: cleanRibbon, score };
        }
        // Found widest valid w at this scanline yCenter — no need to shrink w further at same yCenter
        break;
      }
    }
  }

  if (bestCandidate) {
    return bestCandidate.ribbon;
  }

  // Fallback for diagonal joints (e.g. 'L' touching 'V'): sharp oriented segments into shelfInner
  const overlapZone = intersectRegions(
    offsetRegions(footprintA, 0.8, 'round'),
    offsetRegions(footprintB, 0.8, 'round')
  );
  if (overlapZone.length === 0) return [];

  const jb = getRegionsBounds(overlapZone);
  const jointPt: Point2D = { x: (jb.minX + jb.maxX) * 0.5, y: (jb.minY + jb.maxY) * 0.5 };

  const nearestDeepInterior = (shelfInner: PolygonRegion[]): Point2D | null => {
    const shrunk = offsetRegions(shelfInner, -1.8, 'round');
    const pool = shrunk.length > 0 ? shrunk : shelfInner;
    let best: Point2D | null = null;
    let bestDist = Infinity;
    for (const r of pool) {
      for (const p of r.outer) {
        const d = Math.hypot(p.x - jointPt.x, p.y - jointPt.y);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
    }
    return best;
  };

  const pA = nearestDeepInterior(shelfInnerA);
  const pB = nearestDeepInterior(shelfInnerB);
  if (!pA || !pB) return [];

  const jointHeight = jb.maxY - jb.minY;
  const width = Math.max(4.0, Math.min(targetWidthMm, jointHeight - 4.0));
  const segA = makeOrientedRect(pA, jointPt, width);
  const segB = makeOrientedRect(jointPt, pB, width);
  const cornerDisc = makeCircleRegion(jointPt.x, jointPt.y, width * 0.5, 24);
  const rawRoute = unionRegions([...segA, ...segB, ...cornerDisc]);
  return intersectRegions(rawRoute, safeInteriorEnvelope);
}

/**
 * Computes an external side power cable entry channel on the outer left or right letter
 * (1.5 mm above Z=0 so the back wall remains unbroken on the build plate).
 */
function computeSideCableEntry(
  footprint: PolygonRegion[],
  cavity: PolygonRegion[],
  side: 'left' | 'right',
  targetWidthMm: number
): PolygonRegion[] {
  const bCav = getRegionsBounds(cavity);
  const bFoot = getRegionsBounds(footprint);
  if (bCav.maxY <= bCav.minY + 4) return [];

  let bestY: number | null = null;
  let bestTargetX = 0;
  let bestScore = -Infinity;

  for (let i = 3; i <= 26; i++) {
    const frac = i / 45; // Check lower 7%..58% of letter height
    const y = bCav.minY + (bCav.maxY - bCav.minY) * frac;
    const cavSpans = scanlineSpans(cavity, y);
    if (cavSpans.length === 0) continue;

    const span = side === 'left' ? cavSpans[0] : cavSpans[cavSpans.length - 1];
    if (span[1] - span[0] < 2.8) continue;

    const footSpans = scanlineSpans(footprint, y);
    if (footSpans.length === 0) continue;
    const outerEdgeX =
      side === 'left' ? footSpans[0][0] : footSpans[footSpans.length - 1][1];
    const cavEdgeX = side === 'left' ? span[0] : span[1];
    const wallSpan = Math.abs(cavEdgeX - outerEdgeX);
    if (wallSpan > 22) continue;

    const score = (span[1] - span[0]) * 0.4 - wallSpan - Math.abs(frac - 0.24) * 10;
    if (score > bestScore) {
      bestScore = score;
      bestY = y;
      bestTargetX = side === 'left' ? span[0] + 2.5 : span[1] - 2.5;
    }
  }

  if (bestY === null) return [];

  const width = Math.min(targetWidthMm, 10.5);
  const outsideX = side === 'left' ? bFoot.minX - 6 : bFoot.maxX + 6;
  return makeOrientedRect(
    { x: outsideX, y: bestY },
    { x: bestTargetX, y: bestY },
    width
  );
}

interface WallMountSpec {
  center: Point2D;
  slotPoly: PolygonRegion[];
  pocketPoly: PolygonRegion[];
  bossPoly: PolygonRegion[];
}

function buildKeyholeSpecAt(
  footprint: PolygonRegion[],
  cx: number,
  cy: number,
  rHead: number,
  travel: number
): WallMountSpec {
  const qx = Math.round(cx * 100) / 100;
  const qy = Math.round(cy * 100) / 100;
  const yEntry = qy - travel * 0.5;
  const yLock = qy + travel * 0.5;
  const rShaft = Math.max(1.9, Math.min(2.3, rHead * 0.52));

  const entryCircle = makeCircleRegion(qx, yEntry, rHead, 28);
  const lockShaftCircle = makeCircleRegion(qx, yLock, rShaft, 24);
  const shaftRect: PolygonRegion[] = [
    {
      outer: [
        { x: qx - rShaft, y: yEntry },
        { x: qx + rShaft, y: yEntry },
        { x: qx + rShaft, y: yLock },
        { x: qx - rShaft, y: yLock },
      ],
      holes: [],
    },
  ];
  const slotPoly = unionRegions([...entryCircle, ...lockShaftCircle, ...shaftRect]);

  const lockPocketCircle = makeCircleRegion(qx, yLock, rHead, 28);
  const pocketRect: PolygonRegion[] = [
    {
      outer: [
        { x: qx - rHead, y: yEntry },
        { x: qx + rHead, y: yEntry },
        { x: qx + rHead, y: yLock },
        { x: qx - rHead, y: yLock },
      ],
      holes: [],
    },
  ];
  const pocketPoly = unionRegions([...entryCircle, ...lockPocketCircle, ...pocketRect]);

  const bossPoly = intersectRegions(offsetRegions(pocketPoly, 2.2, 'round'), footprint);
  return { center: { x: qx, y: qy }, slotPoly, pocketPoly, bossPoly };
}

function findSharedMountPair(
  safeZones: PolygonRegion[][],
  cutFootprints: PolygonRegion[][],
  bossClipPolys: PolygonRegion[][],
  eligible: { idx: number; sz: PolygonRegion[] }[],
  worldBounds: { minX: number; minY: number; maxX: number; maxY: number },
  rHead: number,
  travel: number,
  n: number,
  requireUpperHalf: boolean,
  requireOutermost: boolean
): (WallMountSpec | null)[] | null {
  const result: (WallMountSpec | null)[] = cutFootprints.map(() => null);
  const worldH = Math.max(1, worldBounds.maxY - worldBounds.minY);
  const upperMinY = worldBounds.minY + worldH * 0.48;

  if (eligible.length === 1) {
    if (requireOutermost && n >= 2) return null;
    const only = eligible[0];
    const spot = requireUpperHalf
      ? findBestInteriorSpot(only.sz, 0.5, 0.86, 24)
      : findBestInteriorSpot(only.sz, 0.5, 0.84, 24) ??
        findBestInteriorSpot(only.sz, 0.3, 0.92, 24);
    if (spot && (!requireUpperHalf || spot.pt.y >= upperMinY)) {
      result[only.idx] = buildKeyholeSpecAt(
        bossClipPolys[only.idx],
        spot.pt.x,
        spot.pt.y,
        rHead,
        travel
      );
      return result;
    }
    return null;
  }

  // Candidate outer pairs prioritized by widest horizontal span (e.g. first & last letter)
  const pairs: [number, number][] = [];
  if (requireOutermost && n >= 2) {
    const hasFirst = eligible.some((e) => e.idx === 0);
    const hasLast = eligible.some((e) => e.idx === n - 1);
    if (!hasFirst || !hasLast) return null;
    pairs.push([0, n - 1]);
  } else {
    for (let li = 0; li < Math.min(3, eligible.length); li++) {
      for (let ri = eligible.length - 1; ri >= Math.max(li + 1, eligible.length - 3); ri--) {
        pairs.push([eligible[li].idx, eligible[ri].idx]);
      }
    }
    pairs.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  }

  for (const [leftIdx, rightIdx] of pairs) {
    const bL = getRegionsBounds(safeZones[leftIdx]);
    const bR = getRegionsBounds(safeZones[rightIdx]);
    const yLow = Math.max(bL.minY, bR.minY, requireUpperHalf ? upperMinY : -Infinity);
    const yHigh = Math.min(bL.maxY, bR.maxY);
    if (yHigh <= yLow + 0.2) continue;

    let bestShared: {
      y: number;
      leftX: number;
      rightX: number;
      score: number;
    } | null = null;

    const samples = 96;
    for (let s = 0; s <= samples; s++) {
      const y = yLow + ((yHigh - yLow) * s) / samples;
      if (requireUpperHalf && y < upperMinY) continue;
      const spansL = scanlineSpans(safeZones[leftIdx], y).filter(([x0, x1]) => x1 - x0 >= 0.25);
      const spansR = scanlineSpans(safeZones[rightIdx], y).filter(([x0, x1]) => x1 - x0 >= 0.25);
      if (spansL.length === 0 || spansR.length === 0) continue;

      // Pick the widest interior span so the mount sits centered away from perimeter LED walls
      const chosenL = spansL.reduce((best, cur) =>
        cur[1] - cur[0] > best[1] - best[0] ? cur : best
      );
      const chosenR = spansR.reduce((best, cur) =>
        cur[1] - cur[0] > best[1] - best[0] ? cur : best
      );

      const minW = Math.min(chosenL[1] - chosenL[0], chosenR[1] - chosenR[0]);
      const frac = (y - worldBounds.minY) / worldH;

      // Strongly prefer upper half (frac >= 0.50, sweet spot ~0.62) centered away from walls
      const aboveCenterBonus = frac >= 0.5 ? 30 : 0;
      const heightScore = -Math.abs(frac - 0.62) * 24;
      const marginScore = Math.min(12, minW) * 1.8;
      const spreadScore = ((chosenR[0] + chosenR[1]) * 0.5 - (chosenL[0] + chosenL[1]) * 0.5) * 0.02;
      const score = aboveCenterBonus + heightScore + marginScore + spreadScore;

      if (!bestShared || score > bestShared.score) {
        bestShared = {
          y,
          leftX: (chosenL[0] + chosenL[1]) * 0.5,
          rightX: (chosenR[0] + chosenR[1]) * 0.5,
          score,
        };
      }
    }

    if (bestShared) {
      const sharedY = Math.round(bestShared.y * 100) / 100;
      result[leftIdx] = buildKeyholeSpecAt(
        bossClipPolys[leftIdx],
        bestShared.leftX,
        sharedY,
        rHead,
        travel
      );
      result[rightIdx] = buildKeyholeSpecAt(
        bossClipPolys[rightIdx],
        bestShared.rightX,
        sharedY,
        rHead,
        travel
      );

      // Only add a 3rd center support on extra-long signs (> 750 mm), and strictly at the EXACT same sharedY!
      const totalSpanW = worldBounds.maxX - worldBounds.minX;
      if (totalSpanW > 750 && n >= 8) {
        const midIdx = Math.floor((leftIdx + rightIdx) / 2);
        for (const candIdx of [midIdx, midIdx - 1, midIdx + 1]) {
          if (candIdx <= leftIdx || candIdx >= rightIdx) continue;
          const midSpans = scanlineSpans(safeZones[candIdx], sharedY).filter(
            ([x0, x1]) => x1 - x0 >= 0.5
          );
          if (midSpans.length > 0) {
            const widestMid = midSpans.reduce((best, cur) =>
              cur[1] - cur[0] > best[1] - best[0] ? cur : best
            );
            result[candIdx] = buildKeyholeSpecAt(
              bossClipPolys[candIdx],
              (widestMid[0] + widestMid[1]) * 0.5,
              sharedY,
              rHead,
              travel
            );
            break;
          }
        }
      }

      return result;
    }
  }

  return null;
}

/**
 * Places recessed keyhole wall-mount hangers across the lamp so that ALL mounts sit on the
 * EXACT SAME horizontal Y line (spirit-level / Wasserwaagen-ready) while keeping interior perimeter walls
 * free for uninterrupted bottom-to-top LED strip routing.
 */
function computeAlignedWallMounts(
  cutFootprints: PolygonRegion[][],
  shelfInners: PolygonRegion[][],
  perLetterTunnels: PolygonRegion[][],
  worldBounds: { minX: number; minY: number; maxX: number; maxY: number },
  screwDiaMm: number,
  wallMountStyle: WallMountStyle
): (WallMountSpec | null)[] {
  const n = cutFootprints.length;
  const emptyResult: (WallMountSpec | null)[] = cutFootprints.map(() => null);
  if (n === 0) return emptyResult;

  const candidateRadii = [Math.max(3.2, screwDiaMm * 0.5), 3.8, 3.2];
  const innerSafeBases = shelfInners.map((si, idx) =>
    intersectRegions(si, offsetRegions(cutFootprints[idx], -1.2, 'round'))
  );
  const tunnelOffsets = perLetterTunnels.map((t) => unionRegions(t));
  const gapTiers = wallMountStyle === 'open' ? [3.5, 2.0, 0.8] : [5.5, 3.8, 2.2, 0.8];

  const passes: { requireUpperHalf: boolean; requireOutermost: boolean }[] = [
    { requireUpperHalf: true, requireOutermost: true },
    { requireUpperHalf: true, requireOutermost: false },
    { requireUpperHalf: false, requireOutermost: false },
  ];

  // Prioritize upper-half placement on outermost letters (parts[0] & parts[n-1]) before any fallback
  for (const { requireUpperHalf, requireOutermost } of passes) {
    for (const rHead of candidateRadii) {
      const travel = Math.min(4.6, rHead * 1.05);
      const bossExtra = wallMountStyle === 'open' ? 0.6 : 2.2;
      const baseHalf = rHead + travel * 0.5 + bossExtra;

      // Place cleanly inside open shelfInner cavity with generous perimeter LED strip clearance
      for (const ledGap of gapTiers) {
        const margin = baseHalf + ledGap;
        const safeZones = innerSafeBases.map((base, idx) => {
          let sz = offsetRegions(base, -margin, 'round');
          const tunnels = tunnelOffsets[idx];
          if (tunnels.length > 0 && sz.length > 0) {
            sz = diffRegions(sz, offsetRegions(tunnels, baseHalf + 1.2, 'round'));
          }
          return sz;
        });
        const eligible = safeZones
          .map((sz, idx) => ({ idx, sz }))
          .filter((item) => item.sz.length > 0);
        if (eligible.length === 0) continue;

        const found = findSharedMountPair(
          safeZones,
          cutFootprints,
          innerSafeBases,
          eligible,
          worldBounds,
          rHead,
          travel,
          n,
          requireUpperHalf,
          requireOutermost
        );
        if (found) return found;
      }

      // Fallback for ultra-thin fonts where open cavity is narrower than a screw pocket
      const fallbackMargin = rHead + travel * 0.5 + 1.8;
      const fallbackZones = cutFootprints.map((foot, idx) => {
        let sz = offsetRegions(foot, -fallbackMargin, 'round');
        const tunnels = tunnelOffsets[idx];
        if (tunnels.length > 0 && sz.length > 0) {
          sz = diffRegions(sz, offsetRegions(tunnels, fallbackMargin, 'round'));
        }
        return sz;
      });
      const fallbackEligible = fallbackZones
        .map((sz, idx) => ({ idx, sz }))
        .filter((item) => item.sz.length > 0);
      if (fallbackEligible.length > 0) {
        const found = findSharedMountPair(
          fallbackZones,
          cutFootprints,
          cutFootprints,
          fallbackEligible,
          worldBounds,
          rHead,
          travel,
          n,
          requireUpperHalf,
          requireOutermost
        );
        if (found) return found;
      }
    }
  }

  return emptyResult;
}

function normalizeSingleGlyphContours(
  contours: Point2D[][],
  scale: number
): PolygonRegion[] {
  const valid = contours.filter((c) => c.length >= 3);
  if (valid.length === 0) return [];
  const scaledPaths: ClipperLib.Paths = valid.map((c) =>
    c.map((p) => ({
      X: Math.round(p.x * scale * CLIPPER_SCALE),
      Y: Math.round(p.y * scale * CLIPPER_SCALE),
    }))
  );
  const c = new ClipperLib.Clipper();
  c.AddPaths(scaledPaths, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return polyTreeToRegions(tree);
}

function regionsEqualApprox(a: PolygonRegion[], b: PolygonRegion[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].outer.length !== b[i].outer.length || a[i].holes.length !== b[i].holes.length) {
      return false;
    }
  }
  return diffRegions(a, b).length === 0 && diffRegions(b, a).length === 0;
}

function sanitizeCharSlug(ch: string): string {
  const map: Record<string, string> = {
    ä: 'ae',
    ö: 'oe',
    ü: 'ue',
    Ä: 'AE',
    Ö: 'OE',
    Ü: 'UE',
    ß: 'ss',
  };
  if (map[ch]) return map[ch];
  const clean = ch.replace(/[^a-zA-Z0-9]/g, '');
  return clean || 'sym';
}

/**
 * Full automated modular multi-letter LED Name Lamp generator:
 * - Individual interlocking letters sized so each letter fits on standard print beds
 * - Optional common bottom shelf alignment
 * - Boolean glue-pocket cutouts with print clearance
 * - Automatic inter-letter LED strip channels (1.5 mm above Z=0 so back stays closed)
 * - Automatic power cable entry (left / right / back)
 * - Recessed keyhole wall-mount hangers with inner protective screw caps
 * - Automatic sequence numbering embossed on the inner floor
 */
export function buildModularTextSign(
  font: Font,
  rawText: string,
  params: SignParams,
  modular: ModularConfig,
  lang: 'de' | 'en' = 'de'
): GeneratedSignResult {
  const warnings: string[] = [];
  const isDE = lang === 'de';
  const rawGlyphs = extractPerCharContours(font, rawText);

  if (rawGlyphs.length === 0) {
    return {
      bodyMesh: {
        positions: new Float32Array(0),
        normals: new Float32Array(0),
        triangleCount: 0,
        bounds: { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 },
      },
      coverMesh: {
        positions: new Float32Array(0),
        normals: new Float32Array(0),
        triangleCount: 0,
        bounds: { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 },
      },
      debug: {
        inputRegions: [],
        bodyOuterRegions: [],
        bodyWallRegions: [],
        bodyShelfRegions: [],
        coverPlateRegions: [],
        coverRimRegions: [],
        channelRegions: [],
        wallMountRegions: [],
      },
      warnings: [
        isDE
          ? 'Bitte mindestens einen Buchstaben eingeben.'
          : 'Please enter at least one letter.',
      ],
      modularParts: [],
    };
  }

  // Compute global raw vertical span so targetHeightMm scales the tallest letter accurately
  let globalRawMinY = Infinity;
  let globalRawMaxY = -Infinity;
  for (const g of rawGlyphs) {
    for (const c of g.contours) {
      for (const p of c) {
        if (p.y < globalRawMinY) globalRawMinY = p.y;
        if (p.y > globalRawMaxY) globalRawMaxY = p.y;
      }
    }
  }
  const rawSpanY = Math.max(1, globalRawMaxY - globalRawMinY);
  const scale = params.targetHeightMm / rawSpanY;

  // Step 1: Build per-letter scaled regions, cavities, footprints, and connect floating dots ('i', 'ä', etc.)
  interface LetterWorkItem {
    char: string;
    wordBreakAfter: boolean;
    inputRegions: PolygonRegion[];
    holes: PolygonRegion[];
    wallCavity: PolygonRegion[];
    shelfInner: PolygonRegion[];
    coverPlate: PolygonRegion[];
    coverRim: PolygonRegion[];
    footprint: PolygonRegion[];
    dotChannels: PolygonRegion[];
  }

  const items: LetterWorkItem[] = [];

  for (const g of rawGlyphs) {
    let inputRegions = normalizeSingleGlyphContours(g.contours, scale);
    if (inputRegions.length === 0) continue;

    // Align bottom to Y = 0 if alignBottom is enabled (so every letter stands flat on a shelf!)
    const b0 = getRegionsBounds(inputRegions);
    const shiftX0 = -((b0.minX + b0.maxX) * 0.5);
    const shiftY0 = modular.alignBottom ? -b0.minY : -globalRawMinY * scale;
    inputRegions = translateRegions(inputRegions, shiftX0, shiftY0);

    const allHoles: PolygonRegion[] = [];
    const allOuterExpand: PolygonRegion[] = [];
    const allCavities: PolygonRegion[] = [];

    for (const reg of inputRegions) {
      const O: PolygonRegion[] = [{ outer: reg.outer, holes: [] }];
      const H: PolygonRegion[] = reg.holes.map((h) => ({ outer: h, holes: [] }));
      const O_exp = offsetRegions(O, params.outerWallMm, params.joinType);
      const H_wall = H.length > 0 ? offsetRegions(H, params.holeWallMm, params.joinType) : [];
      const cav = H_wall.length > 0 ? diffRegions(O, H_wall) : O;

      allHoles.push(...H);
      allOuterExpand.push(...O_exp);
      allCavities.push(...cav);
    }

    const rawOuterUnion = unionRegions(allOuterExpand);
    const wallCavity = unionRegions(allCavities);
    const { footprint: connectedOuter, dotChannels } = connectFloatingSatelliteIslands(
      rawOuterUnion,
      wallCavity,
      params.outerWallMm,
      modular.channelWidthMm
    );

    const footprint =
      allHoles.length > 0 ? diffRegions(connectedOuter, unionRegions(allHoles)) : connectedOuter;
    const shelfInner = offsetRegions(wallCavity, -params.shelfWidthMm, params.joinType);
    const coverPlate = offsetRegions(wallCavity, -params.toleranceMm, params.joinType);
    const coverRim = diffRegions(coverPlate, shelfInner);

    items.push({
      char: g.char,
      wordBreakAfter: g.wordBreakAfter,
      inputRegions,
      holes: unionRegions(allHoles),
      wallCavity,
      shelfInner,
      coverPlate,
      coverRim,
      footprint,
      dotChannels,
    });
  }

  // Step 2: Position letters left-to-right with automatic contact + controlled overlap ("Klebefutter")
  const effectiveOverlap = Math.min(
    Math.max(0.8, modular.overlapMm),
    Math.max(1.0, params.outerWallMm - 1.8)
  );

  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1];
    const curr = items[i];

    let dx: number;
    if (prev.wordBreakAfter) {
      const bPrev = getRegionsBounds(prev.footprint);
      const bCurr = getRegionsBounds(curr.footprint);
      dx = bPrev.maxX - bCurr.minX + params.targetHeightMm * 0.22;
    } else {
      const touchShift = computeHorizontalTouchShift(prev.footprint, curr.footprint);
      const cavTouchShift = computeHorizontalTouchShift(prev.wallCavity, curr.wallCavity);
      const minSafeShift = cavTouchShift + params.outerWallMm + 2.0;
      dx = Math.max(minSafeShift, touchShift - effectiveOverlap);
    }

    curr.inputRegions = translateRegions(curr.inputRegions, dx, 0);
    curr.holes = translateRegions(curr.holes, dx, 0);
    curr.wallCavity = translateRegions(curr.wallCavity, dx, 0);
    curr.shelfInner = translateRegions(curr.shelfInner, dx, 0);
    curr.coverPlate = translateRegions(curr.coverPlate, dx, 0);
    curr.coverRim = translateRegions(curr.coverRim, dx, 0);
    curr.footprint = translateRegions(curr.footprint, dx, 0);
    curr.dotChannels = translateRegions(curr.dotChannels, dx, 0);
  }

  // Center entire assembled lamp around (0, 0) in world XY
  const allFootprintsInitial = items.flatMap((it) => it.footprint);
  const worldB = getRegionsBounds(allFootprintsInitial);
  const worldShiftX = -((worldB.minX + worldB.maxX) * 0.5);
  const worldShiftY = -((worldB.minY + worldB.maxY) * 0.5);

  for (const it of items) {
    it.inputRegions = translateRegions(it.inputRegions, worldShiftX, worldShiftY);
    it.holes = translateRegions(it.holes, worldShiftX, worldShiftY);
    it.wallCavity = translateRegions(it.wallCavity, worldShiftX, worldShiftY);
    it.shelfInner = translateRegions(it.shelfInner, worldShiftX, worldShiftY);
    it.coverPlate = translateRegions(it.coverPlate, worldShiftX, worldShiftY);
    it.coverRim = translateRegions(it.coverRim, worldShiftX, worldShiftY);
    it.footprint = translateRegions(it.footprint, worldShiftX, worldShiftY);
    it.dotChannels = translateRegions(it.dotChannels, worldShiftX, worldShiftY);
  }

  // Step 3: Compute inter-letter cable channels BEFORE boolean pocket cutting (using full footprints)
  const perLetterTunnels: PolygonRegion[][] = items.map((it) => [...it.dotChannels]);
  const debugChannels: PolygonRegion[] = items.flatMap((it) => it.dotChannels);
  let firstChannelCenter: Point2D | null = null;

  if (modular.interLetterChannels) {
    for (let i = 0; i + 1 < items.length; i++) {
      if (items[i].wordBreakAfter) continue;
      const tunnel = computeInterLetterChannel(
        items[i].footprint,
        items[i + 1].footprint,
        items[i].shelfInner,
        items[i + 1].shelfInner,
        modular.channelWidthMm
      );
      if (tunnel.length > 0) {
        if (!firstChannelCenter) {
          const tb = getRegionsBounds(tunnel);
          firstChannelCenter = { x: (tb.minX + tb.maxX) * 0.5, y: (tb.minY + tb.maxY) * 0.5 };
        }
        perLetterTunnels[i].push(...tunnel);
        perLetterTunnels[i + 1].push(...tunnel);
        debugChannels.push(...tunnel);
      } else {
        warnings.push(
          isDE
            ? `Zwischen „${items[i].char}“ und „${items[i + 1].char}“ war die Kontaktstelle zu schmal für einen automatischen Kabelkanal.`
            : `The contact area between "${items[i].char}" and "${items[i + 1].char}" was too narrow for an automatic LED channel.`
        );
      }
    }
  }

  // Step 4: Subtract neighbor footprints (right-to-left) with print clearance to form interlocking glue pockets
  const cutFootprints: PolygonRegion[][] = items.map((it) => it.footprint);
  const clearance = Math.max(0.05, modular.glueClearanceMm);
  for (let i = items.length - 2; i >= 0; i--) {
    if (items[i].wordBreakAfter) continue;
    const neighborCutter = offsetRegions(items[i + 1].footprint, clearance, 'round');
    cutFootprints[i] = diffRegions(cutFootprints[i], neighborCutter);
  }

  // Step 5: External Power Cable Entry (on outer letter of each word segment, or first/last overall)
  const hasCableEntryFlags = items.map(() => false);
  const backHolePolys: (PolygonRegion[] | null)[] = items.map(() => null);
  let rawCableEntryPt: { x: number; y: number; isBack: boolean } | null = null;

  if (modular.cableEntry === 'left' && items.length > 0) {
    const entry = computeSideCableEntry(
      cutFootprints[0],
      items[0].wallCavity,
      'left',
      modular.channelWidthMm
    );
    if (entry.length > 0) {
      const eb = getRegionsBounds(entry);
      const fb = getRegionsBounds(cutFootprints[0]);
      rawCableEntryPt = { x: fb.minX, y: (eb.minY + eb.maxY) * 0.5, isBack: false };
      perLetterTunnels[0].push(...entry);
      debugChannels.push(...entry);
      hasCableEntryFlags[0] = true;
    }
  } else if (modular.cableEntry === 'right' && items.length > 0) {
    const lastIdx = items.length - 1;
    const entry = computeSideCableEntry(
      cutFootprints[lastIdx],
      items[lastIdx].wallCavity,
      'right',
      modular.channelWidthMm
    );
    if (entry.length > 0) {
      const eb = getRegionsBounds(entry);
      const fb = getRegionsBounds(cutFootprints[lastIdx]);
      rawCableEntryPt = { x: fb.maxX, y: (eb.minY + eb.maxY) * 0.5, isBack: false };
      perLetterTunnels[lastIdx].push(...entry);
      debugChannels.push(...entry);
      hasCableEntryFlags[lastIdx] = true;
    }
  } else if (modular.cableEntry === 'back' && items.length > 0) {
    const spot = findBestInteriorSpot(offsetRegions(items[0].shelfInner, -3.5, 'round'), 0.15, 0.5);
    if (spot) {
      const hole = makeCircleRegion(spot.pt.x, spot.pt.y, 3.5, 24);
      rawCableEntryPt = { x: spot.pt.x, y: spot.pt.y, isBack: true };
      backHolePolys[0] = hole;
      debugChannels.push(...hole);
      hasCableEntryFlags[0] = true;
    }
  } else if (modular.cableEntry === 'custom' && modular.customCableExit && items.length > 0) {
    const exit = modular.customCableExit;
    let targetIdx = items.findIndex((_, idx) =>
      pointInRegions({ x: exit.x, y: exit.y }, cutFootprints[idx])
    );
    if (targetIdx === -1) {
      targetIdx = 0;
      let bestDist = Infinity;
      for (let idx = 0; idx < items.length; idx++) {
        const fb = getRegionsBounds(cutFootprints[idx]);
        const cx = (fb.minX + fb.maxX) * 0.5;
        const cy = (fb.minY + fb.maxY) * 0.5;
        const d = Math.hypot(exit.x - cx, exit.y - cy);
        if (d < bestDist) {
          bestDist = d;
          targetIdx = idx;
        }
      }
    }
    const cut = computeCustomCableExitCut(
      cutFootprints[targetIdx],
      items[targetIdx].shelfInner,
      cutFootprints[targetIdx],
      exit
    );
    if (cut.backHolePoly.length > 0) {
      backHolePolys[targetIdx] = cut.backHolePoly;
      debugChannels.push(...cut.backHolePoly);
      rawCableEntryPt = { x: cut.landmark.x, y: cut.landmark.y, isBack: true };
      hasCableEntryFlags[targetIdx] = true;
    } else if (cut.sideSlotPoly.length > 0) {
      perLetterTunnels[targetIdx].push(...cut.sideSlotPoly);
      debugChannels.push(...cut.sideSlotPoly);
      rawCableEntryPt = { x: cut.landmark.x, y: cut.landmark.y, isBack: false };
      hasCableEntryFlags[targetIdx] = true;
    }
  }

  // Step 6: Compute horizontally level recessed keyhole wall-mount hangers (identical Y height!)
  const wallMountStyle: WallMountStyle = modular.wallMountStyle ?? 'enclosed';
  const shiftedBounds = getRegionsBounds(cutFootprints.flat());
  const wallMounts: (WallMountSpec | null)[] = modular.wallMountEnabled
    ? computeAlignedWallMounts(
        cutFootprints,
        items.map((it) => it.shelfInner),
        perLetterTunnels,
        shiftedBounds,
        modular.wallMountScrewDiaMm,
        wallMountStyle
      )
    : items.map(() => null);

  const debugMounts: PolygonRegion[] = [];
  for (const wm of wallMounts) {
    if (wm) debugMounts.push(...wm.slotPoly);
  }

  // Step 7: Count duplicate characters (case-sensitive, e.g. two 'E's in AMELIE) for clear naming
  const charTotals = new Map<string, number>();
  for (const it of items) {
    charTotals.set(it.char, (charTotals.get(it.char) ?? 0) + 1);
  }
  const charSeen = new Map<string, number>();

  // Validate Z heights (supports slim 20mm frames with >= 10mm LED room)
  const baseH = Math.max(0.6, params.baseThicknessMm);
  const totalH = Math.max(baseH + 8, params.totalHeightMm);
  const ledgeH = Math.min(totalH - 2.0, Math.max(baseH + 6.5, params.ledgeHeightMm));
  const coverWallH = totalH - ledgeH;
  const coverPlateH = Math.min(coverWallH - 0.2, Math.max(0.2, params.coverPlateMm));
  const coverZOffset = params.coverPrintFlat ? 0 : ledgeH;

  const zTunnelBottom = Math.max(baseH + 0.4, modular.channelBottomOffsetMm);
  const roofMargin = Math.min(1.8, Math.max(1.1, ledgeH * 0.1));
  const zTunnelTop = Math.min(
    ledgeH - roofMargin,
    zTunnelBottom + Math.max(4.0, modular.channelHeightMm)
  );

  const keyholeLipZ = Math.max(2.0, zTunnelBottom + 0.5);
  const keyholePocketTopZ = Math.min(ledgeH - 2.5, keyholeLipZ + 2.6);
  const keyholeBossTopZ = Math.min(ledgeH - 1.2, keyholePocketTopZ + 1.2);
  const numberTopZ = Math.min(zTunnelBottom - 0.15, baseH + 0.6);

  // Step 8: Build exact multi-Z-slab watertight meshes for each letter module
  const modularParts: ModularLetterPart[] = [];
  const debugBodyOuter: PolygonRegion[] = [];
  const debugBodyWall: PolygonRegion[] = [];
  const debugBodyShelf: PolygonRegion[] = [];
  const debugCoverPlate: PolygonRegion[] = [];
  const debugCoverRim: PolygonRegion[] = [];
  const debugInput: PolygonRegion[] = [];

  let firstNumberCenter: Point2D | null = null;

  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    const foot = cutFootprints[idx];
    const wallReg = diffRegions(foot, it.wallCavity);
    const slab1Reg = diffRegions(foot, it.shelfInner);
    const shelfOnlyReg = diffRegions(it.wallCavity, it.shelfInner);

    debugInput.push(...it.inputRegions);
    debugBodyOuter.push(...foot);
    debugBodyWall.push(...wallReg);
    debugBodyShelf.push(...shelfOnlyReg);
    debugCoverPlate.push(...it.coverPlate);
    debugCoverRim.push(...it.coverRim);

    const tunnelsU = unionRegions(perLetterTunnels[idx]);
    const wm = wallMounts[idx];
    const backHole = backHolePolys[idx];

    // Optional sequence number embossed on inner floor (away from wall mount & back hole)
    let numberPoly: PolygonRegion[] = [];
    if (modular.autoNumbering) {
      let safeFloor = offsetRegions(it.shelfInner, -1.0, 'round');
      if (wm && safeFloor.length > 0) {
        const wmFoot = wallMountStyle === 'open' ? wm.slotPoly : wm.bossPoly;
        safeFloor = diffRegions(safeFloor, offsetRegions(wmFoot, 1.4, 'round'));
      }
      if (backHole && safeFloor.length > 0) {
        safeFloor = diffRegions(safeFloor, offsetRegions(backHole, 1.2, 'round'));
      }
      const floorSpot = findBestInteriorSpot(safeFloor, 0.16, 0.62, 18);
      if (floorSpot && floorSpot.spanWidth >= 4.8) {
        const digitH = Math.min(7.5, Math.max(4.4, floorSpot.spanWidth * 0.62));
        const candidateNum = makeNumberRegions(
          String(idx + 1),
          floorSpot.pt.x,
          floorSpot.pt.y,
          digitH
        );
        numberPoly = intersectRegions(candidateNum, safeFloor);
        if (numberPoly.length > 0 && !firstNumberCenter) {
          firstNumberCenter = { x: floorSpot.pt.x, y: floorSpot.pt.y };
        }
      }
    }

    // Collect sorted Z-breakpoints for this letter
    const rawZ = new Set<number>([0, baseH, ledgeH, totalH]);
    if (numberPoly.length > 0) {
      rawZ.add(numberTopZ);
    }
    if (tunnelsU.length > 0 && zTunnelTop > zTunnelBottom + 0.4) {
      rawZ.add(zTunnelBottom);
      rawZ.add(zTunnelTop);
    }
    if (wm && wallMountStyle === 'enclosed') {
      rawZ.add(keyholeLipZ);
      rawZ.add(keyholePocketTopZ);
      rawZ.add(keyholeBossTopZ);
    }

    const sortedZ = Array.from(rawZ).sort((a, b) => a - b);
    const cleanZ: number[] = [sortedZ[0]];
    for (let zIdx = 1; zIdx < sortedZ.length; zIdx++) {
      if (sortedZ[zIdx] - cleanZ[cleanZ.length - 1] >= 0.12) {
        cleanZ.push(sortedZ[zIdx]);
      }
    }
    cleanZ[cleanZ.length - 1] = totalH;

    const rawBodySlabs: SlabLayer[] = [];
    for (let s = 0; s + 1 < cleanZ.length; s++) {
      const zA = cleanZ[s];
      const zB = cleanZ[s + 1];
      const zMid = (zA + zB) * 0.5;

      let reg: PolygonRegion[];
      if (zMid < baseH) {
        reg = backHole ? diffRegions(foot, backHole) : foot;
        if (wm && wallMountStyle === 'open') {
          reg = diffRegions(reg, wm.slotPoly);
        }
      } else if (zMid < ledgeH) {
        reg = slab1Reg;
      } else {
        reg = wallReg;
      }

      if (numberPoly.length > 0 && zMid >= baseH && zMid < numberTopZ) {
        reg = unionRegions([...reg, ...numberPoly]);
      }

      if (wm && wallMountStyle === 'enclosed' && zMid < keyholeBossTopZ) {
        reg = unionRegions([...reg, ...wm.bossPoly]);
        if (zMid < keyholeLipZ) {
          reg = diffRegions(reg, wm.slotPoly);
        } else if (zMid < keyholePocketTopZ) {
          reg = diffRegions(reg, wm.pocketPoly);
        }
      }

      if (tunnelsU.length > 0 && zTunnelTop > zTunnelBottom + 0.4) {
        if (zMid >= zTunnelBottom && zMid < zTunnelTop) {
          reg = diffRegions(reg, tunnelsU);
        }
      }

      const prevSlab = rawBodySlabs[rawBodySlabs.length - 1];
      if (prevSlab && regionsEqualApprox(prevSlab.regions, reg)) {
        prevSlab.zTop = zB;
      } else {
        rawBodySlabs.push({ zBottom: zA, zTop: zB, regions: reg });
      }
    }

    const coverSlabs: SlabLayer[] = [
      { zBottom: coverZOffset, zTop: coverZOffset + coverPlateH, regions: it.coverPlate },
      { zBottom: coverZOffset + coverPlateH, zTop: coverZOffset + coverWallH, regions: it.coverRim },
    ];

    const bodyMeshWorld = buildMeshFromSlabs(rawBodySlabs);
    const coverMeshWorld = buildMeshFromSlabs(coverSlabs);

    const bodyMeshCentered = centerMeshXY(bodyMeshWorld);
    const coverMeshCentered = centerMeshXY(
      params.coverPrintFlat
        ? coverMeshWorld
        : translateMesh(coverMeshWorld, 0, 0, -coverMeshWorld.bounds.minZ)
    );

    const totalForChar = charTotals.get(it.char) ?? 1;
    const occ = (charSeen.get(it.char) ?? 0) + 1;
    charSeen.set(it.char, occ);
    const isDuplicateChar = totalForChar > 1;

    const seqPrefix = String(idx + 1).padStart(2, '0');
    const charSlug = sanitizeCharSlug(it.char);
    const fileSlug = isDuplicateChar
      ? `${seqPrefix}_${charSlug}${occ}`
      : `${seqPrefix}_${charSlug}`;
    const displayLabel = isDuplicateChar
      ? `${seqPrefix} · ${it.char} (${occ})`
      : `${seqPrefix} · ${it.char}`;

    const pw = bodyMeshCentered.bounds.maxX - bodyMeshCentered.bounds.minX;
    const ph = bodyMeshCentered.bounds.maxY - bodyMeshCentered.bounds.minY;
    const pz = bodyMeshCentered.bounds.maxZ - bodyMeshCentered.bounds.minZ;

    if (pw > 256 || ph > 256) {
      warnings.push(
        isDE
          ? `Einzelbuchstabe „${it.char}“ (${pw.toFixed(0)} × ${ph.toFixed(0)} mm) überschreitet das 256×256-mm-Druckbett.`
          : `Letter "${it.char}" (${pw.toFixed(0)} × ${ph.toFixed(0)} mm) exceeds the 256×256 mm print bed.`
      );
    }

    modularParts.push({
      index: idx + 1,
      char: it.char,
      fileSlug,
      displayLabel,
      isDuplicateChar,
      hasWallMount: Boolean(wm),
      hasCableEntry: hasCableEntryFlags[idx],
      bodyMeshCentered,
      coverMeshCentered,
      bodyMeshWorld,
      coverMeshWorld,
      partBoundsMm: { w: pw, h: ph, z: pz },
    });
  }

  const combinedBody = mergeMeshes(modularParts.map((p) => p.bodyMeshWorld));
  const combinedCover = mergeMeshes(modularParts.map((p) => p.coverMeshWorld));

  const tunnelMidZ = (zTunnelBottom + zTunnelTop) * 0.5;
  const landmarks: SignLandmarks = {
    bottomLineY: combinedBody.bounds.minY,
    wallMounts: wallMounts
      .filter((wm): wm is WallMountSpec => wm !== null)
      .map((wm) => ({ x: wm.center.x, y: wm.center.y, z: 0 })),
  };
  if (rawCableEntryPt && modular.cableEntry !== 'none') {
    landmarks.cableEntry = {
      x: rawCableEntryPt.x,
      y: rawCableEntryPt.y,
      z: rawCableEntryPt.isBack ? 0 : tunnelMidZ,
      side: modular.cableEntry,
    };
  }
  if (firstChannelCenter) {
    landmarks.firstChannel = {
      x: firstChannelCenter.x,
      y: firstChannelCenter.y,
      z: tunnelMidZ,
    };
  }
  if (firstNumberCenter) {
    landmarks.firstNumber = {
      x: firstNumberCenter.x,
      y: firstNumberCenter.y,
      z: baseH + 0.3,
    };
  }

  const debug: SignGeometryDebug = {
    inputRegions: debugInput,
    bodyOuterRegions: debugBodyOuter,
    bodyWallRegions: debugBodyWall,
    bodyShelfRegions: debugBodyShelf,
    coverPlateRegions: debugCoverPlate,
    coverRimRegions: debugCoverRim,
    channelRegions: debugChannels,
    wallMountRegions: debugMounts,
    landmarks,
  };

  return {
    bodyMesh: combinedBody,
    coverMesh: combinedCover,
    debug,
    warnings,
    modularParts,
  };
}
