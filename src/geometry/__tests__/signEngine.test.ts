import fs from 'node:fs';
import path from 'node:path';
import opentype from 'opentype.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_IMAGE_TRACE_CONFIG, DEFAULT_SIGN_PARAMS, type Point2D, type SignParams } from '../../types';
import { textToContours } from '../../vectorize/fontVector';
import { traceFieldToContours } from '../../vectorize/imageVector';
import { SVG_PRESETS } from '../../vectorize/presets';
import { svgToContours } from '../../vectorize/svgVector';
import { computeSignSlabs, normalizeInputContours } from '../clipperOps';
import { buildMeshFromSlabs, checkMeshManifold, exportBinarySTL } from '../mesher';

function makeLetterAContours(): Point2D[][] {
  const outer: Point2D[] = [
    { x: 0, y: 0 },
    { x: 25, y: 0 },
    { x: 35, y: 35 },
    { x: 65, y: 35 },
    { x: 75, y: 0 },
    { x: 100, y: 0 },
    { x: 60, y: 150 },
    { x: 40, y: 150 },
  ];
  const hole: Point2D[] = [
    { x: 50, y: 115 },
    { x: 62, y: 60 },
    { x: 38, y: 60 },
  ];
  return [outer, hole];
}

describe('Parametric 3D LED Sign Geometry Engine', () => {
  it('generates exact dimensions and watertight 2-manifold body & cover meshes for letter A', () => {
    const raw = makeLetterAContours();
    const regions = normalizeInputContours(raw, DEFAULT_SIGN_PARAMS.targetHeightMm, 'nonzero');
    expect(regions.length).toBe(1);
    expect(regions[0].holes.length).toBe(1);

    const slabs = computeSignSlabs(regions, DEFAULT_SIGN_PARAMS);
    expect(slabs.warnings).toEqual([]);

    const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
    const coverMesh = buildMeshFromSlabs(slabs.coverSlabs);

    expect(bodyMesh.bounds.minZ).toBeCloseTo(0, 3);
    expect(bodyMesh.bounds.maxZ).toBeCloseTo(50, 3);
    expect(coverMesh.bounds.minZ).toBeCloseTo(0, 3);
    expect(coverMesh.bounds.maxZ).toBeCloseTo(20, 3);

    const bodyH = bodyMesh.bounds.maxY - bodyMesh.bounds.minY;
    expect(bodyH).toBeCloseTo(150 + 2 * 8, 1);

    const coverH = coverMesh.bounds.maxY - coverMesh.bounds.minY;
    expect(coverH).toBeCloseTo(150 - 2 * 0.3, 1);

    const bodyManifold = checkMeshManifold(bodyMesh);
    const coverManifold = checkMeshManifold(coverMesh);

    expect(bodyManifold.openEdgeCount).toBe(0);
    expect(bodyManifold.isClosedManifold).toBe(true);
    expect(coverManifold.openEdgeCount).toBe(0);
    expect(coverManifold.isClosedManifold).toBe(true);
  });

  it('supports assembled Z-position, silhouettePlate mode, and LED hole cutout cleanly without bottom bar', () => {
    const letter1 = makeLetterAContours();
    const letter2 = makeLetterAContours().map((loop) =>
      loop.map((p) => ({ x: p.x + 125, y: p.y }))
    );
    const regions = normalizeInputContours([...letter1, ...letter2], 150, 'nonzero');
    const params: SignParams = {
      ...DEFAULT_SIGN_PARAMS,
      coverPrintFlat: false,
      bridgeMode: 'none',
      ledHoleEnabled: true,
      ledHoleDiameterMm: 6,
    };

    const slabs = computeSignSlabs(regions, params);
    const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
    const coverMesh = buildMeshFromSlabs(slabs.coverSlabs);

    expect(coverMesh.bounds.minZ).toBeCloseTo(30, 3);
    expect(coverMesh.bounds.maxZ).toBeCloseTo(50, 3);

    const bm2 = checkMeshManifold(bodyMesh);
    expect(bm2.isClosedManifold).toBe(true);
    expect(checkMeshManifold(coverMesh).isClosedManifold).toBe(true);
  });

  it('exports valid Binary STL buffers with exact byte counts', () => {
    const regions = normalizeInputContours(makeLetterAContours(), 150, 'nonzero');
    const slabs = computeSignSlabs(regions, DEFAULT_SIGN_PARAMS);
    const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
    const stl = exportBinarySTL(bodyMesh, 'Test Body');

    expect(stl.byteLength).toBe(84 + bodyMesh.triangleCount * 50);
    const view = new DataView(stl);
    expect(view.getUint32(80, true)).toBe(bodyMesh.triangleCount);
  });

  it('vectorizes a bundled WOFF font name (EMMA) into watertight Body & Cover STLs', () => {
    const fontPath = path.resolve(
      process.cwd(),
      'node_modules/@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff'
    );
    const buf = fs.readFileSync(fontPath);
    const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const contours = textToContours(font, {
      text: 'EMMA',
      letterSpacingMm: 4,
      lineHeightMultiplier: 1.15,
    });
    expect(contours.length).toBeGreaterThan(4); // E, M, M, A (+ A hole)

    const regions = normalizeInputContours(contours, 150, 'nonzero');
    expect(regions.length).toBe(4);

    const slabs = computeSignSlabs(regions, DEFAULT_SIGN_PARAMS);
    const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
    const coverMesh = buildMeshFromSlabs(slabs.coverSlabs);

    const bm2 = checkMeshManifold(bodyMesh);
    expect(bm2.isClosedManifold).toBe(true);
    expect(checkMeshManifold(coverMesh).isClosedManifold).toBe(true);
  });

  it('traces a raster donut image field via Marching Squares into watertight Body & Cover STLs', () => {
    const w = 120;
    const h = 120;
    const field = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 60, y - 60);
        // Dark ring between r=18 and r=48 on white background
        field[y * w + x] = d >= 18 && d <= 48 ? 20 : 240;
      }
    }

    const contours = traceFieldToContours(w, h, field, {
      ...DEFAULT_IMAGE_TRACE_CONFIG,
      blurRadius: 0,
      smoothingPasses: 1,
    });
    expect(contours.length).toBe(2); // outer circle + inner hole

    const regions = normalizeInputContours(contours, 150, 'evenodd');
    expect(regions.length).toBe(1);
    expect(regions[0].holes.length).toBe(1);

    const slabs = computeSignSlabs(regions, DEFAULT_SIGN_PARAMS);
    const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
    const coverMesh = buildMeshFromSlabs(slabs.coverSlabs);

    expect(checkMeshManifold(bodyMesh).isClosedManifold).toBe(true);
    expect(checkMeshManifold(coverMesh).isClosedManifold).toBe(true);
  });

  it('fills interior of line-art drawings (like Pikachu) in filledLightbox and solidSilhouette modes', () => {
    const w = 140;
    const h = 140;
    const field = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 70, y - 70);
        const dEye = Math.hypot(x - 56, y - 62);
        const isOutline = d >= 44 && d <= 52;
        const isEye = dEye <= 6;
        field[y * w + x] = isOutline || isEye ? 15 : 245;
      }
    }

    const contours = traceFieldToContours(w, h, field, {
      ...DEFAULT_IMAGE_TRACE_CONFIG,
      blurRadius: 0,
      smoothingPasses: 1,
    });
    const regions = normalizeInputContours(contours, 150, 'evenodd');

    // 1. filledLightbox: solid base (no holes!), inner eye becomes 50mm divider wall,
    //    and cover fills the entire white face around the eye
    const lightbox = computeSignSlabs(regions, DEFAULT_SIGN_PARAMS, {
      fillMode: 'filledLightbox',
      inkBoldMm: 0.4,
    });
    expect(lightbox.debug.bodyOuterRegions.length).toBe(1);
    expect(lightbox.debug.bodyOuterRegions[0].holes.length).toBe(0);
    expect(lightbox.debug.coverPlateRegions.length).toBe(1);
    expect(lightbox.debug.coverPlateRegions[0].holes.length).toBe(1);

    const lbBody = buildMeshFromSlabs(lightbox.bodySlabs);
    const lbCover = buildMeshFromSlabs(lightbox.coverSlabs);
    expect(checkMeshManifold(lbBody).isClosedManifold).toBe(true);
    expect(checkMeshManifold(lbCover).isClosedManifold).toBe(true);

    // 2. solidSilhouette: single continuous filled base and single continuous cover
    const solid = computeSignSlabs(regions, DEFAULT_SIGN_PARAMS, {
      fillMode: 'solidSilhouette',
    });
    expect(solid.debug.bodyOuterRegions.length).toBe(1);
    expect(solid.debug.bodyOuterRegions[0].holes.length).toBe(0);
    expect(solid.debug.coverPlateRegions.length).toBe(1);
    expect(solid.debug.coverPlateRegions[0].holes.length).toBe(0);

    const sBody = buildMeshFromSlabs(solid.bodySlabs);
    const sCover = buildMeshFromSlabs(solid.coverSlabs);
    expect(checkMeshManifold(sBody).isClosedManifold).toBe(true);
    expect(checkMeshManifold(sCover).isClosedManifold).toBe(true);
  });

  it('parses all 20 free bundled WOFF fonts and generates watertight 3D meshes for "David"', () => {
    const fontFiles = [
      'node_modules/@fontsource/fredoka/files/fredoka-latin-700-normal.woff',
      'node_modules/@fontsource/titan-one/files/titan-one-latin-400-normal.woff',
      'node_modules/@fontsource/bubblegum-sans/files/bubblegum-sans-latin-400-normal.woff',
      'node_modules/@fontsource/chewy/files/chewy-latin-400-normal.woff',
      'node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff',
      'node_modules/@fontsource/bangers/files/bangers-latin-400-normal.woff',
      'node_modules/@fontsource/luckiest-guy/files/luckiest-guy-latin-400-normal.woff',
      'node_modules/@fontsource/boogaloo/files/boogaloo-latin-400-normal.woff',
      'node_modules/@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff',
      'node_modules/@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff',
      'node_modules/@fontsource/anton/files/anton-latin-400-normal.woff',
      'node_modules/@fontsource/alfa-slab-one/files/alfa-slab-one-latin-400-normal.woff',
      'node_modules/@fontsource/carter-one/files/carter-one-latin-400-normal.woff',
      'node_modules/@fontsource/pacifico/files/pacifico-latin-400-normal.woff',
      'node_modules/@fontsource/lobster/files/lobster-latin-400-normal.woff',
      'node_modules/@fontsource/oleo-script/files/oleo-script-latin-700-normal.woff',
      'node_modules/@fontsource/russo-one/files/russo-one-latin-400-normal.woff',
      'node_modules/@fontsource/righteous/files/righteous-latin-400-normal.woff',
      'node_modules/@fontsource/black-ops-one/files/black-ops-one-latin-400-normal.woff',
      'node_modules/@fontsource/bungee/files/bungee-latin-400-normal.woff',
    ];
    expect(fontFiles.length).toBe(20);

    const davidParams: SignParams = {
      ...DEFAULT_SIGN_PARAMS,
      targetHeightMm: 65,
      outerWallMm: 4.0,
      totalHeightMm: 35,
      ledgeHeightMm: 22,
      toleranceMm: 0.28,
      bridgeMode: 'none',
    };

    for (const relPath of fontFiles) {
      const fullPath = path.resolve(process.cwd(), relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      const buf = fs.readFileSync(fullPath);
      const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      const contours = textToContours(font, {
        text: 'David',
        letterSpacingMm: 2,
        lineHeightMultiplier: 1.15,
      });
      expect(contours.length).toBeGreaterThanOrEqual(5);

      const regions = normalizeInputContours(contours, davidParams.targetHeightMm, 'nonzero');
      const slabs = computeSignSlabs(regions, davidParams);
      const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
      const coverMesh = buildMeshFromSlabs(slabs.coverSlabs);

      expect(bodyMesh.triangleCount).toBeGreaterThan(0);
      expect(coverMesh.triangleCount).toBeGreaterThan(0);
      const bm = checkMeshManifold(bodyMesh);
      const cm = checkMeshManifold(coverMesh);
      expect(bm.isClosedManifold, `Body manifold for ${relPath}`).toBe(true);
      expect(cm.isClosedManifold, `Cover manifold for ${relPath}`).toBe(true);

      if (relPath.includes('fredoka')) {
        const widthMm = bodyMesh.bounds.maxX - bodyMesh.bounds.minX;
        const heightMm = bodyMesh.bounds.maxY - bodyMesh.bounds.minY;
        expect(widthMm).toBeLessThanOrEqual(256);
        expect(heightMm).toBeLessThanOrEqual(256);
      }
    }
  });

  it('parses all 20 SVG symbol presets (including solid Heart) into warning-free watertight 3D meshes without bottom strip', () => {
    // Minimal DOMParser shim for Node Vitest environment
    interface MiniEl {
      tagName: string;
      attrs: Record<string, string>;
      children: MiniEl[];
      getAttribute(name: string): string | null;
    }

    function parseMiniSvg(xml: string): MiniEl {
      const tagRegex = /<\/?([a-zA-Z0-9:-]+)([^>]*?)(\/?)>/g;
      const rootStack: MiniEl[] = [];
      let root: MiniEl | null = null;
      let match: RegExpExecArray | null;
      while ((match = tagRegex.exec(xml)) !== null) {
        const full = match[0];
        const tagName = match[1];
        const attrText = match[2];
        const selfClosing = match[3] === '/';
        if (full.startsWith('</')) {
          rootStack.pop();
          continue;
        }
        const attrs: Record<string, string> = {};
        const attrRegex = /([a-zA-Z0-9:-]+)\s*=\s*"([^"]*)"/g;
        let am: RegExpExecArray | null;
        while ((am = attrRegex.exec(attrText)) !== null) {
          attrs[am[1]] = am[2];
        }
        const el: MiniEl = {
          tagName,
          attrs,
          children: [],
          getAttribute(n: string) {
            return n in attrs ? attrs[n] : null;
          },
        };
        if (rootStack.length > 0) {
          rootStack[rootStack.length - 1].children.push(el);
        } else {
          root = el;
        }
        if (!selfClosing) {
          rootStack.push(el);
        }
      }
      return root!;
    }

    const prevDOMParser = globalThis.DOMParser;
    (globalThis as unknown as { DOMParser: unknown }).DOMParser = class {
      parseFromString(str: string) {
        return {
          querySelector: () => null,
          documentElement: parseMiniSvg(str),
        };
      }
    };

    try {
      expect(SVG_PRESETS.length).toBe(20);
      const symbolParams: SignParams = {
        ...DEFAULT_SIGN_PARAMS,
        targetHeightMm: 120,
        outerWallMm: 5.5,
        totalHeightMm: 42,
        ledgeHeightMm: 26,
        toleranceMm: 0.28,
        bridgeMode: 'none',
      };

      for (const preset of SVG_PRESETS) {
        const contours = svgToContours(preset.svg, 24);
        expect(contours.length, `Contours for ${preset.id}`).toBeGreaterThan(0);

        const regions = normalizeInputContours(contours, symbolParams.targetHeightMm, 'evenodd');
        expect(regions.length, `Regions for ${preset.id}`).toBeGreaterThan(0);

        if (preset.id === 'heart') {
          // Heart must be a single solid shape with NO inner hole cutout
          expect(regions.length).toBe(1);
          expect(regions[0].holes.length).toBe(0);
        }

        const slabs = computeSignSlabs(regions, symbolParams, { fillMode: 'cutout' });
        expect(slabs.warnings, `Warnings for ${preset.id}`).toEqual([]);

        const bodyMesh = buildMeshFromSlabs(slabs.bodySlabs);
        const coverMesh = buildMeshFromSlabs(slabs.coverSlabs);

        // Verify no bottom strip exceeds shape + outerWallMm
        const bodyH = bodyMesh.bounds.maxY - bodyMesh.bounds.minY;
        expect(bodyH).toBeCloseTo(120 + 2 * 5.5, 0);

        const bm = checkMeshManifold(bodyMesh);
        const cm = checkMeshManifold(coverMesh);
        expect(bm.isClosedManifold, `Symbol body manifold: ${preset.id}`).toBe(true);
        expect(cm.isClosedManifold, `Symbol cover manifold: ${preset.id}`).toBe(true);
      }
    } finally {
      (globalThis as unknown as { DOMParser: unknown }).DOMParser = prevDOMParser;
    }
  });
});
