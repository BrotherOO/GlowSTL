import ClipperLib from 'clipper-lib';
import { CLIPPER_SCALE, fromClipperPath, toClipperPath } from '../geometry/clipperOps';
import type { Point2D } from '../types';
import { flattenCubic, flattenQuadratic, flattenSvgArc } from './bezierFlatten';

type Mat2D = [number, number, number, number, number, number]; // [a, b, c, d, e, f]

const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat2D, p: Point2D): Point2D {
  return {
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
  };
}

function parseTransform(attr: string | null): Mat2D {
  if (!attr) return IDENTITY;
  let mat: Mat2D = IDENTITY;
  const regex = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attr)) !== null) {
    const fn = match[1].toLowerCase();
    const args = match[2]
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);

    let m: Mat2D = IDENTITY;
    if (fn === 'matrix' && args.length >= 6) {
      m = [args[0], args[1], args[2], args[3], args[4], args[5]];
    } else if (fn === 'translate') {
      m = [1, 0, 0, 1, args[0] || 0, args[1] || 0];
    } else if (fn === 'scale') {
      const sx = args[0] ?? 1;
      const sy = args[1] ?? sx;
      m = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate') {
      const a = ((args[0] || 0) * Math.PI) / 180;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      if (args.length >= 3) {
        const cx = args[1] || 0;
        const cy = args[2] || 0;
        m = mulMat(
          mulMat([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]),
          [1, 0, 0, 1, -cx, -cy]
        );
      } else {
        m = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx') {
      m = [1, 0, Math.tan(((args[0] || 0) * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy') {
      m = [1, Math.tan(((args[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
    }
    mat = mulMat(mat, m);
  }
  return mat;
}

/**
 * Parses an SVG `d` path string into subpaths (with closed flag).
 */
function parseSvgPathData(
  d: string,
  curveTol: number
): { points: Point2D[]; closed: boolean }[] {
  const subpaths: { points: Point2D[]; closed: boolean }[] = [];
  let current: Point2D[] = [];
  let cursor: Point2D = { x: 0, y: 0 };
  let startPt: Point2D = { x: 0, y: 0 };
  let lastCmd = '';
  let lastCtrl: Point2D | null = null;

  let idx = 0;
  const len = d.length;

  const skipSep = () => {
    while (idx < len && (d[idx] === ' ' || d[idx] === '\t' || d[idx] === '\n' || d[idx] === '\r' || d[idx] === ',')) {
      idx++;
    }
  };

  const hasMoreNumbers = () => {
    skipSep();
    if (idx >= len) return false;
    const ch = d[idx];
    return (ch >= '0' && ch <= '9') || ch === '+' || ch === '-' || ch === '.';
  };

  const readNumber = (): number => {
    skipSep();
    const start = idx;
    if (d[idx] === '+' || d[idx] === '-') idx++;
    let hasDot = false;
    while (idx < len) {
      const ch = d[idx];
      if (ch >= '0' && ch <= '9') {
        idx++;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        idx++;
      } else if ((ch === 'e' || ch === 'E') && idx > start) {
        idx++;
        if (d[idx] === '+' || d[idx] === '-') idx++;
      } else {
        break;
      }
    }
    const val = parseFloat(d.slice(start, idx));
    return Number.isFinite(val) ? val : 0;
  };

  const readFlag = (): boolean => {
    skipSep();
    if (idx >= len) return false;
    const ch = d[idx++];
    return ch === '1';
  };

  const flush = (closed: boolean) => {
    if (current.length >= 2) {
      subpaths.push({ points: current, closed });
    }
    current = [];
  };

  while (idx < len) {
    skipSep();
    if (idx >= len) break;

    const ch = d[idx];
    let cmd = lastCmd;
    if (/[a-zA-Z]/.test(ch)) {
      cmd = ch;
      idx++;
    } else if (!cmd) {
      idx++;
      continue;
    }

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'Z') {
      flush(true);
      cursor = { ...startPt };
      lastCtrl = null;
      lastCmd = cmd;
      continue;
    }

    if (!hasMoreNumbers()) {
      lastCmd = cmd;
      continue;
    }

    let firstIteration = true;
    while (hasMoreNumbers()) {
      let activeCmd = upper;
      if (!firstIteration && upper === 'M') {
        // Subsequent coordinate pairs after M/m are treated as L/l per SVG spec
        activeCmd = 'L';
      }
      firstIteration = false;

      if (activeCmd === 'M') {
        flush(false);
        const x = readNumber() + (isRel ? cursor.x : 0);
        const y = readNumber() + (isRel ? cursor.y : 0);
        cursor = { x, y };
        startPt = { x, y };
        current.push({ x, y });
        lastCtrl = null;
      } else if (activeCmd === 'L') {
        const x = readNumber() + (isRel ? cursor.x : 0);
        const y = readNumber() + (isRel ? cursor.y : 0);
        cursor = { x, y };
        current.push({ x, y });
        lastCtrl = null;
      } else if (activeCmd === 'H') {
        const x = readNumber() + (isRel ? cursor.x : 0);
        cursor = { x, y: cursor.y };
        current.push({ ...cursor });
        lastCtrl = null;
      } else if (activeCmd === 'V') {
        const y = readNumber() + (isRel ? cursor.y : 0);
        cursor = { x: cursor.x, y };
        current.push({ ...cursor });
        lastCtrl = null;
      } else if (activeCmd === 'C') {
        const x1 = readNumber() + (isRel ? cursor.x : 0);
        const y1 = readNumber() + (isRel ? cursor.y : 0);
        const x2 = readNumber() + (isRel ? cursor.x : 0);
        const y2 = readNumber() + (isRel ? cursor.y : 0);
        const x = readNumber() + (isRel ? cursor.x : 0);
        const y = readNumber() + (isRel ? cursor.y : 0);
        const p1 = { x: x1, y: y1 };
        const p2 = { x: x2, y: y2 };
        const p3 = { x, y };
        flattenCubic(cursor, p1, p2, p3, curveTol, 0, current);
        cursor = p3;
        lastCtrl = p2;
      } else if (activeCmd === 'S') {
        const p1: Point2D =
          lastCtrl && (lastCmd === 'C' || lastCmd === 'c' || lastCmd === 'S' || lastCmd === 's')
            ? { x: 2 * cursor.x - lastCtrl.x, y: 2 * cursor.y - lastCtrl.y }
            : { ...cursor };
        const x2 = readNumber() + (isRel ? cursor.x : 0);
        const y2 = readNumber() + (isRel ? cursor.y : 0);
        const x = readNumber() + (isRel ? cursor.x : 0);
        const y = readNumber() + (isRel ? cursor.y : 0);
        const p2 = { x: x2, y: y2 };
        const p3 = { x, y };
        flattenCubic(cursor, p1, p2, p3, curveTol, 0, current);
        cursor = p3;
        lastCtrl = p2;
      } else if (activeCmd === 'Q') {
        const x1 = readNumber() + (isRel ? cursor.x : 0);
        const y1 = readNumber() + (isRel ? cursor.y : 0);
        const x = readNumber() + (isRel ? cursor.x : 0);
        const y = readNumber() + (isRel ? cursor.y : 0);
        const p1 = { x: x1, y: y1 };
        const p2 = { x, y };
        flattenQuadratic(cursor, p1, p2, curveTol, 0, current);
        cursor = p2;
        lastCtrl = p1;
      } else if (activeCmd === 'T') {
        const p1: Point2D =
          lastCtrl && (lastCmd === 'Q' || lastCmd === 'q' || lastCmd === 'T' || lastCmd === 't')
            ? { x: 2 * cursor.x - lastCtrl.x, y: 2 * cursor.y - lastCtrl.y }
            : { ...cursor };
        const x = readNumber() + (isRel ? cursor.x : 0);
        const y = readNumber() + (isRel ? cursor.y : 0);
        const p2 = { x, y };
        flattenQuadratic(cursor, p1, p2, curveTol, 0, current);
        cursor = p2;
        lastCtrl = p1;
      } else if (activeCmd === 'A') {
        const rx = readNumber();
        const ry = readNumber();
        const rot = readNumber();
        const largeArc = readFlag();
        const sweep = readFlag();
        const x = readNumber() + (isRel ? cursor.x : 0);
        const y = readNumber() + (isRel ? cursor.y : 0);
        const endPt = { x, y };
        const arcPts = flattenSvgArc(cursor, rx, ry, rot, largeArc, sweep, endPt);
        current.push(...arcPts);
        cursor = endPt;
        lastCtrl = null;
      } else {
        break;
      }

      lastCmd = activeCmd === 'L' && cmd.toUpperCase() === 'M' ? (isRel ? 'l' : 'L') : cmd;
    }
  }

  flush(false);
  return subpaths;
}

function getAttrOrStyle(el: Element, prop: string): string | null {
  const styleAttr = el.getAttribute('style');
  if (styleAttr) {
    const m = styleAttr.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i'));
    if (m) return m[1].trim();
  }
  return el.getAttribute(prop);
}

function strokeOpenPolylineToPolygons(points: Point2D[], strokeWidth: number): Point2D[][] {
  if (points.length < 2) return [];
  const co = new ClipperLib.ClipperOffset(2.5, 0.05 * CLIPPER_SCALE);
  co.AddPath(
    toClipperPath(points),
    ClipperLib.JoinType.jtRound,
    ClipperLib.EndType.etOpenRound
  );
  const sol: ClipperLib.Paths = [];
  co.Execute(sol, (Math.max(0.5, strokeWidth) * 0.5) * CLIPPER_SCALE);
  return sol.map(fromClipperPath).filter((p) => p.length >= 3);
}

/**
 * Parses an SVG string into closed 2D contours in Y-up coordinates.
 */
export function svgToContours(svgText: string, curveSegments = 24): Point2D[][] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error('Ungültige SVG-Datei (XML-Fehler).');
  }

  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg') {
    throw new Error('Keine gültige <svg>-Wurzel gefunden.');
  }

  // Adaptive tolerance based on viewBox size
  let vbSize = 100;
  const vbAttr = root.getAttribute('viewBox');
  if (vbAttr) {
    const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length >= 4 && parts[3] > 0) {
      vbSize = Math.max(parts[2], parts[3]);
    }
  }
  const curveTol = Math.max(0.05, vbSize / (curveSegments * 20));
  const contours: Point2D[][] = [];

  const walk = (el: Element, mat: Mat2D, inheritedFillNone: boolean) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'defs' || tag === 'clippath' || tag === 'mask' || tag === 'style' || tag === 'title' || tag === 'desc') {
      return;
    }

    const display = getAttrOrStyle(el, 'display');
    const visibility = getAttrOrStyle(el, 'visibility');
    if (display === 'none' || visibility === 'hidden') return;

    const localMat = mulMat(mat, parseTransform(el.getAttribute('transform')));
    const fillAttr = getAttrOrStyle(el, 'fill');
    const isFillNone = fillAttr ? fillAttr.toLowerCase() === 'none' : inheritedFillNone;
    const strokeAttr = getAttrOrStyle(el, 'stroke');
    const hasStroke = Boolean(strokeAttr && strokeAttr.toLowerCase() !== 'none');
    const strokeW = parseFloat(getAttrOrStyle(el, 'stroke-width') || '1') || 1;

    const addTransformed = (pts: Point2D[]) => {
      if (pts.length < 3) return;
      contours.push(
        pts.map((p) => {
          const tp = applyMat(localMat, p);
          return { x: tp.x, y: -tp.y }; // Flip Y for 3D Y-up
        })
      );
    };

    if (tag === 'g' || tag === 'svg' || tag === 'a') {
      for (const child of Array.from(el.children)) {
        walk(child, localMat, isFillNone);
      }
      return;
    }

    if (tag === 'path') {
      const d = el.getAttribute('d');
      if (!d) return;
      const subpaths = parseSvgPathData(d, curveTol);
      for (const sp of subpaths) {
        if (!isFillNone && sp.points.length >= 3) {
          addTransformed(sp.points);
        } else if (isFillNone && hasStroke) {
          const transformedPts = sp.points.map((p) => applyMat(localMat, p));
          const closedPts = sp.closed && transformedPts.length > 2
            ? [...transformedPts, transformedPts[0]]
            : transformedPts;
          const stroked = strokeOpenPolylineToPolygons(closedPts, strokeW);
          for (const poly of stroked) {
            contours.push(poly.map((p) => ({ x: p.x, y: -p.y })));
          }
        }
      }
    } else if (tag === 'rect') {
      const x = parseFloat(el.getAttribute('x') || '0') || 0;
      const y = parseFloat(el.getAttribute('y') || '0') || 0;
      const w = parseFloat(el.getAttribute('width') || '0') || 0;
      const h = parseFloat(el.getAttribute('height') || '0') || 0;
      if (w <= 0 || h <= 0 || isFillNone) return;
      const rx = Math.min(w * 0.5, parseFloat(el.getAttribute('rx') || '0') || 0);
      const ry = Math.min(h * 0.5, parseFloat(el.getAttribute('ry') || String(rx)) || rx);
      if (rx > 0 && ry > 0) {
        const pts: Point2D[] = [];
        const segs = Math.max(4, Math.round(curveSegments / 4));
        const corners = [
          { cx: x + w - rx, cy: y + ry, a0: -Math.PI / 2, a1: 0 },
          { cx: x + w - rx, cy: y + h - ry, a0: 0, a1: Math.PI / 2 },
          { cx: x + rx, cy: y + h - ry, a0: Math.PI / 2, a1: Math.PI },
          { cx: x + rx, cy: y + ry, a0: Math.PI, a1: Math.PI * 1.5 },
        ];
        for (const c of corners) {
          for (let i = 0; i <= segs; i++) {
            const a = c.a0 + ((c.a1 - c.a0) * i) / segs;
            pts.push({ x: c.cx + Math.cos(a) * rx, y: c.cy + Math.sin(a) * ry });
          }
        }
        addTransformed(pts);
      } else {
        addTransformed([
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h },
        ]);
      }
    } else if (tag === 'circle') {
      if (isFillNone) return;
      const cx = parseFloat(el.getAttribute('cx') || '0') || 0;
      const cy = parseFloat(el.getAttribute('cy') || '0') || 0;
      const r = parseFloat(el.getAttribute('r') || '0') || 0;
      if (r <= 0) return;
      const pts: Point2D[] = [];
      const n = Math.max(16, curveSegments);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
      addTransformed(pts);
    } else if (tag === 'ellipse') {
      if (isFillNone) return;
      const cx = parseFloat(el.getAttribute('cx') || '0') || 0;
      const cy = parseFloat(el.getAttribute('cy') || '0') || 0;
      const rx = parseFloat(el.getAttribute('rx') || '0') || 0;
      const ry = parseFloat(el.getAttribute('ry') || '0') || 0;
      if (rx <= 0 || ry <= 0) return;
      const pts: Point2D[] = [];
      const n = Math.max(16, curveSegments);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
      }
      addTransformed(pts);
    } else if (tag === 'polygon' || tag === 'polyline') {
      const ptsAttr = el.getAttribute('points');
      if (!ptsAttr) return;
      const nums = ptsAttr.trim().split(/[\s,]+/).filter(Boolean).map(Number);
      const pts: Point2D[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        pts.push({ x: nums[i], y: nums[i + 1] });
      }
      if (tag === 'polygon' && !isFillNone) {
        addTransformed(pts);
      } else if (hasStroke) {
        const transformed = pts.map((p) => applyMat(localMat, p));
        const stroked = strokeOpenPolylineToPolygons(transformed, strokeW);
        for (const poly of stroked) {
          contours.push(poly.map((p) => ({ x: p.x, y: -p.y })));
        }
      }
    } else if (tag === 'line' && hasStroke) {
      const x1 = parseFloat(el.getAttribute('x1') || '0') || 0;
      const y1 = parseFloat(el.getAttribute('y1') || '0') || 0;
      const x2 = parseFloat(el.getAttribute('x2') || '0') || 0;
      const y2 = parseFloat(el.getAttribute('y2') || '0') || 0;
      const p1 = applyMat(localMat, { x: x1, y: y1 });
      const p2 = applyMat(localMat, { x: x2, y: y2 });
      const stroked = strokeOpenPolylineToPolygons([p1, p2], strokeW);
      for (const poly of stroked) {
        contours.push(poly.map((p) => ({ x: p.x, y: -p.y })));
      }
    }
  };

  walk(root, IDENTITY, false);
  return contours;
}
