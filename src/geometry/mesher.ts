import earcut from 'earcut';
import type { Point2D, PolygonRegion, TriangleMesh } from '../types';
import { diffRegions, type SlabLayer } from './clipperOps';

interface TriAccumulator {
  positions: number[];
  normals: number[];
}

function pushTriangle(
  acc: TriAccumulator,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  nx?: number,
  ny?: number,
  nz?: number
): void {
  if (nx === undefined || ny === undefined || nz === undefined) {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let cxn = uy * vz - uz * vy;
    let cyn = uz * vx - ux * vz;
    let czn = ux * vy - uy * vx;
    const len = Math.hypot(cxn, cyn, czn);
    if (len < 1e-10) return; // degenerate triangle
    cxn /= len;
    cyn /= len;
    czn /= len;
    nx = cxn;
    ny = cyn;
    nz = czn;
  }

  acc.positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  acc.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

function findSegmentSplits(
  a: Point2D,
  b: Point2D,
  sortedByX: Point2D[],
  excludeKeys?: Set<string>,
  eps = 1.0e-3
): Point2D[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return [];
  const len = Math.sqrt(lenSq);
  const minX = Math.min(a.x, b.x) - eps;
  const maxX = Math.max(a.x, b.x) + eps;
  const minY = Math.min(a.y, b.y) - eps;
  const maxY = Math.max(a.y, b.y) + eps;

  // Binary search lower bound for minX
  let lo = 0;
  let hi = sortedByX.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedByX[mid].x < minX) lo = mid + 1;
    else hi = mid;
  }

  const ka = snapKey(a);
  const kb = snapKey(b);
  const splits: { t: number; pt: Point2D }[] = [];
  for (let i = lo; i < sortedByX.length; i++) {
    const p = sortedByX[i];
    if (p.x > maxX) break;
    if (p.y < minY || p.y > maxY) continue;
    const kp = snapKey(p);
    if (kp === ka || kp === kb || (excludeKeys && excludeKeys.has(kp))) continue;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    if (t <= 0 || t >= 1) continue;
    if (t * len <= 0.4e-3 || (1 - t) * len <= 0.4e-3) continue;
    const projX = a.x + t * dx;
    const projY = a.y + t * dy;
    if (Math.hypot(p.x - projX, p.y - projY) <= eps) {
      splits.push({ t, pt: p });
    }
  }

  if (splits.length === 0) return [];
  splits.sort((u, v) => u.t - v.t);
  const out: Point2D[] = [];
  let lastKey = '';
  for (const s of splits) {
    const k = snapKey(s.pt);
    if (k !== lastKey) {
      out.push(s.pt);
      lastKey = k;
    }
  }
  return out;
}

function fanSplitEdge(
  tris: [Point2D, Point2D, Point2D][],
  u: Point2D,
  v: Point2D,
  mids: Point2D[]
): [Point2D, Point2D, Point2D][] {
  if (mids.length === 0) return tris;
  const uk = snapKey(u);
  const vk = snapKey(v);
  const out: [Point2D, Point2D, Point2D][] = [];

  for (const [p0, p1, p2] of tris) {
    const k0 = snapKey(p0);
    const k1 = snapKey(p1);
    const k2 = snapKey(p2);

    let opp: Point2D | null = null;
    let forward = true;
    if (k0 === uk && k1 === vk) {
      opp = p2;
      forward = true;
    } else if (k1 === uk && k2 === vk) {
      opp = p0;
      forward = true;
    } else if (k2 === uk && k0 === vk) {
      opp = p1;
      forward = true;
    } else if (k1 === uk && k0 === vk) {
      opp = p2;
      forward = false;
    } else if (k2 === uk && k1 === vk) {
      opp = p0;
      forward = false;
    } else if (k0 === uk && k2 === vk) {
      opp = p1;
      forward = false;
    }

    if (!opp) {
      out.push([p0, p1, p2]);
      continue;
    }

    const chain = forward ? [u, ...mids, v] : [v, ...[...mids].reverse(), u];
    for (let i = 0; i < chain.length - 1; i++) {
      out.push([chain[i], chain[i + 1], opp]);
    }
  }
  return out;
}

