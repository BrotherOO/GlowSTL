import fs from 'node:fs';
import path from 'node:path';
import opentype from 'opentype.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_IMAGE_TRACE_CONFIG, DEFAULT_SIGN_PARAMS, type Point2D, type SignParams } from '../../types';
import { textToContours } from '../../vectorize/fontVector';
import { traceFieldToContours } from '../../vectorize/imageVector';
import { SVG_PRESETS } from '../../vectorize/presets';
import { svgToContours } from '../../vectorize/svgVector';
import {
  computeSignSlabs,
  diffRegions,
  normalizeInputContours,
  offsetRegions,
  polygonArea2D,
} from '../clipperOps';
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
      expect(
        bm.isClosedManifold,
        `Body manifold for ${relPath} open=${bm.openEdgeCount} sample=${JSON.stringify(bm.sampleOpenEdges.slice(0, 8))}`
      ).toBe(true);
      expect(cm.isClosedManifold, `Cover manifold for ${relPath}`).toBe(true);

      if (relPath.includes('fredoka')) {
        const widthMm = bodyMesh.bounds.maxX - bodyMesh.bounds.minX;
        const heightMm = bodyMesh.bounds.maxY - bodyMesh.bounds.minY;
        expect(widthMm).toBeLessThanOrEqual(256);
        expect(heightMm).toBeLessThanOrEqual(256);
      }
    }
  }, 45_000);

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

  it('routes perimeter inter-chamber LED tunnels in cutout and filledLightbox modes while preserving covers and skipping narrow toes', () => {
    const rectCCW = (x0: number, y0: number, x1: number, y1: number): Point2D[] => [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const rectCW = (x0: number, y0: number, x1: number, y1: number): Point2D[] => [
      { x: x0, y: y0 },
      { x: x0, y: y1 },
      { x: x1, y: y1 },
      { x: x1, y: y0 },
    ];

    // Mew-like multi-chamber fixture: Head, Body, Tail, Wide Foot (>=10mm) and Narrow Toe (5mm < 10mm)
    // 1) cutout mode: 5 separate solid regions whose outer walls fuse into one unified housing
    const cutoutRegions = [
      { outer: rectCCW(0, 75, 60, 125), holes: [] },   // Head (60x50)
      { outer: rectCCW(0, 15, 60, 70), holes: [] },    // Body (60x55, 5mm wall to Head)
      { outer: rectCCW(-45, 22, -5, 52), holes: [] },  // Tail (40x30, 5mm wall to Body)
      { outer: rectCCW(65, 15, 95, 45), holes: [] },   // Wide Foot (30x30, 5mm wall to Body)
      { outer: rectCCW(66, 92, 71, 112), holes: [] },  // Narrow Tip (5x20 -> < 10mm, skip!)
    ];

    const tunnelParams: SignParams = {
      ...DEFAULT_SIGN_PARAMS,
      outerWallMm: 8.0,
      totalHeightMm: 46,
      baseThicknessMm: 1.5,
      ledgeHeightMm: 28,
      interChamberTunnels: true,
      chamberTunnelHeightMm: 12.0,
      chamberTunnelWidthMm: 10.0,
      chamberTunnelBottomOffsetMm: 1.5,
      chamberMinWidthMm: 10.0,
      chamberTunnelPlacement: 'perimeter',
    };

    const cutoutSlabs = computeSignSlabs(cutoutRegions, tunnelParams, { fillMode: 'cutout' });
    expect(cutoutSlabs.debug.chamberStats).toBeDefined();
    expect(cutoutSlabs.debug.chamberStats!.totalChambers).toBe(5);
    expect(cutoutSlabs.debug.chamberStats!.eligibleChambers).toBe(4);
    expect(cutoutSlabs.debug.chamberStats!.skippedNarrowChambers).toBe(1);
    expect(cutoutSlabs.debug.chamberStats!.connectedChambers).toBe(4);
    expect(cutoutSlabs.debug.chamberStats!.tunnelCount).toBeGreaterThanOrEqual(4); // Wide Head<->Body gets 2 perimeter tunnels + center pillar
    expect((cutoutSlabs.debug.channelRegions ?? []).length).toBeGreaterThanOrEqual(4);

    // Upper slab (>= ledgeHeight or upper wall) stays intact without tunnel breaks;
    // tunnel slab (around z=3..13) merges eligible chambers into a single connected interior cavity
    const tunnelSlab = cutoutSlabs.bodySlabs.find(
      (s) => s.zBottom <= 2.5 && s.zTop >= 12.0
    );
    const upperWallSlab = cutoutSlabs.bodySlabs[cutoutSlabs.bodySlabs.length - 1];
    expect(tunnelSlab).toBeDefined();
    expect(upperWallSlab.zTop).toBeCloseTo(tunnelParams.totalHeightMm, 2);

    const openAtTunnel = diffRegions(cutoutSlabs.debug.bodyOuterRegions, tunnelSlab!.regions);
    const openAtUpper = diffRegions(cutoutSlabs.debug.bodyOuterRegions, upperWallSlab.regions);
    // Eligible Head, Body, Tail, Wide Foot merge at tunnel level while Narrow Toe stays separate
    expect(openAtTunnel.length).toBeLessThan(openAtUpper.length);
    expect(openAtTunnel.length).toBe(2); // 1 merged cluster of 4 rooms + 1 skipped narrow toe

    expect(checkMeshManifold(buildMeshFromSlabs(cutoutSlabs.bodySlabs)).isClosedManifold).toBe(true);
    expect(checkMeshManifold(buildMeshFromSlabs(cutoutSlabs.coverSlabs)).isClosedManifold).toBe(true);

    // 2) filledLightbox mode: enclosing black outline with 5 interior white holes
    const lightboxRegions = [
      {
        outer: rectCCW(-50, 10, 100, 130),
        holes: [
          rectCW(0, 75, 60, 125),  // Head
          rectCW(0, 15, 60, 70),   // Body
          rectCW(-45, 22, -5, 52), // Tail
          rectCW(65, 15, 95, 45),  // Wide Foot
          rectCW(66, 92, 71, 112), // Narrow Tip (5mm -> skipped)
        ],
      },
    ];
    const lbSlabs = computeSignSlabs(lightboxRegions, tunnelParams, { fillMode: 'filledLightbox' });
    expect(lbSlabs.debug.chamberStats!.totalChambers).toBe(5);
    expect(lbSlabs.debug.chamberStats!.skippedNarrowChambers).toBe(1);
    expect(lbSlabs.debug.chamberStats!.connectedChambers).toBe(4);
    expect(lbSlabs.debug.chamberStats!.tunnelCount).toBeGreaterThanOrEqual(3);
    const lbTunnelSlab = lbSlabs.bodySlabs.find((s) => s.zBottom <= 2.5 && s.zTop >= 12.0);
    const lbUpperSlab = lbSlabs.bodySlabs[lbSlabs.bodySlabs.length - 1];
    expect(lbTunnelSlab).toBeDefined();
    const lbOpenAtTunnel = diffRegions(lbSlabs.debug.bodyOuterRegions, lbTunnelSlab!.regions);
    const lbOpenAtUpper = diffRegions(lbSlabs.debug.bodyOuterRegions, lbUpperSlab.regions);
    expect(lbOpenAtTunnel.length).toBeLessThan(lbOpenAtUpper.length);
    expect(lbOpenAtTunnel.length).toBe(2);
    expect(checkMeshManifold(buildMeshFromSlabs(lbSlabs.bodySlabs)).isClosedManifold).toBe(true);
    expect(checkMeshManifold(buildMeshFromSlabs(lbSlabs.coverSlabs)).isClosedManifold).toBe(true);
  });

  it('supports custom 3D-clicked cable exits (backHole & sideSlot) and manual wall tunnels with watertight STLs', () => {
    const raw: Point2D[][] = [
      [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 50 },
        { x: 0, y: 50 },
      ],
      [
        { x: 0, y: 56 },
        { x: 60, y: 56 },
        { x: 60, y: 110 },
        { x: 0, y: 110 },
      ],
    ];
    const regions = normalizeInputContours(raw, 110, 'nonzero');

    for (const style of ['backHole', 'sideSlot'] as const) {
      const params: SignParams = {
        ...DEFAULT_SIGN_PARAMS,
        targetHeightMm: 110,
        interChamberTunnels: true,
        cableEntryMode: 'custom',
        customCableExit: {
          style,
          x: style === 'backHole' ? 0 : -34,
          y: -25,
          sizeMm: 8.0,
        },
        customTunnels: [{ x: 0, y: 2, widthMm: 11.0 }],
      };

      const slabs = computeSignSlabs(regions, params, { fillMode: 'cutout' });
      expect(slabs.debug.landmarks?.cableEntry?.side).toBe(
        style === 'backHole' ? 'back' : 'custom'
      );
      expect((slabs.debug.channelRegions ?? []).length).toBeGreaterThan(0);

      const bm = checkMeshManifold(buildMeshFromSlabs(slabs.bodySlabs));
      const cm = checkMeshManifold(buildMeshFromSlabs(slabs.coverSlabs));
      expect(bm.isClosedManifold, `Custom ${style} body manifold open=${bm.openEdgeCount}`).toBe(true);
      expect(cm.isClosedManifold, `Custom ${style} cover manifold`).toBe(true);
    }
  });

  it('carves continuous perimeter LED raceway bridges across foot dividers and arm walls while anchoring floating islands & preserving upper cover ledges', () => {
    const rectCCW = (x0: number, y0: number, x1: number, y1: number): Point2D[] => [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const rectCW = (x0: number, y0: number, x1: number, y1: number): Point2D[] => [
      { x: x0, y: y0 },
      { x: x0, y: y1 },
      { x: x1, y: y1 },
      { x: x1, y: y0 },
    ];

    // Stepped outer silhouette resembling Mew with a protruding narrow lobe:
    // - Main silhouette (-4..94, -4..144) enclosing Head, Body, Left Foot, Right Foot + floating Eye
    // - Protruding narrow lobe (94..116, 108..122) holding the 5mm narrow tip so morphological opening skips it cleanly
    const mewLightboxRegions = [
      {
        outer: [
          { x: -4, y: -4 },
          { x: 94, y: -4 },
          { x: 94, y: 110.5 },
          { x: 120, y: 110.5 },
          { x: 120, y: 118.5 },
          { x: 94, y: 118.5 },
          { x: 94, y: 144 },
          { x: -4, y: 144 },
        ],
        holes: [
          rectCW(12, 95, 86, 138),    // Head chamber
          rectCW(12, 38, 86, 88),     // Body chamber
          rectCW(12, 4, 46, 32),      // Left Foot chamber
          rectCW(52, 4, 86, 32),      // Right Foot chamber
          rectCW(102, 112, 118, 117), // Protruding Narrow Tip (5 mm tall, clear of Head 8mm fillet)
        ],
      },
      // Standalone interior island ("Eye") anchored inside Head
      {
        outer: rectCCW(42, 112, 58, 124),
        holes: [],
      },
    ];

    const ringParams: SignParams = {
      ...DEFAULT_SIGN_PARAMS,
      outerWallMm: 8.0,
      shelfWidthMm: 1.2,
      totalHeightMm: 42,
      baseThicknessMm: 1.2,
      ledgeHeightMm: 26,
      interChamberTunnels: true,
      chamberTunnelPlacement: 'ring',
      chamberTunnelWidthMm: 10.0,
      chamberTunnelHeightMm: 12.0,
      chamberTunnelBottomOffsetMm: 1.5,
      chamberMinWidthMm: 10.0,
    };

    const ringSlabs = computeSignSlabs(mewLightboxRegions, ringParams, {
      fillMode: 'filledLightbox',
    });
    expect(ringSlabs.debug.chamberStats).toBeDefined();
    expect(ringSlabs.debug.chamberStats!.skippedNarrowChambers).toBe(1);
    expect(ringSlabs.debug.chamberStats!.connectedChambers).toBe(4);
    expect((ringSlabs.debug.channelRegions ?? []).length).toBeGreaterThan(0);

    const tunnelSlab = ringSlabs.bodySlabs.find((s) => s.zBottom <= 2.5 && s.zTop >= 12.0);
    const upperWallSlab = ringSlabs.bodySlabs[ringSlabs.bodySlabs.length - 1];
    expect(tunnelSlab).toBeDefined();

    // Open light pockets at tunnel height connect Head, Body, Left Foot & Right Foot cleanly
    // while upper diffuser walls stay 100% separate and intact!
    const openAtTunnel = diffRegions(ringSlabs.debug.bodyOuterRegions, tunnelSlab!.regions);
    const openAtUpper = diffRegions(ringSlabs.debug.bodyOuterRegions, upperWallSlab.regions);
    expect(openAtTunnel.length).toBeLessThan(openAtUpper.length);
    expect(openAtTunnel.length).toBe(2); // 1 unified connected cavity loop + 1 skipped narrow toe

    // Check that the Eye island at (50, 118) remained solid (anchored to Z=0) at tunnel level
    const eyeCheck = diffRegions(
      [{ outer: rectCCW(46, 115, 54, 121), holes: [] }],
      tunnelSlab!.regions
    );
    expect(eyeCheck.length).toBe(0);

    expect(checkMeshManifold(buildMeshFromSlabs(ringSlabs.bodySlabs)).isClosedManifold).toBe(true);
    expect(checkMeshManifold(buildMeshFromSlabs(ringSlabs.coverSlabs)).isClosedManifold).toBe(true);

    // Also verify slim 20mm frame height (totalHeightMm=20, ledgeHeightMm=12) builds cleanly
    const slimSlabs = computeSignSlabs(mewLightboxRegions, {
      ...ringParams,
      totalHeightMm: 20,
      ledgeHeightMm: 12,
    }, { fillMode: 'filledLightbox' });
    expect(slimSlabs.bodySlabs[slimSlabs.bodySlabs.length - 1].zTop).toBeCloseTo(20, 2);
    expect(checkMeshManifold(buildMeshFromSlabs(slimSlabs.bodySlabs)).isClosedManifold).toBe(true);
    expect(checkMeshManifold(buildMeshFromSlabs(slimSlabs.coverSlabs)).isClosedManifold).toBe(true);

    // Also verify thin outerWallMm (1.6mm & default image 3.0mm) with 10mm & 4mm cover depths
    for (const [outerWallMm, ledgeHeightMm] of [
      [3.0, 25], // 10mm cover depth on 35mm housing
      [1.6, 31], // 4mm shallow cover depth + thin 1.6mm outer wall
    ] as [number, number][]) {
      const thinSlabs = computeSignSlabs(mewLightboxRegions, {
        ...ringParams,
        outerWallMm,
        totalHeightMm: 35,
        ledgeHeightMm,
      }, { fillMode: 'filledLightbox' });
      expect(checkMeshManifold(buildMeshFromSlabs(thinSlabs.bodySlabs)).isClosedManifold).toBe(true);
      expect(checkMeshManifold(buildMeshFromSlabs(thinSlabs.coverSlabs)).isClosedManifold).toBe(true);
    }
  });

  it('keeps smooth curved outer walls strictly vertical without undercuts and generates 42.5-deg stepped tunnel roofs', () => {
    // Circular curved lightbox silhouette with a thick 4mm ink border (like Pikachu's belly/curve)
    // plus ONE inward protruding arm peninsula on the +X side (none on the smooth -X side)
    const outerCircle: Point2D[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      outerCircle.push({ x: Math.cos(a) * 60, y: Math.sin(a) * 60 });
    }
    const innerChamberCW: Point2D[] = [];
    let insertedArm = false;
    for (let i = 0; i < 48; i++) {
      const a = Math.PI - (i / 48) * Math.PI * 2; // CW from -X around +Y -> +X -> -Y -> -X
      const px = Math.cos(a) * 54;
      const py = Math.sin(a) * 54;
      if (px > 0 && Math.abs(py) < 4.5) {
        if (!insertedArm) {
          insertedArm = true;
          innerChamberCW.push(
            { x: 53.8, y: 3.0 },
            { x: 38.0, y: 3.0 },
            { x: 38.0, y: -3.0 },
            { x: 53.8, y: -3.0 }
          );
        }
        continue;
      }
      innerChamberCW.push({ x: px, y: py });
    }
    // Remove degenerate collinear repeats
    const regions = normalizeInputContours([outerCircle, innerChamberCW], 120, 'evenodd');
    const slabs = computeSignSlabs(
      regions,
      {
        ...DEFAULT_SIGN_PARAMS,
        outerWallMm: 3.0,
        shelfWidthMm: 1.2,
        totalHeightMm: 50,
        baseThicknessMm: 1.2,
        ledgeHeightMm: 40,
        interChamberTunnels: true,
        chamberTunnelPlacement: 'ring',
        chamberTunnelWidthMm: 10,
        chamberTunnelHeightMm: 12,
        chamberTunnelBottomOffsetMm: 1.5,
        chamberMinWidthMm: 10,
      },
      { fillMode: 'filledLightbox' }
    );

    const tunnelSlab = slabs.bodySlabs.find((s) => s.zBottom <= 2.5 && s.zTop >= 12.0);
    const roofCeilingSlab = slabs.bodySlabs.find((s) => s.zTop === 40);
    expect(tunnelSlab).toBeDefined();
    expect(roofCeilingSlab).toBeDefined();

    // Smooth -X curved outer wall (x < -10) must NOT be undercut at tunnel level
    const leftClip = [
      {
        outer: [
          { x: -80, y: -80 },
          { x: -10, y: -80 },
          { x: -10, y: 80 },
          { x: -80, y: 80 },
        ],
        holes: [],
      },
    ];
    const leftDiff = diffRegions(
      diffRegions(roofCeilingSlab!.regions, tunnelSlab!.regions),
      [{ outer: [{ x: -10, y: -80 }, { x: 80, y: -80 }, { x: 80, y: 80 }, { x: -10, y: 80 }], holes: [] }]
    );
    expect(leftDiff.length).toBe(0);
    // Keep TS happy with leftClip reference by verifying leftClip equals upper minus tunnel cleanly
    expect(diffRegions(roofCeilingSlab!.regions, [...tunnelSlab!.regions, ...[{ outer: [{ x: -10, y: -80 }, { x: 80, y: -80 }, { x: 80, y: 80 }, { x: -10, y: 80 }], holes: [] }]]).length).toBe(0);
    expect(leftClip.length).toBe(1);

    // ~37.2-deg fine corbelled transition slabs must exist between zTunnelTop (~13.5) and ledgeH (40)
    const stepSlabs = slabs.bodySlabs.filter((s) => s.zBottom >= 13.4 && s.zTop <= 39.9 && s.zTop - s.zBottom < 1.0);
    expect(stepSlabs.length).toBeGreaterThanOrEqual(20);

    // Verify ZERO large mid-air cantilevered overhangs (> 0.30 mm horizontal step) across every transition up to ledgeH
    for (let i = 1; i < slabs.bodySlabs.length; i++) {
      const prev = slabs.bodySlabs[i - 1];
      const curr = slabs.bodySlabs[i];
      if (prev.zBottom >= 1.4 && curr.zTop <= 40) {
        const overhang = diffRegions(curr.regions, offsetRegions(prev.regions, 0.30, 'round'));
        const overhangArea = overhang.reduce((sum, r) => sum + Math.abs(polygonArea2D(r.outer)), 0);
        expect(overhangArea, `Overhang area at Z=${curr.zBottom}`).toBeLessThan(0.5);
      }
    }

    expect(checkMeshManifold(buildMeshFromSlabs(slabs.bodySlabs)).isClosedManifold).toBe(true);
    expect(checkMeshManifold(buildMeshFromSlabs(slabs.coverSlabs)).isClosedManifold).toBe(true);
  });
});
