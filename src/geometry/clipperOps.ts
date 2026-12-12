import ClipperLib from 'clipper-lib';
import type {
  ImageFillMode,
  JoinStyle,
  Point2D,
  PolygonRegion,
  SignGeometryDebug,
  SignLandmarks,
  SignParams,
} from '../types';
import {
  computeCustomCableExitCut,
  computeCustomWallTunnel,
  computeInterChamberTunnels,
  computePerimeterRaceway,
  type ChamberTunnelStats,
} from './chamberTunnels';

export const CLIPPER_SCALE = 1000; // 0.001 mm precision
const CLEAN_DISTANCE = 0.004 * CLIPPER_SCALE; // 4 microns
const MIN_AREA_UNITS = 0.01 * CLIPPER_SCALE * CLIPPER_SCALE; // 0.01 mm^2

function toJoinType(style: JoinStyle): ClipperLib.JoinType {
  switch (style) {
    case 'miter':
      return ClipperLib.JoinType.jtMiter;
    case 'square':
      return ClipperLib.JoinType.jtSquare;
    case 'round':
    default:
      return ClipperLib.JoinType.jtRound;
  }
}

export function toClipperPath(pts: Point2D[]): ClipperLib.Path {
  return pts.map((p) => ({
    X: Math.round(p.x * CLIPPER_SCALE),
    Y: Math.round(p.y * CLIPPER_SCALE),
  }));
}

export function fromClipperPath(path: ClipperLib.Path): Point2D[] {
  const result: Point2D[] = [];
  for (let i = 0; i < path.length; i++) {
    const pt = {
      x: path[i].X / CLIPPER_SCALE,
      y: path[i].Y / CLIPPER_SCALE,
    };
    const prev = result[result.length - 1];
    if (!prev || Math.abs(prev.x - pt.x) > 1e-5 || Math.abs(prev.y - pt.y) > 1e-5) {
      result.push(pt);
    }
  }
  if (result.length > 1) {
    const first = result[0];
    const last = result[result.length - 1];
    if (Math.abs(first.x - last.x) <= 1e-5 && Math.abs(first.y - last.y) <= 1e-5) {
      result.pop();
    }
  }
  return result;
}

export function ensurePathOrientation(
  path: ClipperLib.Path,
  positiveArea: boolean
): ClipperLib.Path {
  const area = ClipperLib.Clipper.Area(path);
  const copy = path.map((p) => ({ X: p.X, Y: p.Y }));
  if ((positiveArea && area < 0) || (!positiveArea && area > 0)) {
    copy.reverse();
  }
  return copy;
}

export function regionsToClipperPaths(regions: PolygonRegion[]): ClipperLib.Paths {
  const paths: ClipperLib.Paths = [];
  for (const r of regions) {
    if (r.outer.length >= 3) {
      paths.push(ensurePathOrientation(toClipperPath(r.outer), true));
      for (const h of r.holes) {
        if (h.length >= 3) {
          paths.push(ensurePathOrientation(toClipperPath(h), false));
        }
      }
    }
  }
  return paths;
}