function dedupLoop(loop: Point2D[], stripCollinearFolds = false): Point2D[] {
  if (loop.length <= 3) return loop;
  const out: Point2D[] = [];
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i];
    if (out.length === 0 || snapKey(out[out.length - 1]) !== snapKey(p)) {
      out.push(p);
    }
  }
  while (out.length > 3 && snapKey(out[0]) === snapKey(out[out.length - 1])) {
    out.pop();
  }
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const prev = out[(i - 1 + out.length) % out.length];
      const curr = out[i];
      const next = out[(i + 1) % out.length];
      if (snapKey(prev) === snapKey(next)) {
        out.splice(i, 1);
        changed = true;
        break;
      }
      if (stripCollinearFolds) {
        const ux = curr.x - prev.x;
        const uy = curr.y - prev.y;
        const vx = next.x - curr.x;
        const vy = next.y - curr.y;
        if (ux * vx + uy * vy < 0) {
          const maxSeg = Math.max(Math.hypot(ux, uy), Math.hypot(vx, vy));
          const perpWidth = maxSeg > 1e-8 ? Math.abs(ux * vy - uy * vx) / maxSeg : 0;
          if (perpWidth <= 0.6e-3) {
            out.splice(i, 1);
            changed = true;
            break;
          }
        }
      }
    }
  }
  return out;
}

/**
 * Triangulates a list of PolygonRegions at a fixed Z height with normal pointing +Z (up=true) or -Z (up=false).
 */
