import ClipperLib from 'clipper-lib';
import type {
  ChamberTunnelPlacement,
  CustomCableExit,
  Point2D,
  PolygonRegion,
} from '../types';

const SCALE = 1000; // Matches CLIPPER_SCALE (0.001 mm)
const CLEAN_DIST = 0.004 * SCALE;
const MIN_AREA = 0.01 * SCALE * SCALE;

function toPath(pts: Point2D[]): ClipperLib.Path {
  return pts.map((p) => ({
    X: Math.round(p.x * SCALE),
    Y: Math.round(p.y * SCALE),
  }));
}

function fromPath(path: ClipperLib.Path): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 0; i < path.length; i++) {
    const pt = { x: path[i].X / SCALE, y: path[i].Y / SCALE };
    const prev = out[out.length - 1];
    if (!prev || Math.abs(prev.x - pt.x) > 1e-5 || Math.abs(prev.y - pt.y) > 1e-5) {
      out.push(pt);
    }
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.abs(first.x - last.x) <= 1e-5 && Math.abs(first.y - last.y) <= 1e-5) {
      out.pop();
    }
  }
  return out;
}

function orientPath(path: ClipperLib.Path, positive: boolean): ClipperLib.Path {
  const area = ClipperLib.Clipper.Area(path);
  const copy = path.map((p) => ({ X: p.X, Y: p.Y }));
  if ((positive && area < 0) || (!positive && area > 0)) copy.reverse();
  return copy;
}

function toPaths(regions: PolygonRegion[]): ClipperLib.Paths {
  const paths: ClipperLib.Paths = [];
  for (const r of regions) {
    if (r.outer.length >= 3) {
      paths.push(orientPath(toPath(r.outer), true));
      for (const h of r.holes) {
        if (h.length >= 3) paths.push(orientPath(toPath(h), false));
      }
    }
  }
  return paths;
}

function collectNodes(node: ClipperLib.PolyNode, out: PolygonRegion[]): void {
  for (const child of node.Childs()) {
    if (!child.IsHole()) {
      const cleaned = ClipperLib.Clipper.CleanPolygon(child.Contour(), CLEAN_DIST);
      if (cleaned.length >= 3 && Math.abs(ClipperLib.Clipper.Area(cleaned)) >= MIN_AREA) {
        const outer = fromPath(orientPath(cleaned, true));
        const holes: Point2D[][] = [];
        for (const hn of child.Childs()) {
          if (hn.IsHole()) {
            const ch = ClipperLib.Clipper.CleanPolygon(hn.Contour(), CLEAN_DIST);
            if (ch.length >= 3 && Math.abs(ClipperLib.Clipper.Area(ch)) >= MIN_AREA) {
              const hp = fromPath(orientPath(ch, false));
              if (hp.length >= 3) {
                holes.push(hp);
                collectNodes(hn, out);
              }
            }
          }
        }
        if (outer.length >= 3) out.push({ outer, holes });
      }
    }
  }
}

function treeToRegions(tree: ClipperLib.PolyTree): PolygonRegion[] {
  const out: PolygonRegion[] = [];
  collectNodes(tree, out);
  return out;
}