export function polygonArea2D(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

interface NestedRegion extends PolygonRegion {
  depth: number;
  parentHole?: Point2D[];
}

function collectPolyNodes(
  node: ClipperLib.PolyNode,
  depth: number,
  out: NestedRegion[],
  parentHole?: Point2D[],
  minAreaUnits = MIN_AREA_UNITS,
  cleanDistanceUnits = CLEAN_DISTANCE
): void {
  const children = node.Childs();
  for (const child of children) {
    if (!child.IsHole()) {
      const cleanedOuter =
        cleanDistanceUnits > 0
          ? ClipperLib.Clipper.CleanPolygon(child.Contour(), cleanDistanceUnits)
          : child.Contour();
      const outerArea = Math.abs(ClipperLib.Clipper.Area(cleanedOuter));
      if (cleanedOuter.length >= 3 && outerArea > 0 && outerArea >= minAreaUnits) {
        const outerPts = fromClipperPath(ensurePathOrientation(cleanedOuter, true));
        const holes: Point2D[][] = [];
        for (const holeNode of child.Childs()) {
          if (holeNode.IsHole()) {
            const cleanedHole =
              cleanDistanceUnits > 0
                ? ClipperLib.Clipper.CleanPolygon(holeNode.Contour(), cleanDistanceUnits)
                : holeNode.Contour();
            const holeArea = Math.abs(ClipperLib.Clipper.Area(cleanedHole));
            if (cleanedHole.length >= 3 && holeArea > 0 && holeArea >= minAreaUnits) {
              const holePts = fromClipperPath(ensurePathOrientation(cleanedHole, false));
              if (holePts.length >= 3) {
                holes.push(holePts);
                // Any solid islands nested inside this hole
                collectPolyNodes(holeNode, depth + 2, out, holePts, minAreaUnits, cleanDistanceUnits);
              }
            }
          }
        }
        if (outerPts.length >= 3) {
          out.push({ outer: outerPts, holes, depth, parentHole });
        }
      }
    }
  }
}

export function polyTreeToRegions(
  tree: ClipperLib.PolyTree,
  minAreaUnits = MIN_AREA_UNITS,
  cleanDistanceUnits = CLEAN_DISTANCE
): PolygonRegion[] {
  const nested: NestedRegion[] = [];
  collectPolyNodes(tree, 0, nested, undefined, minAreaUnits, cleanDistanceUnits);
  return nested.map(({ outer, holes }) => ({ outer, holes }));
}

export function polyTreeToNestedRegions(
  tree: ClipperLib.PolyTree,
  minAreaUnits = MIN_AREA_UNITS,
  cleanDistanceUnits = CLEAN_DISTANCE
): NestedRegion[] {
  const nested: NestedRegion[] = [];
  collectPolyNodes(tree, 0, nested, undefined, minAreaUnits, cleanDistanceUnits);
  return nested;
}

export function executeClipper(
  subject: ClipperLib.Paths,
  clip: ClipperLib.Paths,
  clipType: ClipperLib.ClipType,
  fillType: ClipperLib.PolyFillType = ClipperLib.PolyFillType.pftNonZero,
  minAreaUnits = MIN_AREA_UNITS,
  cleanDistanceUnits = CLEAN_DISTANCE
): PolygonRegion[] {
  if (subject.length === 0 && clipType !== ClipperLib.ClipType.ctUnion) {
    return [];
  }
  if (subject.length === 0 && clip.length === 0) {
    return [];
  }
  const c = new ClipperLib.Clipper();
  if (subject.length > 0) {
    c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  }
  if (clip.length > 0) {
    c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  }
  const tree = new ClipperLib.PolyTree();
  c.Execute(clipType, tree, fillType, fillType);
  return polyTreeToRegions(tree, minAreaUnits, cleanDistanceUnits);
}

export function unionRegions(regions: PolygonRegion[]): PolygonRegion[] {
  const paths = regionsToClipperPaths(regions);
  if (paths.length === 0) return [];
  return executeClipper(paths, [], ClipperLib.ClipType.ctUnion, ClipperLib.PolyFillType.pftNonZero);
}

export function diffRegions(
  subject: PolygonRegion[],
  clip: PolygonRegion[],
  minAreaMm2 = 0.01,
  cleanDistanceMm = 0.004
): PolygonRegion[] {
  const subjPaths = regionsToClipperPaths(subject);
  if (subjPaths.length === 0) return [];
  const minAreaUnits = minAreaMm2 * CLIPPER_SCALE * CLIPPER_SCALE;
  const cleanUnits = cleanDistanceMm * CLIPPER_SCALE;
  const clipPaths = regionsToClipperPaths(clip);
  if (clipPaths.length === 0) {
    return executeClipper(
      subjPaths,
      [],
      ClipperLib.ClipType.ctUnion,
      ClipperLib.PolyFillType.pftNonZero,
      minAreaUnits,
      cleanUnits
    );
  }
  return executeClipper(
    subjPaths,
    clipPaths,
    ClipperLib.ClipType.ctDifference,
    ClipperLib.PolyFillType.pftNonZero,
    minAreaUnits,
    cleanUnits
  );
}

export function intersectRegions(
  subject: PolygonRegion[],
  clip: PolygonRegion[]
): PolygonRegion[] {
  const subjPaths = regionsToClipperPaths(subject);
  const clipPaths = regionsToClipperPaths(clip);
  if (subjPaths.length === 0 || clipPaths.length === 0) return [];
  return executeClipper(
    subjPaths,
    clipPaths,
    ClipperLib.ClipType.ctIntersection,
    ClipperLib.PolyFillType.pftNonZero
  );
}

export function offsetRegions(
  regions: PolygonRegion[],
  deltaMm: number,
  joinStyle: JoinStyle = 'round'
): PolygonRegion[] {
  const paths = regionsToClipperPaths(regions);
  if (paths.length === 0) return [];
  if (Math.abs(deltaMm) < 1e-5) {
    return unionRegions(regions);
  }
  const co = new ClipperLib.ClipperOffset(2.5, 0.04 * CLIPPER_SCALE);
  co.AddPaths(paths, toJoinType(joinStyle), ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, deltaMm * CLIPPER_SCALE);
  return polyTreeToRegions(tree);
}

/**
 * Takes raw closed contours (from Font, SVG, or Image) and resolves them into
 * clean non-overlapping PolygonRegions, scaled to `targetHeightMm` and centered at (0, 0).
 */
export function normalizeInputContours(
  contours: Point2D[][],
  targetHeightMm: number,
  fillRule: 'evenodd' | 'nonzero' = 'nonzero'
): PolygonRegion[] {
  const validContours = contours.filter((c) => c.length >= 3);
  if (validContours.length === 0) return [];

  // Compute raw bounds
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of validContours) {
    for (const p of c) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  const rawW = maxX - minX;
  const rawH = maxY - minY;
  const denom = rawH > 1e-6 ? rawH : rawW > 1e-6 ? rawW : 1;
  const scale = targetHeightMm / denom;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const scaledPaths: ClipperLib.Paths = validContours.map((c) =>
    c.map((p) => ({
      X: Math.round((p.x - cx) * scale * CLIPPER_SCALE),
      Y: Math.round((p.y - cy) * scale * CLIPPER_SCALE),
    }))
  );

  const c = new ClipperLib.Clipper();
  c.AddPaths(scaledPaths, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  const pft =
    fillRule === 'evenodd'
      ? ClipperLib.PolyFillType.pftEvenOdd
      : ClipperLib.PolyFillType.pftNonZero;
  c.Execute(ClipperLib.ClipType.ctUnion, tree, pft, pft);
  return polyTreeToRegions(tree);
}

export function getRegionsBounds(regions: PolygonRegion[]): {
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
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

function makeCirclePolygon(cx: number, cy: number, radius: number, segments = 24): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return pts;
}

/**
 * Finds a safe interior point inside the largest cavity polygon (for LED cable hole placement).
 */
function findInteriorPoint(regions: PolygonRegion[]): Point2D | null {
  let bestRegion: PolygonRegion | null = null;
  let bestArea = 0;
  for (const r of regions) {
    const a = Math.abs(polygonArea2D(r.outer));
    if (a > bestArea) {
      bestArea = a;
      bestRegion = r;
    }
  }
  if (!bestRegion) return null;

  // Scanline midpoint at vertical center (and a few offsets) to guarantee it sits inside outer & outside holes
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of bestRegion.outer) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const candidateYs = [0.5, 0.35, 0.65, 0.25, 0.75].map((t) => minY + (maxY - minY) * t);
  const allLoops = [bestRegion.outer, ...bestRegion.holes];

  let bestSpanCenter: Point2D | null = null;
  let bestSpanWidth = 0;

  for (const y of candidateYs) {
    const xs: number[] = [];
    for (const loop of allLoops) {
      for (let i = 0, n = loop.length; i < n; i++) {
        const p1 = loop[i];
        const p2 = loop[(i + 1) % n];
        if ((p1.y <= y && p2.y > y) || (p2.y <= y && p1.y > y)) {
          const t = (y - p1.y) / (p2.y - p1.y);
          xs.push(p1.x + t * (p2.x - p1.x));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const span = xs[i + 1] - xs[i];
      if (span > bestSpanWidth) {
        bestSpanWidth = span;
        bestSpanCenter = { x: (xs[i] + xs[i + 1]) * 0.5, y };
      }
    }
  }

  return bestSpanCenter;
}

export interface SlabLayer {
  zBottom: number;
  zTop: number;
  regions: PolygonRegion[];
}

export interface ComputedSignSlabs {
  bodySlabs: SlabLayer[];
  coverSlabs: SlabLayer[];
  debug: SignGeometryDebug;
  warnings: string[];
}

export interface SignSlabOptions {
  fillMode?: ImageFillMode;
  inkBoldMm?: number;
  lang?: 'de' | 'en';
}

function regionsArea(regions: PolygonRegion[]): number {
  let sum = 0;
  for (const r of regions) {
    sum += Math.abs(polygonArea2D(r.outer));
    for (const h of r.holes) {
      sum -= Math.abs(polygonArea2D(h));
    }
  }
  return Math.max(0, sum);
}

/**
 * Computes 2D slab offsets for the two-part LED housing + snap-fit diffuser cover:
 * - Outer wall: +outerWallMm (8.0 mm) extruded 0 .. totalHeightMm (50 mm)
 * - Hole wall: +holeWallMm (1.2 mm into solid from hole) extruded 0 .. totalHeightMm (50 mm)
 * - Bottom base: 0 .. baseThicknessMm (1.0 mm)
 * - Inner shelf/ledge: shelfWidthMm (1.2 mm inward from wall cavity) extruded 0 .. ledgeHeightMm (30 mm)
 * - Cover diffuser plate: inset by toleranceMm (0.3 mm), thickness coverPlateMm (0.4 mm)
 * - Cover side rim: from shelf inner edge to tolerance inset, height (totalHeightMm - ledgeHeightMm = 20 mm)
 */
export function computeSignSlabs(
  inputRegions: PolygonRegion[],
  params: SignParams,
  options: SignSlabOptions = {}
): ComputedSignSlabs {
  const warnings: string[] = [];
  const isDE = (options.lang ?? 'de') === 'de';
  const fillMode: ImageFillMode = options.fillMode ?? 'cutout';
  const inkBoldMm = Math.max(0, options.inkBoldMm ?? 0);

  // Re-run through Clipper PolyTree so we know depth (0 vs >=2 islands inside holes)
  const rawPaths = regionsToClipperPaths(inputRegions);
  const c = new ClipperLib.Clipper();
  c.AddPaths(rawPaths, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  const nestedInputs = polyTreeToNestedRegions(tree);

  if (nestedInputs.length === 0) {
    warnings.push(
      isDE
        ? 'Keine gültigen geschlossenen Konturen gefunden.'
        : 'No valid closed contours found.'
    );
    return {
      bodySlabs: [],
      coverSlabs: [],
      debug: {
        inputRegions: [],
        bodyOuterRegions: [],
        bodyWallRegions: [],
        bodyShelfRegions: [],
        coverPlateRegions: [],
        coverRimRegions: [],
      },
      warnings,
    };
  }

  // Clamp/validate height parameters
  const baseH = Math.max(0.4, params.baseThicknessMm);
  const totalH = Math.max(baseH + 4, params.totalHeightMm);
  const ledgeH = Math.min(totalH - 1.0, Math.max(baseH + 0.5, params.ledgeHeightMm));
  const coverWallH = totalH - ledgeH;
  const coverPlateH = Math.min(coverWallH - 0.2, Math.max(0.2, params.coverPlateMm));

  if (params.ledgeHeightMm !== ledgeH || params.totalHeightMm !== totalH) {
    warnings.push(
      isDE
        ? 'Höhenparameter wurden automatisch angepasst, damit Boden, Rahmen und Deckel zusammenpassen.'
        : 'Height parameters were automatically adjusted so the base, frame, and cover fit together.'
    );
  }

  let mergedBodyBase: PolygonRegion[];
  let mergedBodyWalls: PolygonRegion[];
  let mergedBodySlab1: PolygonRegion[];
  let mergedBodyShelf: PolygonRegion[];
  let mergedCoverPlate: PolygonRegion[];
  let mergedCoverRim: PolygonRegion[];
  let bodyFootprint: PolygonRegion[];
  let mergedShelfInner: PolygonRegion[];

  if (fillMode === 'filledLightbox' || fillMode === 'solidSilhouette') {
    const outerSilhouette = unionRegions(
      nestedInputs.filter((n) => n.depth === 0).map((n) => ({ outer: n.outer, holes: [] }))
    );
    const O_expanded = offsetRegions(outerSilhouette, params.outerWallMm, params.joinType);
    bodyFootprint = O_expanded;

    let whiteZones: PolygonRegion[] = [];
    if (fillMode === 'filledLightbox') {
      const cleanInput = nestedInputs.map(({ outer, holes }) => ({ outer, holes }));
      const inkRegions =
        inkBoldMm > 0.02
          ? intersectRegions(
              offsetRegions(cleanInput, inkBoldMm * 0.5, params.joinType),
              outerSilhouette
            )
          : cleanInput;
      whiteZones = diffRegions(outerSilhouette, inkRegions);
    }

    const outerArea = regionsArea(outerSilhouette);
    const whiteArea = regionsArea(whiteZones);

    if (fillMode === 'solidSilhouette' || whiteArea < outerArea * 0.03) {
      // Single solid filled silhouette (no interior ink dividers)
      mergedBodyBase = O_expanded;
      mergedBodyWalls = diffRegions(O_expanded, outerSilhouette);
      const shelfInner = offsetRegions(outerSilhouette, -params.shelfWidthMm, params.joinType);
      mergedShelfInner = shelfInner;
      mergedBodySlab1 = diffRegions(O_expanded, shelfInner);
      mergedBodyShelf = diffRegions(outerSilhouette, shelfInner);
      mergedCoverPlate = offsetRegions(outerSilhouette, -params.toleranceMm, params.joinType);
      mergedCoverRim = diffRegions(mergedCoverPlate, shelfInner);
    } else {
      // Filled base across whole outer silhouette, interior ink lines as 50mm walls,
      // and illuminated covers filling all interior white regions!
      mergedBodyBase = O_expanded;
      mergedBodyWalls = diffRegions(O_expanded, whiteZones);
      const shelfInner = offsetRegions(whiteZones, -params.shelfWidthMm, params.joinType);
      mergedShelfInner = shelfInner;
      mergedBodySlab1 = diffRegions(O_expanded, shelfInner);
      mergedBodyShelf = diffRegions(whiteZones, shelfInner);
      mergedCoverPlate = offsetRegions(whiteZones, -params.toleranceMm, params.joinType);
      mergedCoverRim = diffRegions(mergedCoverPlate, shelfInner);
    }
  } else {
    const allBodyBase: PolygonRegion[] = [];
    const allBodyFootprints: PolygonRegion[] = [];
    const allWallCavities: PolygonRegion[] = [];
    const allShelfInners: PolygonRegion[] = [];
    const allCoverPlate: PolygonRegion[] = [];

    for (const item of nestedInputs) {
      const O: PolygonRegion[] = [{ outer: item.outer, holes: [] }];
      const H: PolygonRegion[] = item.holes.map((h) => ({ outer: h, holes: [] }));

      // For islands nested inside a hole (depth >= 2), keep outer wall within holeWallMm
      // or clamp inside the parent hole with a small clearance so it doesn't close the hole.
      let O_expanded: PolygonRegion[];
      if (item.depth >= 2 && item.parentHole) {
        const parentHolePoly: PolygonRegion[] = [
          {
            outer: fromClipperPath(ensurePathOrientation(toClipperPath(item.parentHole), true)),
            holes: [],
          },
        ];
        const safeParent = offsetRegions(parentHolePoly, -0.6, params.joinType);
        const desired = offsetRegions(O, params.outerWallMm, params.joinType);
        O_expanded = safeParent.length > 0 ? intersectRegions(desired, safeParent) : O;
      } else {
        O_expanded = offsetRegions(O, params.outerWallMm, params.joinType);
      }

      const H_wallOuter =
        H.length > 0 ? offsetRegions(H, params.holeWallMm, params.joinType) : [];

      // Cavity bounded by O on the outside and H + holeWallMm on the inside holes
      const wallCavity = H_wallOuter.length > 0 ? diffRegions(O, H_wallOuter) : O;

      // Body footprint (base): O_expanded minus H (or solid O_expanded in silhouettePlate mode)
      const bodyBase =
        params.bridgeMode === 'silhouettePlate' || H.length === 0
          ? O_expanded
          : diffRegions(O_expanded, H);

      const bodyFootprintWithHoles = H.length > 0 ? diffRegions(O_expanded, H) : O_expanded;
      const shelfInner = offsetRegions(wallCavity, -params.shelfWidthMm, params.joinType);
      const coverPlate = offsetRegions(wallCavity, -params.toleranceMm, params.joinType);

      allBodyBase.push(...bodyBase);
      allBodyFootprints.push(...bodyFootprintWithHoles);
      allWallCavities.push(...wallCavity);
      allShelfInners.push(...shelfInner);
      allCoverPlate.push(...coverPlate);
    }

    mergedBodyBase = unionRegions(allBodyBase);
    const mergedFootprint = unionRegions(allBodyFootprints);
    const mergedWallCavity = unionRegions(allWallCavities);
    mergedShelfInner = unionRegions(allShelfInners);
    bodyFootprint = mergedFootprint;

    mergedBodyWalls = diffRegions(mergedFootprint, mergedWallCavity);
    mergedBodySlab1 = diffRegions(mergedFootprint, mergedShelfInner);
    mergedBodyShelf = diffRegions(mergedWallCavity, mergedShelfInner);
    mergedCoverPlate = unionRegions(allCoverPlate);
    mergedCoverRim = diffRegions(mergedCoverPlate, mergedShelfInner);
  }

  const slab2 = mergedBodyWalls;
  const slab1 = mergedBodySlab1;
  let slab0 =
    params.bridgeMode === 'silhouettePlate'
      ? unionRegions([...mergedBodyBase, ...slab1])
      : mergedBodyBase;

  // Tunnel Z-window strictly between bottom plate and underside of cover ledge (supports compact 20mm frames)
  const zTunnelBottom = Math.max(baseH + 0.4, params.chamberTunnelBottomOffsetMm ?? 1.5);
  const desiredTunnelH = Math.max(4.0, params.chamberTunnelHeightMm ?? 12.0);
  const roofMargin = Math.min(1.8, Math.max(1.1, ledgeH * 0.1));
  const zTunnelTop = Math.min(ledgeH - roofMargin, zTunnelBottom + desiredTunnelH);
  const tunnelZValid = zTunnelTop > zTunnelBottom + 2.5;
  const tunnelMidZ = (zTunnelBottom + zTunnelTop) * 0.5;

  const allTunnels: PolygonRegion[] = [];
  const channelDebug: PolygonRegion[] = [];
  let chamberStats: ChamberTunnelStats | undefined;
  let firstChannelLandmark: { x: number; y: number; z: number } | undefined;

  const tunnelPlacement = params.chamberTunnelPlacement ?? 'ring';
  if ((params.interChamberTunnels ?? true) && (mergedShelfInner.length > 1 || tunnelPlacement === 'ring')) {
    if (!tunnelZValid) {
      warnings.push(
        isDE
          ? `LED-Raum (${ledgeH} mm) ist für den automatischen LED-Tunnel (${desiredTunnelH} mm ab ${zTunnelBottom} mm) zu niedrig — bitte Rahmenhöhe erhöhen oder Deckel-Tiefe verringern.`
          : `LED interior height (${ledgeH} mm) is too low for the automatic LED tunnel (${desiredTunnelH} mm from ${zTunnelBottom} mm) — please increase Frame Depth or reduce Cover Depth.`
      );
    } else {
      const tunnelRes =
        tunnelPlacement === 'ring'
          ? computePerimeterRaceway(bodyFootprint, slab1, mergedShelfInner, {
              outerWallMm: params.outerWallMm,
              holeWallMm: params.holeWallMm,
              shelfWidthMm: params.shelfWidthMm,
              racewayWidthMm: params.chamberTunnelWidthMm ?? 10.0,
              minChamberWidthMm: params.chamberMinWidthMm ?? 10.0,
            })
          : computeInterChamberTunnels(bodyFootprint, mergedShelfInner, {
              outerWallMm: params.outerWallMm,
              holeWallMm: params.holeWallMm,
              tunnelWidthMm: params.chamberTunnelWidthMm ?? 10.0,
              minChamberWidthMm: params.chamberMinWidthMm ?? 10.0,
              placement: tunnelPlacement,
            });
      allTunnels.push(...tunnelRes.tunnelRegions);
      channelDebug.push(...(tunnelRes.debugRegions ?? tunnelRes.tunnelRegions));
      chamberStats = tunnelRes.stats;
      if (tunnelRes.tunnelCenters.length > 0) {
        firstChannelLandmark = {
          x: tunnelRes.tunnelCenters[0].x,
          y: tunnelRes.tunnelCenters[0].y,
          z: tunnelMidZ,
        };
      }
      if (tunnelRes.stats.skippedNarrowChambers > 0) {
        warnings.push(
          isDE
            ? `${tunnelRes.stats.skippedNarrowChambers} schmale ${tunnelRes.stats.skippedNarrowChambers === 1 ? 'Kammer' : 'Kammern'} (< ${params.chamberMinWidthMm ?? 10} mm) ${tunnelRes.stats.skippedNarrowChambers === 1 ? 'wurde' : 'wurden'} für LED-Tunnel übersprungen.`
            : `${tunnelRes.stats.skippedNarrowChambers} narrow ${tunnelRes.stats.skippedNarrowChambers === 1 ? 'chamber' : 'chambers'} (< ${params.chamberMinWidthMm ?? 10} mm) skipped for LED tunnels.`
        );
      }
    }
  } else if (mergedShelfInner.length === 1) {
    chamberStats = {
      totalChambers: 1,
      eligibleChambers: 1,
      connectedChambers: 1,
      skippedNarrowChambers: 0,
      tunnelCount: 0,
    };
  }

  if (tunnelZValid && params.customTunnels && params.customTunnels.length > 0 && mergedShelfInner.length > 1) {
    for (const ct of params.customTunnels) {
      const customPoly = computeCustomWallTunnel(
        bodyFootprint,
        mergedShelfInner,
        { x: ct.x, y: ct.y },
        ct.widthMm,
        params.outerWallMm,
        params.holeWallMm
      );
      if (customPoly.length > 0) {
        allTunnels.push(...customPoly);
        channelDebug.push(...customPoly);
        if (!firstChannelLandmark) {
          firstChannelLandmark = { x: ct.x, y: ct.y, z: tunnelMidZ };
        }
      }
    }
  }

  let cableEntryLandmark: SignLandmarks['cableEntry'] | undefined;
  const effectiveCableMode =
    params.cableEntryMode && params.cableEntryMode !== 'none'
      ? params.cableEntryMode
      : params.ledHoleEnabled
        ? 'autoBack'
        : 'none';

  if (effectiveCableMode === 'custom' && params.customCableExit) {
    const cut = computeCustomCableExitCut(
      bodyFootprint,
      mergedShelfInner,
      slab0,
      params.customCableExit
    );
    if (cut.backHolePoly.length > 0) {
      slab0 = diffRegions(slab0, cut.backHolePoly);
      channelDebug.push(...cut.backHolePoly);
      cableEntryLandmark = cut.landmark;
    } else if (cut.sideSlotPoly.length > 0) {
      if (zTunnelTop > zTunnelBottom + 0.4) {
        allTunnels.push(...cut.sideSlotPoly);
        channelDebug.push(...cut.sideSlotPoly);
        cableEntryLandmark = { ...cut.landmark, z: tunnelMidZ };
      } else {
        warnings.push(
          isDE
            ? 'Der verfügbare LED-Raum ist zu niedrig für einen seitlichen Kabelausschnitt — bitte Rahmenhöhe erhöhen oder Deckel-Tiefe verringern.'
            : 'Available LED height is too low for a side cable slot — please increase Frame Depth or reduce Cover Depth.'
        );
      }
    }
  } else if (
    effectiveCableMode === 'autoBack' &&
    params.ledHoleDiameterMm >= 1.5
  ) {
    const cavityUnion = diffRegions(slab0, slab1);
    const pt = findInteriorPoint(cavityUnion.length > 0 ? cavityUnion : slab0);
    if (pt) {
      const holePoly: PolygonRegion[] = [
        { outer: makeCirclePolygon(pt.x, pt.y, params.ledHoleDiameterMm * 0.5, 24), holes: [] },
      ];
      slab0 = diffRegions(slab0, holePoly);
      channelDebug.push(...holePoly);
      cableEntryLandmark = { x: pt.x, y: pt.y, z: 0, side: 'back' };
    }
  }

  const coverSlab0 = mergedCoverPlate;
  const coverSlab1 = mergedCoverRim;

  if (mergedCoverPlate.length === 0) {
    warnings.push(
      isDE
        ? 'Die Kontur ist stellenweise zu schmal für den aktuellen Wand-/Toleranzabstand — keine Abdeckung erzeugt. Verringere ggf. die Stufenbreite oder Toleranz, oder erhöhe die Modellhöhe.'
        : 'The contour is too narrow in places for the current wall/clearance settings — no cover generated. Try reducing shelf width or clearance, or increasing the model height.'
    );
  } else if (mergedCoverPlate.length < nestedInputs.length) {
    warnings.push(
      isDE
        ? 'Einzelne sehr dünne Bereiche waren schmaler als die Toleranz + Wandstärke und wurden in der Abdeckung übersprungen.'
        : 'Some very thin areas were narrower than wall thickness + clearance and were skipped in the cover.'
    );
  }

  const coverZOffset = params.coverPrintFlat ? 0 : ledgeH;

  const landmarks: SignLandmarks | undefined =
    cableEntryLandmark || firstChannelLandmark
      ? {
          ...(cableEntryLandmark ? { cableEntry: cableEntryLandmark } : {}),
          ...(firstChannelLandmark ? { firstChannel: firstChannelLandmark } : {}),
        }
      : undefined;

  const debug: SignGeometryDebug = {
    inputRegions: nestedInputs.map(({ outer, holes }) => ({ outer, holes })),
    bodyOuterRegions: slab0,
    bodyWallRegions: slab2,
    bodyShelfRegions: mergedBodyShelf,
    coverPlateRegions: coverSlab0,
    coverRimRegions: coverSlab1,
    ...(channelDebug.length > 0 ? { channelRegions: channelDebug } : {}),
    ...(chamberStats ? { chamberStats } : {}),
    ...(landmarks ? { landmarks } : {}),
  };

  const bodySlabs: SlabLayer[] = [{ zBottom: 0, zTop: baseH, regions: slab0 }];
  if (allTunnels.length > 0 && zTunnelTop > zTunnelBottom + 0.4) {
    const pruneMicroRegions = (regions: PolygonRegion[], minAreaMm2 = 0.15): PolygonRegion[] => {
      const kept: PolygonRegion[] = [];
      for (const r of regions) {
        if (Math.abs(polygonArea2D(r.outer)) < minAreaMm2) continue;
        kept.push({
          outer: r.outer,
          holes: r.holes.filter((h) => Math.abs(polygonArea2D(h)) >= minAreaMm2),
        });
      }
      return kept;
    };

    const mergedTunnels = unionRegions(allTunnels);
    const slab1WithTunnels = pruneMicroRegions(diffRegions(slab1, mergedTunnels), 0.15);
    if (zTunnelBottom > baseH + 0.05) {
      bodySlabs.push({ zBottom: baseH, zTop: zTunnelBottom, regions: slab1 });
    }
    bodySlabs.push({
      zBottom: Math.max(baseH, zTunnelBottom),
      zTop: zTunnelTop,
      regions: slab1WithTunnels,
    });

    // Silky-smooth ~37.2-deg corbel growth (0.19 mm per 0.25 mm step < half a 0.4 mm nozzle width)
    const roofCeilingZ = ledgeH - 0.8;
    const availRoofH = roofCeilingZ - zTunnelTop;
    let cursorZ = zTunnelTop;
    if (availRoofH >= 0.25) {
      const stepH = 0.25;
      const stepOutgrow = 0.19; // atan(0.19 / 0.25) ~ 37.2 deg; prime 19 avoids 0.000 mm corner kisses
      const maxSteps = Math.min(96, Math.floor(availRoofH / stepH));
      const slab1Area = regionsArea(slab1);
      let currentSlab = slab1WithTunnels;
      let prevRemArea = Math.max(0, slab1Area - regionsArea(currentSlab));

      for (let step = 1; step <= maxSteps && prevRemArea >= 0.35; step++) {
        const expanded = offsetRegions(currentSlab, stepOutgrow, 'square');
        const nextSlab = pruneMicroRegions(intersectRegions(slab1, expanded), 0.15);
        if (nextSlab.length === 0) break;
        const remArea = Math.max(0, slab1Area - regionsArea(nextSlab));
        if (remArea < 0.35) {
          break;
        }
        if (remArea >= prevRemArea - 0.03) {
          // Stop if only unreachable/unanchored islands remain
          break;
        }
        bodySlabs.push({
          zBottom: cursorZ,
          zTop: cursorZ + stepH,
          regions: nextSlab,
        });
        currentSlab = nextSlab;
        prevRemArea = remArea;
        cursorZ += stepH;
      }
    }

    bodySlabs.push({ zBottom: cursorZ, zTop: ledgeH, regions: slab1 });
  } else {
    bodySlabs.push({ zBottom: baseH, zTop: ledgeH, regions: slab1 });
  }
  bodySlabs.push({ zBottom: ledgeH, zTop: totalH, regions: slab2 });

  return {
    bodySlabs,
    coverSlabs: [
      { zBottom: coverZOffset, zTop: coverZOffset + coverPlateH, regions: coverSlab0 },
      { zBottom: coverZOffset + coverPlateH, zTop: coverZOffset + coverWallH, regions: coverSlab1 },
    ],
    debug,
    warnings,
  };
}