function addHorizontalCap(
  acc: TriAccumulator,
  regions: PolygonRegion[],
  z: number,
  upward: boolean
): void {
  const nz = upward ? 1 : -1;

  for (const region of regions) {
    const cleanOuter = dedupLoop(region.outer);
    if (cleanOuter.length < 3) continue;

    const cleanHoles: Point2D[][] = [];
    for (const hole of region.holes) {
      const ch = dedupLoop(hole);
      if (ch.length >= 3) cleanHoles.push(ch);
    }

    const flatCoords: number[] = [];
    const holeIndices: number[] = [];
    for (const p of cleanOuter) flatCoords.push(p.x, p.y);
    for (const ch of cleanHoles) {
      holeIndices.push(flatCoords.length / 2);
      for (const p of ch) flatCoords.push(p.x, p.y);
    }

    const indices = earcut(flatCoords, holeIndices.length > 0 ? holeIndices : undefined, 2);
    let totalCrossZ = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i] * 2;
      const i1 = indices[i + 1] * 2;
      const i2 = indices[i + 2] * 2;
      totalCrossZ +=
        (flatCoords[i1] - flatCoords[i0]) * (flatCoords[i2 + 1] - flatCoords[i0 + 1]) -
        (flatCoords[i1 + 1] - flatCoords[i0 + 1]) * (flatCoords[i2] - flatCoords[i0]);
    }
    const flipAll = (upward && totalCrossZ < 0) || (!upward && totalCrossZ > 0);

    const orientedLoops = [cleanOuter, ...cleanHoles].map((L) => (flipAll ? [...L].reverse() : L));
    const directLoopEdges = new Set<string>();
    const loopVertexIndex = new Map<string, { loop: Point2D[]; idx: number }[]>();
    for (const loop of orientedLoops) {
      for (let i = 0; i < loop.length; i++) {
        const ka = snapKey(loop[i]);
        const kb = snapKey(loop[(i + 1) % loop.length]);
        directLoopEdges.add(`${ka}|${kb}`);
        let entries = loopVertexIndex.get(ka);
        if (!entries) {
          entries = [];
          loopVertexIndex.set(ka, entries);
        }
        entries.push({ loop, idx: i });
      }
    }

    const regionVertMap = new Map<string, Point2D>();
    for (const p of cleanOuter) regionVertMap.set(snapKey(p), p);
    for (const ch of cleanHoles) {
      for (const p of ch) regionVertMap.set(snapKey(p), p);
    }
    const regionPoints = Array.from(regionVertMap.values()).sort((a, b) => a.x - b.x);

    const rawTris: [Point2D, Point2D, Point2D][] = [];
    const capEdgeSet = new Set<string>();

    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i] * 2;
      const i1 = indices[i + 1] * 2;
      const i2 = indices[i + 2] * 2;

      const p0 = { x: flatCoords[i0], y: flatCoords[i0 + 1] };
      const p1 = { x: flatCoords[i1], y: flatCoords[i1 + 1] };
      const p2 = { x: flatCoords[i2], y: flatCoords[i2 + 1] };

      const k0 = snapKey(p0);
      const k1 = snapKey(p1);
      const k2 = snapKey(p2);
      if (k0 === k1 || k1 === k2 || k2 === k0) continue;

      const tri: [Point2D, Point2D, Point2D] = flipAll ? [p0, p2, p1] : [p0, p1, p2];
      rawTris.push(tri);
      capEdgeSet.add(`${snapKey(tri[0])}|${snapKey(tri[1])}`);
      capEdgeSet.add(`${snapKey(tri[1])}|${snapKey(tri[2])}`);
      capEdgeSet.add(`${snapKey(tri[2])}|${snapKey(tri[0])}`);
    }

    const findStrippedChain = (
      ea: Point2D,
      eb: Point2D,
      ka: string,
      kb: string,
      kOpp: string
    ): Point2D[] | null => {
      const entries = loopVertexIndex.get(ka);
      if (!entries) return null;
      const dx = eb.x - ea.x;
      const dy = eb.y - ea.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-8) return null;
      const len = Math.sqrt(lenSq);

      for (const { loop, idx } of entries) {
        const n = loop.length;
        const maxSteps = Math.min(n - 1, 256);
        const chain: Point2D[] = [];
        const chainKeys = new Set<string>([ka, kb]);
        let matched = false;
        for (let step = 1; step <= maxSteps; step++) {
          const pt = loop[(idx + step) % n];
          const kPt = snapKey(pt);
          if (kPt === kb) {
            matched = chain.length > 0;
            break;
          }
          if (
            kPt === kOpp ||
            capEdgeSet.has(`${kOpp}|${kPt}`) ||
            capEdgeSet.has(`${kPt}|${kOpp}`)
          ) {
            break;
          }
          if (chainKeys.has(kPt)) break;
          const t = ((pt.x - ea.x) * dx + (pt.y - ea.y) * dy) / lenSq;
          if (t * len < -2.0 || (1 - t) * len < -2.0) break;
          const projX = ea.x + t * dx;
          const projY = ea.y + t * dy;
          if (Math.hypot(pt.x - projX, pt.y - projY) > 5e-3) break;
          chain.push(pt);
          chainKeys.add(kPt);
        }
        if (matched) return chain;
      }
      return null;
    };

    for (const tri of rawTris) {
      let tris: [Point2D, Point2D, Point2D][] = [tri];
      const edges: [Point2D, Point2D, Point2D][] = [
        [tri[0], tri[1], tri[2]],
        [tri[1], tri[2], tri[0]],
        [tri[2], tri[0], tri[1]],
      ];
      for (const [ea, eb, opp] of edges) {
        const ka = snapKey(ea);
        const kb = snapKey(eb);
        const kOpp = snapKey(opp);
        if (capEdgeSet.has(`${kb}|${ka}`)) continue;
        if (directLoopEdges.has(`${ka}|${kb}`)) continue;
        // Restore collinear vertices stripped by earcut from this exact region's contour
        let mids = findStrippedChain(ea, eb, ka, kb, kOpp);
        if (!mids) {
          const rawMids = findSegmentSplits(ea, eb, regionPoints, new Set([kOpp]), 1.0e-3);
          const filtered = rawMids.filter((m) => {
            const km = snapKey(m);
            return !capEdgeSet.has(`${kOpp}|${km}`) && !capEdgeSet.has(`${km}|${kOpp}`);
          });
          mids = filtered.length > 0 ? filtered : null;
        }
        if (mids && mids.length > 0) {
          tris = fanSplitEdge(tris, ea, eb, mids);
        }
      }

      for (const [a, b, c] of tris) {
        pushTriangle(acc, a.x, a.y, z, b.x, b.y, z, c.x, c.y, z, 0, 0, nz);
      }
    }
  }
}

