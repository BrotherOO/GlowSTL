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

function stripCollinear(loop: Point2D[]): Point2D[] {
  if (loop.length <= 3) return loop;
  const pts = loop.slice();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];
      const dx1 = curr.x - prev.x;
      const dy1 = curr.y - prev.y;
      const dx2 = next.x - curr.x;
      const dy2 = next.y - curr.y;
      const cross = dx1 * dy2 - dy1 * dx2;
      const dot = dx1 * dx2 + dy1 * dy2;
      const len = Math.hypot(dx1, dy1) * Math.hypot(dx2, dy2);
      const chordLen = Math.hypot(next.x - prev.x, next.y - prev.y);
      const perpDist = chordLen > 1e-8 ? Math.abs(cross) / chordLen : 0;
      if (len < 1e-9 || (dot > 0 && perpDist <= 3.5e-3)) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

function findSegmentSplits(
  a: Point2D,
  b: Point2D,
  sortedByX: Point2D[],
  excludeKeys?: Set<string>
): Point2D[] {
  const eps = 7e-3;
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
    if (t <= 1e-5 || t >= 1 - 1e-5) continue;
    if (t * len < eps || (1 - t) * len < eps) continue;
    const projX = a.x + t * dx;
    const projY = a.y + t * dy;
    if (Math.hypot(p.x - projX, p.y - projY) <= eps) {
      splits.push({ t, pt: p });
    }
  }

  if (splits.length === 0) return [];
  splits.sort((u, v) => u.t - v.t);
  const out: Point2D[] = [];
  let lastT = 0;
  for (const s of splits) {
    if ((s.t - lastT) * len > eps) {
      out.push(s.pt);
      lastT = s.t;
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

/**
 * Triangulates a list of PolygonRegions at a fixed Z height with normal pointing +Z (up=true) or -Z (up=false).
 */
function addHorizontalCap(
  acc: TriAccumulator,
  regions: PolygonRegion[],
  z: number,
  upward: boolean,
  sortedPoints: Point2D[]
): void {
  const nz = upward ? 1 : -1;

  for (const region of regions) {
    const cleanOuter = stripCollinear(region.outer);
    if (cleanOuter.length < 3) continue;

    const cleanHoles: Point2D[][] = [];
    for (const hole of region.holes) {
      const ch = stripCollinear(hole);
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
        // Only split boundary edges (interior cap diagonals already have a matching reverse edge)
        if (capEdgeSet.has(`${kb}|${ka}`)) continue;
        const rawMids = findSegmentSplits(ea, eb, sortedPoints, new Set([kOpp]));
        const mids = rawMids.filter((m) => {
          const km = snapKey(m);
          return !capEdgeSet.has(`${kOpp}|${km}`) && !capEdgeSet.has(`${km}|${kOpp}`);
        });
        if (mids.length > 0) {
          tris = fanSplitEdge(tris, ea, eb, mids);
        }
      }

      for (const [a, b, c] of tris) {
        pushTriangle(acc, a.x, a.y, z, b.x, b.y, z, c.x, c.y, z, 0, 0, nz);
      }
    }
  }
}

function addVerticalLoopWall(
  acc: TriAccumulator,
  loop: Point2D[],
  zBottom: number,
  zTop: number
): void {
  const n = loop.length;
  if (n < 3 || zTop <= zBottom + 1e-6) return;

  for (let i = 0; i < n; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;

    // Outward normal for CCW outer (or CW hole) lies to the right of (dx, dy)
    const nx = dy / len;
    const ny = -dx / len;

    pushTriangle(
      acc,
      a.x,
      a.y,
      zBottom,
      b.x,
      b.y,
      zBottom,
      b.x,
      b.y,
      zTop,
      nx,
      ny,
      0
    );
    pushTriangle(
      acc,
      a.x,
      a.y,
      zBottom,
      b.x,
      b.y,
      zTop,
      a.x,
      a.y,
      zTop,
      nx,
      ny,
      0
    );
  }
}

function snapKey(p: Point2D): string {
  return `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
}

function collectRegionVertices(regions: PolygonRegion[], map: Map<string, Point2D>): void {
  for (const r of regions) {
    for (const p of r.outer) map.set(snapKey(p), p);
    for (const h of r.holes) {
      for (const p of h) map.set(snapKey(p), p);
    }
  }
}

/**
 * Splits any segment (a -> b) in `loop` at points in `points` that lie strictly on the segment
 * (within 1e-3 mm), preventing T-junctions between adjacent Z-slabs and horizontal caps.
 */
function splitLoopAtPoints(loop: Point2D[], sortedByX: Point2D[]): Point2D[] {
  if (loop.length < 3 || sortedByX.length === 0) return loop;
  const loopKeys = new Set(loop.map(snapKey));
  const out: Point2D[] = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    out.push(a);
    const mids = findSegmentSplits(a, b, sortedByX, loopKeys);
    for (const m of mids) out.push(m);
  }
  return out;
}

function splitRegionsAtPoints(regions: PolygonRegion[], points: Point2D[]): PolygonRegion[] {
  return regions.map((r) => ({
    outer: splitLoopAtPoints(r.outer, points),
    holes: r.holes.map((h) => splitLoopAtPoints(h, points)),
  }));
}

function createVertexWelder(weldRadiusMm = 6e-3) {
  const cell = weldRadiusMm * 2;
  const rSq = weldRadiusMm * weldRadiusMm;
  const buckets = new Map<string, Point2D[]>();

  const weldPoint = (p: Point2D): Point2D => {
    const gx = Math.floor(p.x / cell);
    const gy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = buckets.get(`${gx + dx},${gy + dy}`);
        if (!list) continue;
        for (const q of list) {
          const ux = p.x - q.x;
          const uy = p.y - q.y;
          if (ux * ux + uy * uy <= rSq) {
            return q;
          }
        }
      }
    }
    const canonical = { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 };
    const key = `${gx},${gy}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(canonical);
    return canonical;
  };

  const weldLoop = (loop: Point2D[]): Point2D[] => {
    const out: Point2D[] = [];
    for (const p of loop) {
      const wp = weldPoint(p);
      const prev = out[out.length - 1];
      if (!prev || snapKey(prev) !== snapKey(wp)) {
        out.push(wp);
      }
    }
    while (out.length > 1 && snapKey(out[0]) === snapKey(out[out.length - 1])) {
      out.pop();
    }

    // Collapse micro-hairpin spikes / Z-folds (<= 8 microns wide) produced by polygon offsetting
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
        const ux = curr.x - prev.x;
        const uy = curr.y - prev.y;
        const vx = next.x - curr.x;
        const vy = next.y - curr.y;
        if (ux * vx + uy * vy < 0) {
          const maxSeg = Math.max(Math.hypot(ux, uy), Math.hypot(vx, vy));
          const spikeWidth = maxSeg > 1e-8 ? Math.abs(ux * vy - uy * vx) / maxSeg : 0;
          if (spikeWidth <= 8e-3) {
            out.splice(i, 1);
            changed = true;
            break;
          }
        }
      }
    }
    return out;
  };

  const weldRegions = (regions: PolygonRegion[]): PolygonRegion[] => {
    const out: PolygonRegion[] = [];
    for (const r of regions) {
      const outer = weldLoop(r.outer);
      if (outer.length < 3) continue;
      const holes = r.holes.map(weldLoop).filter((h) => h.length >= 3);
      out.push({ outer, holes });
    }
    return out;
  };

  return { weldRegions };
}