function clipOp(
  subj: PolygonRegion[],
  clip: PolygonRegion[],
  type: ClipperLib.ClipType
): PolygonRegion[] {
  const sp = toPaths(subj);
  if (sp.length === 0 && type !== ClipperLib.ClipType.ctUnion) return [];
  const cp = toPaths(clip);
  if (type === ClipperLib.ClipType.ctIntersection && (sp.length === 0 || cp.length === 0)) {
    return [];
  }
  if (type === ClipperLib.ClipType.ctDifference && cp.length === 0) {
    return clipOp(subj, [], ClipperLib.ClipType.ctUnion);
  }
  if (sp.length === 0 && cp.length === 0) return [];
  const c = new ClipperLib.Clipper();
  if (sp.length > 0) c.AddPaths(sp, ClipperLib.PolyType.ptSubject, true);
  if (cp.length > 0) c.AddPaths(cp, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(
    type,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return treeToRegions(tree);
}

function offsetRound(regions: PolygonRegion[], deltaMm: number): PolygonRegion[] {
  const paths = toPaths(regions);
  if (paths.length === 0) return [];
  if (Math.abs(deltaMm) < 1e-5) {
    return clipOp(regions, [], ClipperLib.ClipType.ctUnion);
  }
  const co = new ClipperLib.ClipperOffset(2.5, 0.04 * SCALE);
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, deltaMm * SCALE);
  return treeToRegions(tree);
}

function polyArea(pts: Point2D[]): number {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a * 0.5;
}

function regionAreaSum(regions: PolygonRegion[]): number {
  let sum = 0;
  for (const r of regions) {
    sum += Math.abs(polyArea(r.outer));
    for (const h of r.holes) sum -= Math.abs(polyArea(h));
  }
  return Math.max(0, sum);
}

function regionBounds(regions: PolygonRegion[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of regions) {
    for (const p of r.outer) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

function makeCircle(cx: number, cy: number, radius: number, segs = 28): PolygonRegion[] {
  const outer: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    outer.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return [{ outer, holes: [] }];
}

/**
 * Builds an exact 4-vertex sharp-cornered rectangle between p1 and p2 (no round end caps).
 */
export function makeOrientedRect(
  p1: Point2D,
  p2: Point2D,
  widthMm: number
): PolygonRegion[] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4 || widthMm <= 0.1) return [];
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy * (widthMm * 0.5);
  const ny = ux * (widthMm * 0.5);
  return [
    {
      outer: [
        { x: p1.x + nx, y: p1.y + ny },
        { x: p2.x + nx, y: p2.y + ny },
        { x: p2.x - nx, y: p2.y - ny },
        { x: p1.x - nx, y: p1.y - ny },
      ],
      holes: [],
    },
  ];
}

/**
 * Computes the safe interior region inside the outer shell and outside all through-holes
 * so LED tunnels never breach the exterior wall or interior hole walls.
 */
export function computeSafeInteriorEnvelope(
  bodyFootprint: PolygonRegion[],
  outerWallMm: number,
  holeWallMm: number
): PolygonRegion[] {
  if (bodyFootprint.length === 0) return [];
  const outerOnly: PolygonRegion[] = bodyFootprint.map((r) => ({ outer: r.outer, holes: [] }));
  // Keep outer shrink inside outerWallMm boundary so thin 1.2-3.0mm walls stay solid without grazing seams
  const shrunkOuter = offsetRound(outerOnly, -Math.max(1.0, outerWallMm - 0.4));
  if (shrunkOuter.length === 0) return [];

  const holePolys: PolygonRegion[] = [];
  for (const r of bodyFootprint) {
    for (const h of r.holes) {
      if (h.length >= 3) holePolys.push({ outer: h, holes: [] });
    }
  }
  if (holePolys.length === 0) return shrunkOuter;
  const protectedHoles = offsetRound(holePolys, Math.max(1.6, holeWallMm + 0.65));
  return clipOp(shrunkOuter, protectedHoles, ClipperLib.ClipType.ctDifference);
}

function pointInLoop(pt: Point2D, loop: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, n = loop.length, j = n - 1; i < n; j = i++) {
    const xi = loop[i].x;
    const yi = loop[i].y;
    const xj = loop[j].x;
    const yj = loop[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInRegions(pt: Point2D, regions: PolygonRegion[]): boolean {
  for (const r of regions) {
    if (r.outer.length < 3) continue;
    if (pointInLoop(pt, r.outer)) {
      let inHole = false;
      for (const h of r.holes) {
        if (h.length >= 3 && pointInLoop(pt, h)) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

function resampleLoop(pts: Point2D[], stepMm: number): Point2D[] {
  if (pts.length < 2) return pts;
  const out: Point2D[] = [];
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const segs = Math.max(1, Math.ceil(d / stepMm));
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

function distToPointSeg(p: Point2D, a: Point2D, b: Point2D): { d: number; closest: Point2D } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-8) {
    return { d: Math.hypot(p.x - a.x, p.y - a.y), closest: a };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq));
  const cx = a.x + vx * t;
  const cy = a.y + vy * t;
  return { d: Math.hypot(p.x - cx, p.y - cy), closest: { x: cx, y: cy } };
}

function minDistToBoundaryInfo(
  pt: Point2D,
  regions: PolygonRegion[]
): { dist: number; closest: Point2D } {
  let bestD = Infinity;
  let bestPt: Point2D = pt;
  for (const r of regions) {
    const loops = [r.outer, ...r.holes];
    for (const loop of loops) {
      for (let i = 0, n = loop.length; i < n; i++) {
        const res = distToPointSeg(pt, loop[i], loop[(i + 1) % n]);
        if (res.d < bestD) {
          bestD = res.d;
          bestPt = res.closest;
        }
      }
    }
  }
  return { dist: bestD, closest: bestPt };
}

function closestPointOnLoops(pt: Point2D, loops: Point2D[][]): { pt: Point2D; dist: number } | null {
  let bestD = Infinity;
  let bestPt: Point2D | null = null;
  for (const loop of loops) {
    for (let i = 0, n = loop.length; i < n; i++) {
      const res = distToPointSeg(pt, loop[i], loop[(i + 1) % n]);
      if (res.d < bestD) {
        bestD = res.d;
        bestPt = res.closest;
      }
    }
  }
  return bestPt ? { pt: bestPt, dist: bestD } : null;
}

export interface ChamberTunnelStats {
  totalChambers: number;
  eligibleChambers: number;
  connectedChambers: number;
  skippedNarrowChambers: number;
  tunnelCount: number;
}

export interface ChamberTunnelResult {
  tunnelRegions: PolygonRegion[];
  debugRegions?: PolygonRegion[];
  tunnelCenters: Point2D[];
  stats: ChamberTunnelStats;
}

export interface PerimeterRacewayOptions {
  outerWallMm: number;
  holeWallMm: number;
  shelfWidthMm: number;
  racewayWidthMm: number;
  minChamberWidthMm: number;
}

function cleanTunnelRegions(regions: PolygonRegion[]): PolygonRegion[] {
  if (regions.length === 0) return [];
  const paths = toPaths(regions);
  const cleaned = ClipperLib.Clipper.CleanPolygons(paths, 0.04 * SCALE).filter(
    (p) => p.length >= 3 && Math.abs(ClipperLib.Clipper.Area(p)) >= MIN_AREA
  );
  if (cleaned.length === 0) return [];
  const c = new ClipperLib.Clipper();
  c.AddPaths(cleaned, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return treeToRegions(tree);
}

function chooseSafePenetration(
  boundaryPt: Point2D,
  inwardDir: Point2D,
  targetChamber: PolygonRegion[]
): number {
  const safeTarget = offsetRound(targetChamber, -0.35);
  const pool = safeTarget.length > 0 ? safeTarget : targetChamber;
  for (const pen of [2.4, 1.6, 0.9, 0.35]) {
    const testMid = {
      x: boundaryPt.x + inwardDir.x * (pen * 0.5),
      y: boundaryPt.y + inwardDir.y * (pen * 0.5),
    };
    const testTip = {
      x: boundaryPt.x + inwardDir.x * pen,
      y: boundaryPt.y + inwardDir.y * pen,
    };
    if (pointInRegions(testMid, pool) && pointInRegions(testTip, pool)) {
      return pen;
    }
  }
  return 0.2;
}

/**
 * Automatically computes sharp-edged perimeter-hugging (or centered) LED tunnels between
 * adjacent illuminated chambers while preserving the outer wall and skipping thin pockets.
 */
export function computeInterChamberTunnels(
  bodyFootprint: PolygonRegion[],
  chambers: PolygonRegion[],
  opts: {
    outerWallMm: number;
    holeWallMm: number;
    tunnelWidthMm: number;
    minChamberWidthMm: number;
    placement: ChamberTunnelPlacement;
  }
): ChamberTunnelResult {
  const totalChambers = chambers.length;
  if (totalChambers <= 1) {
    return {
      tunnelRegions: [],
      tunnelCenters: [],
      stats: {
        totalChambers,
        eligibleChambers: totalChambers,
        connectedChambers: totalChambers,
        skippedNarrowChambers: 0,
        tunnelCount: 0,
      },
    };
  }

  const safeInterior = computeSafeInteriorEnvelope(bodyFootprint, opts.outerWallMm, opts.holeWallMm);
  if (safeInterior.length === 0) {
    return {
      tunnelRegions: [],
      tunnelCenters: [],
      stats: {
        totalChambers,
        eligibleChambers: 0,
        connectedChambers: 0,
        skippedNarrowChambers: totalChambers,
        tunnelCount: 0,
      },
    };
  }

  const minHalfW = Math.max(2.0, opts.minChamberWidthMm * 0.5);
  const eligibleIdx: number[] = [];
  const chamberBounds: { minX: number; minY: number; maxX: number; maxY: number }[] = [];
  const sampledLoops: Point2D[][] = [];

  for (let i = 0; i < totalChambers; i++) {
    const c = chambers[i];
    const shrunk = offsetRound([c], -minHalfW);
    chamberBounds.push(regionBounds([c]));
    if (shrunk.length > 0) {
      eligibleIdx.push(i);
      sampledLoops.push(resampleLoop(c.outer, 2.0));
    } else {
      sampledLoops.push([]);
    }
  }

  const skippedNarrowChambers = totalChambers - eligibleIdx.length;
  const maxWallThickness = Math.max(18.0, opts.outerWallMm * 2.6);
  const tunnelW = Math.max(5.0, opts.tunnelWidthMm);

  interface CrossingCand {
    p: Point2D;
    q: Point2D;
    mid: Point2D;
    d: number;
    distToOuter: number;
  }

  const tunnelRegions: PolygonRegion[] = [];
  const tunnelCenters: Point2D[] = [];
  const connectedPairs: [number, number][] = [];

  for (let ei = 0; ei < eligibleIdx.length; ei++) {
    const idxA = eligibleIdx[ei];
    const bA = chamberBounds[idxA];
    const ptsA = sampledLoops[idxA];
    const singleA = [chambers[idxA]];

    for (let ej = ei + 1; ej < eligibleIdx.length; ej++) {
      const idxB = eligibleIdx[ej];
      const bB = chamberBounds[idxB];

      if (
        bA.maxX + maxWallThickness < bB.minX ||
        bB.maxX + maxWallThickness < bA.minX ||
        bA.maxY + maxWallThickness < bB.minY ||
        bB.maxY + maxWallThickness < bA.minY
      ) {
        continue;
      }

      const ptsB = sampledLoops[idxB];
      const singleB = [chambers[idxB]];
      const rawCrossings: CrossingCand[] = [];

      for (const p of ptsA) {
        if (
          p.x < bB.minX - maxWallThickness ||
          p.x > bB.maxX + maxWallThickness ||
          p.y < bB.minY - maxWallThickness ||
          p.y > bB.maxY + maxWallThickness
        ) {
          continue;
        }
        for (const q of ptsB) {
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          if (Math.abs(dx) > maxWallThickness || Math.abs(dy) > maxWallThickness) continue;
          const d = Math.hypot(dx, dy);
          if (d < 0.4 || d > maxWallThickness) continue;

          const mid = { x: (p.x + q.x) * 0.5, y: (p.y + q.y) * 0.5 };
          const q1 = { x: p.x + dx * 0.25, y: p.y + dy * 0.25 };
          const q3 = { x: p.x + dx * 0.75, y: p.y + dy * 0.75 };
          if (
            !pointInRegions(mid, safeInterior) ||
            !pointInRegions(q1, safeInterior) ||
            !pointInRegions(q3, safeInterior)
          ) {
            continue;
          }

          // Do not bridge across a third chamber (e.g. direct divider between two unrelated rooms)
          let blockedByOther = false;
          for (let k = 0; k < totalChambers; k++) {
            if (k === idxA || k === idxB) continue;
            const bk = chamberBounds[k];
            if (
              mid.x >= bk.minX &&
              mid.x <= bk.maxX &&
              mid.y >= bk.minY &&
              mid.y <= bk.maxY &&
              pointInRegions(mid, [chambers[k]])
            ) {
              blockedByOther = true;
              break;
            }
          }
          if (blockedByOther) continue;

          const distToOuter = minDistToBoundaryInfo(mid, safeInterior).dist;
          rawCrossings.push({ p, q, mid, d, distToOuter });
        }
      }

      if (rawCrossings.length === 0) continue;

      let minD = Infinity;
      for (const c of rawCrossings) {
        if (c.d < minD) minD = c.d;
      }

      const validCrossings = rawCrossings.filter((c) => c.d <= minD * 1.45 + 3.0);
      if (validCrossings.length === 0) continue;

      const selected: CrossingCand[] = [];
      if (opts.placement === 'perimeter') {
        validCrossings.sort((a, b) => a.distToOuter + a.d * 0.35 - (b.distToOuter + b.d * 0.35));
        const first = validCrossings[0];
        selected.push(first);

        // If dividing wall touches the perimeter at two ends (left + right), cut BOTH for a continuous loop
        // while keeping a solid >= 8 mm support pillar between them.
        const maxPerimDist = Math.max(8.5, tunnelW * 0.9);
        const minSep = tunnelW + 8.0;
        const second = validCrossings.find(
          (c) =>
            c.distToOuter <= maxPerimDist &&
            Math.hypot(c.mid.x - first.mid.x, c.mid.y - first.mid.y) >= minSep
        );
        if (second) {
          selected.push(second);
        }
      } else {
        // Center mode: prefer crossing near wall centroid with narrowest wall span
        let sumX = 0;
        let sumY = 0;
        for (const c of validCrossings) {
          sumX += c.mid.x;
          sumY += c.mid.y;
        }
        const cx = sumX / validCrossings.length;
        const cy = sumY / validCrossings.length;
        validCrossings.sort((a, b) => {
          const da = Math.hypot(a.mid.x - cx, a.mid.y - cy) + a.d * 1.2;
          const db = Math.hypot(b.mid.x - cx, b.mid.y - cy) + b.d * 1.2;
          return da - db;
        });
        selected.push(validCrossings[0]);
      }

      let pairConnected = false;
      for (const cand of selected) {
        const dx = cand.q.x - cand.p.x;
        const dy = cand.q.y - cand.p.y;
        const len = Math.max(1e-4, Math.hypot(dx, dy));
        const ux = dx / len;
        const uy = dy / len;

        let pShift = cand.p;
        let qShift = cand.q;

        // When hugging perimeter, nudge slightly inward along wall tangent if close to outer envelope
        // so the tunnel keeps full strip width flush inside safeInterior without half-clipping.
        if (opts.placement === 'perimeter' && cand.distToOuter < tunnelW * 0.5) {
          const shiftMag = Math.min(tunnelW * 0.45, tunnelW * 0.5 - cand.distToOuter);
          const tx = -uy;
          const ty = ux;
          const plusMid = { x: cand.mid.x + tx * shiftMag, y: cand.mid.y + ty * shiftMag };
          const minusMid = { x: cand.mid.x - tx * shiftMag, y: cand.mid.y - ty * shiftMag };
          const dPlus = pointInRegions(plusMid, safeInterior)
            ? minDistToBoundaryInfo(plusMid, safeInterior).dist
            : -1;
          const dMinus = pointInRegions(minusMid, safeInterior)
            ? minDistToBoundaryInfo(minusMid, safeInterior).dist
            : -1;

          const sign = dPlus >= dMinus ? 1 : -1;
          if (Math.max(dPlus, dMinus) > cand.distToOuter + 0.15) {
            const ox = tx * sign * shiftMag;
            const oy = ty * sign * shiftMag;
            pShift = { x: pShift.x + ox, y: pShift.y + oy };
            qShift = { x: qShift.x + ox, y: qShift.y + oy };
          }
        }

        const penA = chooseSafePenetration(pShift, { x: -ux, y: -uy }, singleA);
        const penB = chooseSafePenetration(qShift, { x: ux, y: uy }, singleB);

        const pStart = { x: pShift.x - ux * penA, y: pShift.y - uy * penA };
        const qEnd = { x: qShift.x + ux * penB, y: qShift.y + uy * penB };
        const rawRect = makeOrientedRect(pStart, qEnd, tunnelW);
        const clipped = cleanTunnelRegions(
          clipOp(rawRect, safeInterior, ClipperLib.ClipType.ctIntersection)
        );
        if (clipped.length > 0 && regionAreaSum(clipped) >= 8.0) {
          tunnelRegions.push(...clipped);
          tunnelCenters.push({
            x: (pStart.x + qEnd.x) * 0.5,
            y: (pStart.y + qEnd.y) * 0.5,
          });
          pairConnected = true;
        }
      }

      if (pairConnected) {
        connectedPairs.push([idxA, idxB]);
      }
    }
  }

  // Union-Find to count largest connected component (or reachable eligible chambers via tunnels)
  const parent = Array.from({ length: totalChambers }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (const [a, b] of connectedPairs) unite(a, b);

  let connectedChambers = eligibleIdx.length > 0 ? 1 : 0;
  if (connectedPairs.length > 0) {
    const compSizes = new Map<number, number>();
    for (const idx of eligibleIdx) {
      const root = find(idx);
      compSizes.set(root, (compSizes.get(root) ?? 0) + 1);
    }
    connectedChambers = 0;
    for (const sz of compSizes.values()) {
      if (sz > connectedChambers) connectedChambers = sz;
    }
  }

  return {
    tunnelRegions:
      tunnelRegions.length > 0
        ? cleanTunnelRegions(clipOp(tunnelRegions, [], ClipperLib.ClipType.ctUnion))
        : [],
    tunnelCenters,
    stats: {
      totalChambers,
      eligibleChambers: eligibleIdx.length,
      connectedChambers,
      skippedNarrowChambers,
      tunnelCount: tunnelCenters.length,
    },
  };
}

/**
 * Counts connected components after ring cuts and verifies whether every eligible chamber
 * shares one continuous open LED cavity.
 */
function countConnectedEligibleComponents(
  cavitiesAfterRing: PolygonRegion[],
  chambers: PolygonRegion[],
  eligibleIdx: number[]
): { componentCount: number; chamberCompIdx: Map<number, number> } {
  const chamberCompIdx = new Map<number, number>();
  const usedComps = new Set<number>();

  for (const idx of eligibleIdx) {
    let bestComp = -1;
    let bestOverlap = 0;
    for (let ci = 0; ci < cavitiesAfterRing.length; ci++) {
      const ov = regionAreaSum(
        clipOp([chambers[idx]], [cavitiesAfterRing[ci]], ClipperLib.ClipType.ctIntersection)
      );
      if (ov > bestOverlap) {
        bestOverlap = ov;
        bestComp = ci;
      }
    }
    if (bestComp >= 0) {
      chamberCompIdx.set(idx, bestComp);
      usedComps.add(bestComp);
    }
  }

  return { componentCount: usedComps.size, chamberCompIdx };
}

/**
 * Carves a continuous outer-perimeter LED raceway ("Umlauf-Brücken") inside the outer shell
 * so LEDs can run smoothly all the way around complex multi-chamber / foot / arm motifs
 * while keeping standalone inner islands (eyes, paw pads) anchored and upper diffuser ledges 100% intact.
 */
export function computePerimeterRaceway(
  bodyFootprint: PolygonRegion[],
  slab1Walls: PolygonRegion[],
  chambers: PolygonRegion[],
  opts: PerimeterRacewayOptions
): ChamberTunnelResult {
  const totalChambers = chambers.length;
  if (bodyFootprint.length === 0 || slab1Walls.length === 0) {
    return {
      tunnelRegions: [],
      debugRegions: [],
      tunnelCenters: [],
      stats: {
        totalChambers,
        eligibleChambers: totalChambers,
        connectedChambers: totalChambers,
        skippedNarrowChambers: 0,
        tunnelCount: 0,
      },
    };
  }

  const minHalfW = Math.max(2.0, opts.minChamberWidthMm * 0.5);
  const eligibleIdx: number[] = [];
  for (let i = 0; i < totalChambers; i++) {
    if (offsetRound([chambers[i]], -minHalfW).length > 0) {
      eligibleIdx.push(i);
    }
  }
  const skippedNarrowChambers = totalChambers - eligibleIdx.length;
  if (eligibleIdx.length === 0) {
    return {
      tunnelRegions: [],
      debugRegions: [],
      tunnelCenters: [],
      stats: {
        totalChambers,
        eligibleChambers: 0,
        connectedChambers: 0,
        skippedNarrowChambers,
        tunnelCount: 0,
      },
    };
  }

  const outerOnly: PolygonRegion[] = bodyFootprint.map((r) => ({ outer: r.outer, holes: [] }));
  const safeOuter = offsetRound(outerOnly, -Math.max(1.2, opts.outerWallMm));
  const eligibleOuterOnly: PolygonRegion[] = eligibleIdx.map((i) => ({
    outer: chambers[i].outer,
    holes: [],
  }));
  const closeR = Math.max(5.5, Math.min(10.0, opts.outerWallMm + 4.5));
  const closedRaw = offsetRound(offsetRound(eligibleOuterOnly, closeR), -closeR);
  const closedChambers =
    closedRaw.length > 0 && safeOuter.length > 0
      ? clipOp(closedRaw, safeOuter, ClipperLib.ClipType.ctIntersection)
      : [];

  if (closedChambers.length === 0) {
    return {
      tunnelRegions: [],
      debugRegions: [],
      tunnelCenters: [],
      stats: {
        totalChambers,
        eligibleChambers: eligibleIdx.length,
        connectedChambers: 1,
        skippedNarrowChambers,
        tunnelCount: 0,
      },
    };
  }

  // Extract only real interior divider / peninsula walls inside closedChambers, leaving smooth outer curves vertical
  const rawBridges = clipOp(slab1Walls, closedChambers, ClipperLib.ClipType.ctIntersection);
  const coreBridges = offsetRound(rawBridges, -0.35);
  let cleanBridgeMask = coreBridges.length > 0 ? offsetRound(coreBridges, 0.6) : [];

  // Protect exterior holes inside bodyFootprint
  const holePolys: PolygonRegion[] = [];
  for (const r of bodyFootprint) {
    for (const h of r.holes) {
      if (h.length >= 3) holePolys.push({ outer: h, holes: [] });
    }
  }
  if (holePolys.length > 0 && cleanBridgeMask.length > 0) {
    // Ignore isolated through-hole borders (single-chamber cutout letters like 'D'/'A')
    cleanBridgeMask = clipOp(
      cleanBridgeMask,
      offsetRound(holePolys, opts.holeWallMm + opts.shelfWidthMm + 0.6),
      ClipperLib.ClipType.ctDifference
    );
  }

  const racewayDepth = Math.max(6.0, Math.min(18.0, opts.racewayWidthMm));
  const innerCore = offsetRound(closedChambers, -racewayDepth);
  let rawRing =
    innerCore.length > 0
      ? clipOp(closedChambers, innerCore, ClipperLib.ClipType.ctDifference)
      : closedChambers;

  if (holePolys.length > 0) {
    const protectedHoles = offsetRound(holePolys, Math.max(1.6, opts.holeWallMm + 0.65));
    rawRing = clipOp(rawRing, protectedHoles, ClipperLib.ClipType.ctDifference);
  }

  // Protect standalone interior islands (e.g. eyes, isolated markings) so they stay rooted to Z = 0
  const shellBandDepth = Math.max(1.2, opts.outerWallMm) + opts.shelfWidthMm + 0.6;
  const outerShellEdgeBand = clipOp(
    bodyFootprint,
    offsetRound(outerOnly, -shellBandDepth),
    ClipperLib.ClipType.ctDifference
  );
  const standaloneIslands = slab1Walls.filter(
    (w) =>
      regionAreaSum(clipOp([w], outerShellEdgeBand, ClipperLib.ClipType.ctIntersection)) < 0.25
  );
  if (standaloneIslands.length > 0) {
    rawRing = clipOp(rawRing, offsetRound(standaloneIslands, 0.45), ClipperLib.ClipType.ctDifference);
  }

  const bridgeRing =
    cleanBridgeMask.length > 0
      ? cleanTunnelRegions(
          clipOp(
            clipOp(rawRing, cleanBridgeMask, ClipperLib.ClipType.ctIntersection),
            safeOuter,
            ClipperLib.ClipType.ctIntersection
          )
        )
      : [];

  // Only emit raceway cuts when bridged divider walls have real thickness & area
  const cutBridges = cleanTunnelRegions(
    clipOp(slab1Walls, bridgeRing, ClipperLib.ClipType.ctIntersection)
  );
  if (regionAreaSum(cutBridges) < 4.0 || bridgeRing.length === 0) {
    return {
      tunnelRegions: [],
      debugRegions: [],
      tunnelCenters: [],
      stats: {
        totalChambers,
        eligibleChambers: eligibleIdx.length,
        connectedChambers: 1,
        skippedNarrowChambers,
        tunnelCount: 0,
      },
    };
  }

  // Bridge any remaining completely enclosed inner eligible chambers to the outer ring cavity
  let combinedTunnels = bridgeRing;
  let debugBridges = [...cutBridges];

  const slabAfterRing = clipOp(slab1Walls, combinedTunnels, ClipperLib.ClipType.ctDifference);
  const cavitiesAfterRing = clipOp(bodyFootprint, slabAfterRing, ClipperLib.ClipType.ctDifference);
  let { componentCount, chamberCompIdx } = countConnectedEligibleComponents(
    cavitiesAfterRing,
    chambers,
    eligibleIdx
  );

  if (componentCount > 1 && eligibleIdx.length > 1) {
    const fallback = computeInterChamberTunnels(bodyFootprint, chambers, {
      outerWallMm: opts.outerWallMm,
      holeWallMm: opts.holeWallMm,
      tunnelWidthMm: opts.racewayWidthMm,
      minChamberWidthMm: opts.minChamberWidthMm,
      placement: 'perimeter',
    });
    if (fallback.tunnelRegions.length > 0) {
      combinedTunnels = cleanTunnelRegions(
        clipOp([...combinedTunnels, ...fallback.tunnelRegions], [], ClipperLib.ClipType.ctUnion)
      );
      debugBridges = cleanTunnelRegions(
        clipOp([...debugBridges, ...fallback.tunnelRegions], [], ClipperLib.ClipType.ctUnion)
      );
      const nextCavities = clipOp(
        bodyFootprint,
        clipOp(slab1Walls, combinedTunnels, ClipperLib.ClipType.ctDifference),
        ClipperLib.ClipType.ctDifference
      );
      const nextCheck = countConnectedEligibleComponents(nextCavities, chambers, eligibleIdx);
      componentCount = nextCheck.componentCount;
      chamberCompIdx = nextCheck.chamberCompIdx;
    }
  }

  let connectedChambers = eligibleIdx.length > 0 ? 1 : 0;
  if (chamberCompIdx.size > 0) {
    const compSizes = new Map<number, number>();
    for (const cIdx of chamberCompIdx.values()) {
      compSizes.set(cIdx, (compSizes.get(cIdx) ?? 0) + 1);
    }
    connectedChambers = 0;
    for (const sz of compSizes.values()) {
      if (sz > connectedChambers) connectedChambers = sz;
    }
  }

  const tunnelCenters: Point2D[] = [];
  for (const reg of debugBridges) {
    if (regionAreaSum([reg]) < 2.0) continue;
    const b = regionBounds([reg]);
    tunnelCenters.push({ x: (b.minX + b.maxX) * 0.5, y: (b.minY + b.maxY) * 0.5 });
  }

  return {
    tunnelRegions: combinedTunnels,
    debugRegions: debugBridges.length > 0 ? debugBridges : combinedTunnels,
    tunnelCenters,
    stats: {
      totalChambers,
      eligibleChambers: eligibleIdx.length,
      connectedChambers,
      skippedNarrowChambers,
      tunnelCount: tunnelCenters.length,
    },
  };
}

/**
 * Computes a manual wall-piercing tunnel between the two closest chambers near `clickPt`.
 */
export function computeCustomWallTunnel(
  bodyFootprint: PolygonRegion[],
  chambers: PolygonRegion[],
  clickPt: Point2D,
  widthMm: number,
  outerWallMm: number,
  holeWallMm: number
): PolygonRegion[] {
  if (chambers.length < 2) return [];
  const safeInterior = computeSafeInteriorEnvelope(bodyFootprint, outerWallMm, holeWallMm);
  if (safeInterior.length === 0) return [];

  const candidates: { idx: number; pt: Point2D; dist: number }[] = [];
  for (let i = 0; i < chambers.length; i++) {
    const hit = closestPointOnLoops(clickPt, [chambers[i].outer]);
    if (hit && hit.dist <= 30) {
      candidates.push({ idx: i, pt: hit.pt, dist: hit.dist });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);
  if (candidates.length < 2) return [];

  const a = candidates[0];
  const b = candidates.find((c) => c.idx !== a.idx);
  if (!b) return [];

  const dx = b.pt.x - a.pt.x;
  const dy = b.pt.y - a.pt.y;
  const len = Math.max(1e-4, Math.hypot(dx, dy));
  const ux = dx / len;
  const uy = dy / len;

  const pStart = { x: a.pt.x - ux * 2.2, y: a.pt.y - uy * 2.2 };
  const pEnd = { x: b.pt.x + ux * 2.2, y: b.pt.y + uy * 2.2 };
  const rawRect = makeOrientedRect(pStart, pEnd, Math.max(4.0, widthMm));
  const clipped = clipOp(rawRect, safeInterior, ClipperLib.ClipType.ctIntersection);
  return regionAreaSum(clipped) >= 4.0 ? clipped : [];
}

/**
 * Computes either a round backplate hole (snapped inside safe floor margins) or an elevated
 * sharp side-wall cable slot cleanly piercing from the nearest outer edge into `shelfInner`.
 */
export function computeCustomCableExitCut(
  bodyFootprint: PolygonRegion[],
  shelfInner: PolygonRegion[],
  baseFootprint: PolygonRegion[],
  exit: CustomCableExit
): {
  backHolePoly: PolygonRegion[];
  sideSlotPoly: PolygonRegion[];
  landmark: { x: number; y: number; z: number; side: 'back' | 'custom' };
} {
  if (exit.style === 'backHole') {
    const radius = Math.max(2.0, exit.sizeMm * 0.5);
    const safeFloor = offsetRound(baseFootprint, -(radius + 1.4));
    const pool = safeFloor.length > 0 ? safeFloor : offsetRound(baseFootprint, -radius);
    let cx = exit.x;
    let cy = exit.y;
    if (pool.length > 0 && !pointInRegions({ x: cx, y: cy }, pool)) {
      const snap = closestPointOnLoops(
        { x: cx, y: cy },
        pool.flatMap((r) => [r.outer, ...r.holes])
      );
      if (snap) {
        cx = snap.pt.x;
        cy = snap.pt.y;
      }
    }
    return {
      backHolePoly: makeCircle(cx, cy, radius, 28),
      sideSlotPoly: [],
      landmark: { x: cx, y: cy, z: 0, side: 'back' },
    };
  }

  const outerHit = closestPointOnLoops(
    { x: exit.x, y: exit.y },
    bodyFootprint.map((r) => r.outer)
  );
  if (!outerHit) {
    return {
      backHolePoly: [],
      sideSlotPoly: [],
      landmark: { x: exit.x, y: exit.y, z: 0, side: 'custom' },
    };
  }

  const innerHit =
    shelfInner.length > 0
      ? closestPointOnLoops(
          outerHit.pt,
          shelfInner.flatMap((r) => [r.outer, ...r.holes])
        )
      : null;

  let ux = 0;
  let uy = 1;
  let pInner = outerHit.pt;
  if (innerHit) {
    const dx = innerHit.pt.x - outerHit.pt.x;
    const dy = innerHit.pt.y - outerHit.pt.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-4) {
      ux = dx / len;
      uy = dy / len;
      pInner = innerHit.pt;
    }
  } else {
    const b = regionBounds(bodyFootprint);
    const dx = (b.minX + b.maxX) * 0.5 - outerHit.pt.x;
    const dy = (b.minY + b.maxY) * 0.5 - outerHit.pt.y;
    const len = Math.max(1e-4, Math.hypot(dx, dy));
    ux = dx / len;
    uy = dy / len;
  }

  const pStart = { x: outerHit.pt.x - ux * 5.0, y: outerHit.pt.y - uy * 5.0 };
  const pEnd = { x: pInner.x + ux * 2.4, y: pInner.y + uy * 2.4 };
  const slot = makeOrientedRect(pStart, pEnd, Math.max(4.0, exit.sizeMm));

  return {
    backHolePoly: [],
    sideSlotPoly: slot,
    landmark: { x: outerHit.pt.x, y: outerHit.pt.y, z: 0, side: 'custom' },
  };
}