function addZipperedVerticalLoopWall(
  acc: TriAccumulator,
  orig: Point2D[],
  botSplits: Point2D[][],
  topSplits: Point2D[][],
  zBottom: number,
  zTop: number
): void {
  const n = orig.length;
  if (n < 3 || zTop <= zBottom + 1e-6) return;

  for (let i = 0; i < n; i++) {
    const a = orig[i];
    const b = orig[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-12) continue;
    const len = Math.sqrt(lenSq);

    // Outward normal for CCW outer (or CW hole) lies to the right of (dx, dy)
    const nx = dy / len;
    const ny = -dx / len;

    const bMids = botSplits[i];
    const tMids = topSplits[i];
    if ((!bMids || bMids.length === 0) && (!tMids || tMids.length === 0)) {
      pushTriangle(acc, a.x, a.y, zBottom, b.x, b.y, zBottom, b.x, b.y, zTop, nx, ny, 0);
      pushTriangle(acc, a.x, a.y, zBottom, b.x, b.y, zTop, a.x, a.y, zTop, nx, ny, 0);
      continue;
    }

    const botChain = bMids && bMids.length > 0 ? [a, ...bMids, b] : [a, b];
    const topChain = tMids && tMids.length > 0 ? [a, ...tMids, b] : [a, b];
    const calcTs = (chain: Point2D[]) =>
      chain.map((pt, idx) =>
        idx === 0
          ? 0
          : idx === chain.length - 1
            ? 1
            : ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq
      );
    const tBot = calcTs(botChain);
    const tTop = calcTs(topChain);

    let bi = 0;
    let ti = 0;
    while (bi < botChain.length - 1 || ti < topChain.length - 1) {
      const advanceBot =
        ti === topChain.length - 1 ||
        (bi < botChain.length - 1 && tBot[bi + 1] <= tTop[ti + 1]);
      if (advanceBot) {
        pushTriangle(
          acc,
          botChain[bi].x,
          botChain[bi].y,
          zBottom,
          botChain[bi + 1].x,
          botChain[bi + 1].y,
          zBottom,
          topChain[ti].x,
          topChain[ti].y,
          zTop,
          nx,
          ny,
          0
        );
        bi++;
      } else {
        pushTriangle(
          acc,
          botChain[bi].x,
          botChain[bi].y,
          zBottom,
          topChain[ti + 1].x,
          topChain[ti + 1].y,
          zTop,
          topChain[ti].x,
          topChain[ti].y,
          zTop,
          nx,
          ny,
          0
        );
        ti++;
      }
    }
  }
}