/**
 * Builds a watertight 2.5D triangle mesh from stacked Z-slabs.
 * Assumes slabs are ordered bottom-to-top and contiguous in Z.
 */
export function buildMeshFromSlabs(slabs: SlabLayer[]): TriangleMesh {
  const acc: TriAccumulator = { positions: [], normals: [] };
  const rawActiveSlabs = slabs.filter((s) => s.regions.length > 0 && s.zTop > s.zBottom + 1e-6);

  if (rawActiveSlabs.length === 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      triangleCount: 0,
      bounds: { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 },
    };
  }

  // Precompute horizontal transitions and weld micro-offset vertices (<= 4 microns) across slabs & caps
  const welder = createVertexWelder(4e-3);
  const rawTransitions: { z: number; stepUp: PolygonRegion[]; stepDown: PolygonRegion[] }[] = [];

  for (let i = 1; i < rawActiveSlabs.length; i++) {
    const prev = rawActiveSlabs[i - 1];
    const curr = rawActiveSlabs[i];
    const stepUp = diffRegions(prev.regions, curr.regions);
    const stepDown = diffRegions(curr.regions, prev.regions);
    rawTransitions.push({ z: curr.zBottom, stepUp, stepDown });
  }

  const activeSlabs = rawActiveSlabs.map((s) => ({
    ...s,
    regions: welder.weldRegions(s.regions),
  }));
  const transitions = rawTransitions.map((tr) => ({
    z: tr.z,
    stepUp: welder.weldRegions(tr.stepUp),
    stepDown: welder.weldRegions(tr.stepDown),
  }));

  const allVertMap = new Map<string, Point2D>();
  for (const s of activeSlabs) {
    collectRegionVertices(s.regions, allVertMap);
  }
  for (const tr of transitions) {
    collectRegionVertices(tr.stepUp, allVertMap);
    collectRegionVertices(tr.stepDown, allVertMap);
  }

  const allPoints = Array.from(allVertMap.values()).sort((a, b) => a.x - b.x);
  const alignedSlabs = activeSlabs.map((s) => ({
    ...s,
    regions: splitRegionsAtPoints(s.regions, allPoints),
  }));

  // Bottom cap of lowest slab (use unsplit regions for earcut, then split tri edges at allPoints)
  addHorizontalCap(acc, activeSlabs[0].regions, activeSlabs[0].zBottom, false, allPoints);

  // Horizontal transitions between adjacent slabs
  for (const tr of transitions) {
    if (tr.stepUp.length > 0) {
      addHorizontalCap(acc, tr.stepUp, tr.z, true, allPoints);
    }
    if (tr.stepDown.length > 0) {
      addHorizontalCap(acc, tr.stepDown, tr.z, false, allPoints);
    }
  }

  // Top cap of highest slab
  const lastRaw = activeSlabs[activeSlabs.length - 1];
  addHorizontalCap(acc, lastRaw.regions, lastRaw.zTop, true, allPoints);

  // Vertical walls for each slab
  for (const slab of alignedSlabs) {
    for (const region of slab.regions) {
      addVerticalLoopWall(acc, region.outer, slab.zBottom, slab.zTop);
      for (const hole of region.holes) {
        addVerticalLoopWall(acc, hole, slab.zBottom, slab.zTop);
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
