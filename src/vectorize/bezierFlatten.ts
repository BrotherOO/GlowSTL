import type { Point2D } from '../types';

/**
 * Adaptively flattens a quadratic Bezier curve (p0 -> p1 -> p2) into line segments.
 */
export function flattenQuadratic(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  tolerance = 0.25,
  depth = 0,
  out: Point2D[] = []
): Point2D[] {
  const dx = p2.x - p0.x;
  const dy = p2.y - p0.y;
  const len = Math.hypot(dx, dy);
  let dist = 0;
  if (len > 1e-6) {
    dist = Math.abs((p1.x - p0.x) * dy - (p1.y - p0.y) * dx) / len;
  } else {
    dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  }

  if (dist <= tolerance || depth >= 10) {
    out.push(p2);
    return out;
  }

  const p01 = { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
  const p12 = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
  const p012 = { x: (p01.x + p12.x) * 0.5, y: (p01.y + p12.y) * 0.5 };

  flattenQuadratic(p0, p01, p012, tolerance, depth + 1, out);
  flattenQuadratic(p012, p12, p2, tolerance, depth + 1, out);
  return out;
}

/**
 * Adaptively flattens a cubic Bezier curve (p0 -> p1 -> p2 -> p3) into line segments.
 */
export function flattenCubic(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  tolerance = 0.25,
  depth = 0,
  out: Point2D[] = []
): Point2D[] {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const len = Math.hypot(dx, dy);

  let d1 = 0;
  let d2 = 0;
  if (len > 1e-6) {
    d1 = Math.abs((p1.x - p0.x) * dy - (p1.y - p0.y) * dx) / len;
    d2 = Math.abs((p2.x - p0.x) * dy - (p2.y - p0.y) * dx) / len;
  } else {
    d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    d2 = Math.hypot(p2.x - p0.x, p2.y - p0.y);
  }

  if (Math.max(d1, d2) <= tolerance || depth >= 10) {
    out.push(p3);
    return out;
  }

  const p01 = { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
  const p12 = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
  const p23 = { x: (p2.x + p3.x) * 0.5, y: (p2.y + p3.y) * 0.5 };
  const p012 = { x: (p01.x + p12.x) * 0.5, y: (p01.y + p12.y) * 0.5 };
  const p123 = { x: (p12.x + p23.x) * 0.5, y: (p12.y + p23.y) * 0.5 };
  const p0123 = { x: (p012.x + p123.x) * 0.5, y: (p012.y + p123.y) * 0.5 };

  flattenCubic(p0, p01, p012, p0123, tolerance, depth + 1, out);
  flattenCubic(p0123, p123, p23, p3, tolerance, depth + 1, out);
  return out;
}

/**
 * Converts an SVG elliptical arc command into polygonal points (excluding start point).
 * Implements the W3C SVG F.6.5 / F.6.6 endpoint-to-center parameterization.
 */
export function flattenSvgArc(
  p0: Point2D,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: boolean,
  sweepFlag: boolean,
  p1: Point2D,
  segmentsPerQuarter = 12
): Point2D[] {
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-6) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6) return [p1];

  const phi = (xAxisRotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (p0.x - p1.x) * 0.5;
  const dy2 = (p0.y - p1.y) * 0.5;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;

  // Ensure radii are large enough
  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1pSq - ry2 * x1pSq);
  const den = rx2 * y1pSq + ry2 * x1pSq;
  const factor = den > 1e-12 ? Math.sqrt(num / den) : 0;
  const sign = largeArcFlag === sweepFlag ? -1 : 1;

  const cxp = sign * factor * ((rx * y1p) / ry);
  const cyp = sign * factor * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) * 0.5;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) * 0.5;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = len > 1e-12 ? Math.max(-1, Math.min(1, dot / len)) : 1;
    const ang = Math.acos(ratio);
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vecAngle(1, 0, ux, uy);
  let dTheta = vecAngle(ux, uy, vx, vy);

  if (!sweepFlag && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweepFlag && dTheta < 0) dTheta += Math.PI * 2;

  const steps = Math.max(4, Math.ceil((Math.abs(dTheta) / (Math.PI * 0.5)) * segmentsPerQuarter));
  const out: Point2D[] = [];

  for (let i = 1; i <= steps; i++) {
    const t = theta1 + (dTheta * i) / steps;
    const xEllipse = rx * Math.cos(t);
    const yEllipse = ry * Math.sin(t);
    out.push({
      x: cosPhi * xEllipse - sinPhi * yEllipse + cx,
      y: sinPhi * xEllipse + cosPhi * yEllipse + cy,
    });
  }
  return out;
}