function snapKey(p: Point2D): string {
  return `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
}

interface SegmentedLoop {
  orig: Point2D[];
  splits: Point2D[][];
}

function flattenSegmentedLoop(sl: SegmentedLoop): Point2D[] {
  const out: Point2D[] = [];
  for (let j = 0; j < sl.orig.length; j++) {
    out.push(sl.orig[j]);
    const mids = sl.splits[j];
    if (mids && mids.length > 0) {
      for (const m of mids) out.push(m);
    }
  }
  return out;
}

function signedArea2D(loop: Point2D[]): number {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i];
    const q = loop[(i + 1) % loop.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a * 0.5;
}

function pointInLoop(pt: Point2D, loop: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i];
    const b = loop[j];
    if ((a.y > pt.y) !== (b.y > pt.y)) {
      const xHit = a.x + ((pt.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (pt.x < xHit) inside = !inside;
    }
  }
  return inside;
}

function splitSelfTouchingLoop(loop: Point2D[]): Point2D[][] {
  if (loop.length < 3) return [];
  const stack: Point2D[] = [];
  const stackKeys: string[] = [];
  const keyToIdx = new Map<string, number>();
  const rawLoops: Point2D[][] = [];

  for (const p of loop) {
    const k = snapKey(p);
    if (stackKeys.length > 0 && stackKeys[stackKeys.length - 1] === k) continue;
    const prevIdx = keyToIdx.get(k);
    if (prevIdx !== undefined) {
      const sub = stack.splice(prevIdx);
      const removedKeys = stackKeys.splice(prevIdx);
      for (const rk of removedKeys) keyToIdx.delete(rk);
      if (sub.length >= 3) rawLoops.push(sub);
    }
    keyToIdx.set(k, stack.length);
    stack.push(p);
    stackKeys.push(k);
  }
  if (stack.length >= 3) rawLoops.push(stack);
  return rawLoops;
}

function cloneRegions(regions: PolygonRegion[]): PolygonRegion[] {
  const quantize = (p: Point2D): Point2D => ({
    x: Math.round(p.x * 1000) / 1000,
    y: Math.round(p.y * 1000) / 1000,
  });

  const out: PolygonRegion[] = [];
  for (const r of regions) {
    const outers: Point2D[][] = [];
    const holes: Point2D[][] = [];

    const classifyPieces = (rawLoop: Point2D[]) => {
      const qLoop = rawLoop.map(quantize);
      for (const piece of splitSelfTouchingLoop(qLoop)) {
        const clean = dedupLoop(piece, true);
        if (clean.length < 3) continue;
        const area = signedArea2D(clean);
        if (area > 1e-6) outers.push(clean);
        else if (area < -1e-6) holes.push(clean);
      }
    };

    classifyPieces(r.outer);
    for (const h of r.holes) {
      classifyPieces(h);
    }

    if (outers.length === 0) continue;
    if (outers.length === 1) {
      out.push({ outer: outers[0], holes });
      continue;
    }

    let largestIdx = 0;
    let largestArea = signedArea2D(outers[0]);
    for (let i = 1; i < outers.length; i++) {
      const a = signedArea2D(outers[i]);
      if (a > largestArea) {
        largestArea = a;
        largestIdx = i;
      }
    }

    const assignedHoles: Point2D[][][] = outers.map(() => []);
    for (const h of holes) {
      let targetIdx = largestIdx;
      for (let i = 0; i < outers.length; i++) {
        if (pointInLoop(h[0], outers[i])) {
          targetIdx = i;
          break;
        }
      }
      assignedHoles[targetIdx].push(h);
    }

    for (let i = 0; i < outers.length; i++) {
      out.push({ outer: outers[i], holes: assignedHoles[i] });
    }
  }
  return out;
}

function alignSegmentedPair(
  aLoops: SegmentedLoop[],
  bLoops: SegmentedLoop[],
  eps = 1.5e-3
): void {
  const collectVertMap = (loops: SegmentedLoop[]) => {
    const map = new Map<string, Point2D>();
    for (const sl of loops) {
      for (const p of flattenSegmentedLoop(sl)) {
        map.set(snapKey(p), p);
      }
    }
    return map;
  };
  const aVertMap = collectVertMap(aLoops);
  const bVertMap = collectVertMap(bLoops);
  const bOnlyPts = Array.from(bVertMap.entries())
    .filter(([k]) => !aVertMap.has(k))
    .map(([, p]) => p)
    .sort((a, b) => a.x - b.x);
  const aOnlyPts = Array.from(aVertMap.entries())
    .filter(([k]) => !bVertMap.has(k))
    .map(([, p]) => p)
    .sort((a, b) => a.x - b.x);
  if (bOnlyPts.length === 0 && aOnlyPts.length === 0) return;

  const splitAgainst = (loops: SegmentedLoop[], pts: Point2D[]): boolean => {
    if (pts.length === 0) return false;
    let anyChanged = false;
    for (const sl of loops) {
      const loopKeys = new Set(flattenSegmentedLoop(sl).map(snapKey));
      for (let j = 0; j < sl.orig.length; j++) {
        const a = sl.orig[j];
        const b = sl.orig[(j + 1) % sl.orig.length];
        const chain = [a, ...(sl.splits[j] ?? []), b];
        const nextSplits: Point2D[] = [];
        let segChanged = false;
        for (let c = 0; c < chain.length - 1; c++) {
          if (c > 0) nextSplits.push(chain[c]);
          const mids = findSegmentSplits(chain[c], chain[c + 1], pts, loopKeys, eps);
          if (mids.length > 0) {
            for (const m of mids) {
              nextSplits.push(m);
              loopKeys.add(snapKey(m));
            }
            segChanged = true;
            anyChanged = true;
          }
        }
        if (segChanged) {
          sl.splits[j] = nextSplits;
        }
      }
    }
    return anyChanged;
  };

  for (let pass = 0; pass < 8; pass++) {
    const chA = splitAgainst(aLoops, bOnlyPts);
    const chB = splitAgainst(bLoops, aOnlyPts);
    if (!chA && !chB) break;
  }
}

/**
 * Resolves only genuinely unmatched edges at one single Z-interface independently,
 * eliminating cross-Z T-junction cascading across multi-step stacks.
 */
function resolveSingleInterface(
  prevTopLoops: SegmentedLoop[],
  currBotLoops: SegmentedLoop[],
  stepUp: PolygonRegion[],
  stepDown: PolygonRegion[]
): boolean {
  for (let pass = 0; pass < 4; pass++) {
    const counts = new Map<string, { count: number; u: Point2D; v: Point2D }>();
    const addLoopCounts = (loop: Point2D[], reversed: boolean) => {
      for (let j = 0; j < loop.length; j++) {
        const a = loop[j];
        const b = loop[(j + 1) % loop.length];
        const u = reversed ? b : a;
        const v = reversed ? a : b;
        const ku = snapKey(u);
        const kv = snapKey(v);
        if (ku === kv) continue;
        const key = `${ku}|${kv}`;
        const existing = counts.get(key);
        if (existing) {
          existing.count++;
        } else {
          counts.set(key, { count: 1, u, v });
        }
      }
    };

    for (const sl of prevTopLoops) addLoopCounts(flattenSegmentedLoop(sl), true);
    for (const sl of currBotLoops) addLoopCounts(flattenSegmentedLoop(sl), false);
    for (const r of stepUp) {
      addLoopCounts(r.outer, false);
      for (const h of r.holes) addLoopCounts(h, false);
    }
    for (const r of stepDown) {
      addLoopCounts(r.outer, true);
      for (const h of r.holes) addLoopCounts(h, true);
    }

    const unmatchedPtsMap = new Map<string, Point2D>();
    for (const [key, entry] of counts.entries()) {
      const sep = key.indexOf('|');
      const ku = key.slice(0, sep);
      const kv = key.slice(sep + 1);
      const revCount = counts.get(`${kv}|${ku}`)?.count ?? 0;
      if (entry.count - revCount > 0) {
        unmatchedPtsMap.set(ku, entry.u);
        unmatchedPtsMap.set(kv, entry.v);
      }
    }

    if (unmatchedPtsMap.size === 0) return true;
    const unmatchedPts = Array.from(unmatchedPtsMap.values()).sort((a, b) => a.x - b.x);
    let anyChanged = false;

    const splitSegmented = (sl: SegmentedLoop, reversed: boolean) => {
      const loopKeys = new Set(flattenSegmentedLoop(sl).map(snapKey));
      for (let j = 0; j < sl.orig.length; j++) {
        const a = sl.orig[j];
        const b = sl.orig[(j + 1) % sl.orig.length];
        const chain = [a, ...(sl.splits[j] ?? []), b];
        const nextSplits: Point2D[] = [];
        let segChanged = false;
        for (let c = 0; c < chain.length - 1; c++) {
          if (c > 0) nextSplits.push(chain[c]);
          const p = chain[c];
          const q = chain[c + 1];
          const kp = snapKey(p);
          const kq = snapKey(q);
          if (kp === kq) continue;
          const kFwd = reversed ? `${kq}|${kp}` : `${kp}|${kq}`;
          const kRev = reversed ? `${kp}|${kq}` : `${kq}|${kp}`;
          const net = (counts.get(kFwd)?.count ?? 0) - (counts.get(kRev)?.count ?? 0);
          if (net > 0) {
            const mids = findSegmentSplits(p, q, unmatchedPts, loopKeys, 1.0e-3);
            if (mids.length > 0) {
              for (const m of mids) {
                nextSplits.push(m);
                loopKeys.add(snapKey(m));
              }
              segChanged = true;
              anyChanged = true;
            }
          }
        }
        if (segChanged) {
          sl.splits[j] = nextSplits;
        }
      }
    };

    const splitCapLoop = (loop: Point2D[], reversed: boolean): Point2D[] => {
      if (loop.length < 3) return loop;
      const loopKeys = new Set(loop.map(snapKey));
      const out: Point2D[] = [];
      let changed = false;
      for (let j = 0; j < loop.length; j++) {
        const a = loop[j];
        const b = loop[(j + 1) % loop.length];
        out.push(a);
        const ka = snapKey(a);
        const kb = snapKey(b);
        if (ka === kb) continue;
        const kFwd = reversed ? `${kb}|${ka}` : `${ka}|${kb}`;
        const kRev = reversed ? `${ka}|${kb}` : `${kb}|${ka}`;
        const net = (counts.get(kFwd)?.count ?? 0) - (counts.get(kRev)?.count ?? 0);
        if (net > 0) {
          const mids = findSegmentSplits(a, b, unmatchedPts, loopKeys, 1.0e-3);
          if (mids.length > 0) {
            for (const m of mids) {
              out.push(m);
              loopKeys.add(snapKey(m));
            }
            changed = true;
            anyChanged = true;
          }
        }
      }
      return changed ? out : loop;
    };

    for (const sl of prevTopLoops) splitSegmented(sl, true);
    for (const sl of currBotLoops) splitSegmented(sl, false);
    for (const r of stepUp) {
      r.outer = splitCapLoop(r.outer, false);
      for (let h = 0; h < r.holes.length; h++) r.holes[h] = splitCapLoop(r.holes[h], false);
    }
    for (const r of stepDown) {
      r.outer = splitCapLoop(r.outer, true);
      for (let h = 0; h < r.holes.length; h++) r.holes[h] = splitCapLoop(r.holes[h], true);
    }

    if (!anyChanged) return false;
  }
  return false;
}

/**
 * Builds a watertight 2.5D triangle mesh from stacked Z-slabs.
 * Assumes slabs are ordered bottom-to-top and contiguous in Z.
 */
export function buildMeshFromSlabs(slabs: SlabLayer[]): TriangleMesh {
  const acc: TriAccumulator = { positions: [], normals: [] };
  const rawActiveSlabs = slabs.filter((s) => s.regions.length > 0 && s.zTop > s.zBottom + 1e-6);

  const activeSlabs: SlabLayer[] = rawActiveSlabs
    .map((s) => ({
      ...s,
      regions: cloneRegions(s.regions),
    }))
    .filter((s) => s.regions.length > 0);

  if (activeSlabs.length === 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      triangleCount: 0,
      bounds: { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 },
    };
  }

  const slabWalls = activeSlabs.map((slab) =>
    slab.regions.map((region) => ({
      outer: {
        orig: region.outer,
        botSplits: region.outer.map(() => [] as Point2D[]),
        topSplits: region.outer.map(() => [] as Point2D[]),
      },
      holes: region.holes.map((hole) => ({
        orig: hole,
        botSplits: hole.map(() => [] as Point2D[]),
        topSplits: hole.map(() => [] as Point2D[]),
      })),
    }))
  );

  const toTopSegmented = (walls: (typeof slabWalls)[number]): SegmentedLoop[] => {
    const out: SegmentedLoop[] = [];
    for (const r of walls) {
      out.push({ orig: r.outer.orig, splits: r.outer.topSplits });
      for (const h of r.holes) out.push({ orig: h.orig, splits: h.topSplits });
    }
    return out;
  };
  const toBotSegmented = (walls: (typeof slabWalls)[number]): SegmentedLoop[] => {
    const out: SegmentedLoop[] = [];
    for (const r of walls) {
      out.push({ orig: r.outer.orig, splits: r.outer.botSplits });
      for (const h of r.holes) out.push({ orig: h.orig, splits: h.botSplits });
    }
    return out;
  };

  const materializeSegmentedRegions = (
    walls: (typeof slabWalls)[number],
    side: 'top' | 'bot'
  ): PolygonRegion[] =>
    walls.map((r) => ({
      outer: flattenSegmentedLoop({
        orig: r.outer.orig,
        splits: side === 'top' ? r.outer.topSplits : r.outer.botSplits,
      }),
      holes: r.holes.map((h) =>
        flattenSegmentedLoop({
          orig: h.orig,
          splits: side === 'top' ? h.topSplits : h.botSplits,
        })
      ),
    }));

  // Bottom cap of lowest slab
  addHorizontalCap(acc, activeSlabs[0].regions, activeSlabs[0].zBottom, false);

  // Horizontal transitions between adjacent slabs resolved independently per Z-interface
  for (let i = 1; i < activeSlabs.length; i++) {
    const curr = activeSlabs[i];
    const prevTopLoops = toTopSegmented(slabWalls[i - 1]);
    const currBotLoops = toBotSegmented(slabWalls[i]);
    let stepUp: PolygonRegion[] = [];
    let stepDown: PolygonRegion[] = [];
    for (let retry = 0; retry < 6; retry++) {
      alignSegmentedPair(prevTopLoops, currBotLoops, 1.5e-3);
      const prevTopRegs = materializeSegmentedRegions(slabWalls[i - 1], 'top');
      const currBotRegs = materializeSegmentedRegions(slabWalls[i], 'bot');
      stepUp = cloneRegions(diffRegions(prevTopRegs, currBotRegs, 0, 0));
      stepDown = cloneRegions(diffRegions(currBotRegs, prevTopRegs, 0, 0));
      if (resolveSingleInterface(prevTopLoops, currBotLoops, stepUp, stepDown)) {
        break;
      }
    }
    if (stepUp.length > 0) {
      addHorizontalCap(acc, stepUp, curr.zBottom, true);
    }
    if (stepDown.length > 0) {
      addHorizontalCap(acc, stepDown, curr.zBottom, false);
    }
  }

  // Top cap of highest slab
  const lastActive = activeSlabs[activeSlabs.length - 1];
  addHorizontalCap(acc, lastActive.regions, lastActive.zTop, true);

  // Zippered vertical walls for each slab
  for (let i = 0; i < activeSlabs.length; i++) {
    const slab = activeSlabs[i];
    for (const regionWall of slabWalls[i]) {
      addZipperedVerticalLoopWall(
        acc,
        regionWall.outer.orig,
        regionWall.outer.botSplits,
        regionWall.outer.topSplits,
        slab.zBottom,
        slab.zTop
      );
      for (const holeWall of regionWall.holes) {
        addZipperedVerticalLoopWall(
          acc,
          holeWall.orig,
          holeWall.botSplits,
          holeWall.topSplits,
          slab.zBottom,
          slab.zTop
        );
      }
    }
  }

  const positions = new Float32Array(acc.positions);
  const normals = new Float32Array(acc.normals);
  const triangleCount = positions.length / 9;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  if (triangleCount === 0) {
    minX = minY = minZ = maxX = maxY = maxZ = 0;
  }

  return {
    positions,
    normals,
    triangleCount,
    bounds: { minX, minY, minZ, maxX, maxY, maxZ },
  };
}

/**
 * Serializes a TriangleMesh into a standard Binary STL ArrayBuffer (little-endian, mm units).
 */
export function exportBinarySTL(mesh: TriangleMesh, headerText = '3D LED Sign Generator'): ArrayBuffer {
  const triCount = mesh.triangleCount;
  const bufferLength = 84 + triCount * 50;
  const buffer = new ArrayBuffer(bufferLength);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < headerText.length ? headerText.charCodeAt(i) & 0x7f : 0);
  }
  view.setUint32(80, triCount, true);

  let offset = 84;
  const pos = mesh.positions;
  const norm = mesh.normals;

  for (let t = 0; t < triCount; t++) {
    const i = t * 9;
    // Facet normal
    view.setFloat32(offset, norm[i], true);
    view.setFloat32(offset + 4, norm[i + 1], true);
    view.setFloat32(offset + 8, norm[i + 2], true);
    // Vertex 1
    view.setFloat32(offset + 12, pos[i], true);
    view.setFloat32(offset + 16, pos[i + 1], true);
    view.setFloat32(offset + 20, pos[i + 2], true);
    // Vertex 2
    view.setFloat32(offset + 24, pos[i + 3], true);
    view.setFloat32(offset + 28, pos[i + 4], true);
    view.setFloat32(offset + 32, pos[i + 5], true);
    // Vertex 3
    view.setFloat32(offset + 36, pos[i + 6], true);
    view.setFloat32(offset + 40, pos[i + 7], true);
    view.setFloat32(offset + 44, pos[i + 8], true);
    // Attribute byte count
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return buffer;
}

/**
 * Checks whether every directed edge in the mesh has a matching opposite edge,
 * verifying closed watertight 2-manifold topology (up to 1e-3 mm vertex quantization).
 */
export function checkMeshManifold(mesh: TriangleMesh): {
  isClosedManifold: boolean;
  openEdgeCount: number;
  totalDirectedEdges: number;
  sampleOpenEdges: string[];
} {
  const edgeCounts = new Map<string, number>();
  const keyPt = (x: number, y: number, z: number) =>
    `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;

  const addEdge = (a: string, b: string) => {
    const k = `${a}|${b}`;
    edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
  };

  const pos = mesh.positions;
  for (let i = 0; i < pos.length; i += 9) {
    const v0 = keyPt(pos[i], pos[i + 1], pos[i + 2]);
    const v1 = keyPt(pos[i + 3], pos[i + 4], pos[i + 5]);
    const v2 = keyPt(pos[i + 6], pos[i + 7], pos[i + 8]);
    addEdge(v0, v1);
    addEdge(v1, v2);
    addEdge(v2, v0);
  }

  let openEdgeCount = 0;
  const sampleOpenEdges: string[] = [];
  for (const [key, count] of edgeCounts.entries()) {
    const [a, b] = key.split('|');
    const revCount = edgeCounts.get(`${b}|${a}`) ?? 0;
    if (count !== 1 || revCount !== 1) {
      openEdgeCount++;
      if (sampleOpenEdges.length < 16) {
        sampleOpenEdges.push(`${key} (count=${count}, rev=${revCount})`);
      }
    }
  }

  return {
    isClosedManifold: openEdgeCount === 0 && mesh.triangleCount > 0,
    openEdgeCount,
    totalDirectedEdges: edgeCounts.size,
    sampleOpenEdges,
  };
}
