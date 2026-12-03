import fs from 'node:fs';
import path from 'node:path';
import opentype from 'opentype.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MODULAR_CONFIG, DEFAULT_SIGN_PARAMS, type SignParams } from '../../types';
import { checkMeshManifold } from '../mesher';
import { buildModularTextSign } from '../modularSign';

function loadFont(relPath: string) {
  const fullPath = path.resolve(process.cwd(), relPath);
  const buf = fs.readFileSync(fullPath);
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

describe('Automated Modular LED Name Lamp Engine', () => {
  const lampParams: SignParams = {
    ...DEFAULT_SIGN_PARAMS,
    targetHeightMm: 120,
    outerWallMm: 5.5,
    holeWallMm: 1.2,
    shelfWidthMm: 1.2,
    totalHeightMm: 42,
    baseThicknessMm: 1.0,
    ledgeHeightMm: 26,
    coverPlateMm: 0.4,
    toleranceMm: 0.28,
  };

  it('builds "David" as 5 interlocking modular letters with flat shelf alignment, channels, mounts & watertight STLs', () => {
    const font = loadFont('node_modules/@fontsource/fredoka/files/fredoka-latin-700-normal.woff');
    const res = buildModularTextSign(font, 'David', lampParams, DEFAULT_MODULAR_CONFIG);

    expect(res.modularParts).toBeDefined();
    const parts = res.modularParts!;
    expect(parts.length).toBe(5);
    expect(parts.map((p) => p.char)).toEqual(['D', 'a', 'v', 'i', 'd']);

    // First letter gets left cable entry; outer left & right letters get horizontally level wall mounts
    expect(parts[0].hasCableEntry).toBe(true);
    expect(parts[0].hasWallMount).toBe(true);
    expect(parts[4].hasWallMount).toBe(true);
    const mounts = res.debug.landmarks!.wallMounts!;
    expect(mounts.length).toBe(2);
    expect(mounts[1].y).toBeCloseTo(mounts[0].y, 3);

    // Common bottom shelf line: every letter's world minY matches within 0.2 mm
    const baseMinY = parts[0].bodyMeshWorld.bounds.minY;
    for (const part of parts) {
      expect(Math.abs(part.bodyMeshWorld.bounds.minY - baseMinY)).toBeLessThan(0.25);

      // Each individual letter centered around (0, 0) on Z=0 and fits 256x256 print bed
      expect(part.partBoundsMm.w).toBeLessThanOrEqual(256);
      expect(part.partBoundsMm.h).toBeLessThanOrEqual(256);
      const cx = (part.bodyMeshCentered.bounds.minX + part.bodyMeshCentered.bounds.maxX) * 0.5;
      const cy = (part.bodyMeshCentered.bounds.minY + part.bodyMeshCentered.bounds.maxY) * 0.5;
      expect(Math.abs(cx)).toBeLessThan(1e-2);
      expect(Math.abs(cy)).toBeLessThan(1e-2);
      expect(part.bodyMeshCentered.bounds.minZ).toBeCloseTo(0, 2);
      expect(part.coverMeshCentered.bounds.minZ).toBeCloseTo(0, 2);

      // Watertight 2-manifold check on every individual body & cover STL
      const bm = checkMeshManifold(part.bodyMeshCentered);
      const cm = checkMeshManifold(part.coverMeshCentered);
      expect(bm.isClosedManifold, `Body manifold ${part.fileSlug}`).toBe(true);
      expect(cm.isClosedManifold, `Cover manifold ${part.fileSlug}`).toBe(true);
    }

    // Channels & wall mounts recorded for 2D/3D inspection
    expect(res.debug.channelRegions!.length).toBeGreaterThanOrEqual(5);
    expect(res.debug.wallMountRegions!.length).toBe(2);
  });

  it('places wall mounts on the exact same horizontal Y height for default "NAME" in Titan One', () => {
    const titanFont = loadFont('node_modules/@fontsource/titan-one/files/titan-one-latin-400-normal.woff');
    const res = buildModularTextSign(titanFont, 'NAME', lampParams, DEFAULT_MODULAR_CONFIG);
    const parts = res.modularParts!;
    expect(parts.length).toBe(4);
    expect(parts[0].hasWallMount).toBe(true);
    expect(parts[1].hasWallMount).toBe(false);
    expect(parts[2].hasWallMount).toBe(false);
    expect(parts[3].hasWallMount).toBe(true);

    const mounts = res.debug.landmarks!.wallMounts!;
    expect(mounts.length).toBe(2);
    expect(mounts[0].y).toBeCloseTo(mounts[1].y, 4);
    expect(mounts[0].y).toBeGreaterThan(0); // Above vertical center of gravity

    for (const part of parts) {
      expect(checkMeshManifold(part.bodyMeshCentered).isClosedManifold).toBe(true);
      expect(checkMeshManifold(part.coverMeshCentered).isClosedManifold).toBe(true);
    }
  });

  it('builds "AMELIE" (from video) with duplicate letter numbering (E1, E2) and watertight STLs across multiple fonts', () => {
    const fontsToTest = [
      'node_modules/@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff',
      'node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff',
      'node_modules/@fontsource/titan-one/files/titan-one-latin-400-normal.woff',
      'node_modules/@fontsource/russo-one/files/russo-one-latin-400-normal.woff',
    ];

    for (const fontFile of fontsToTest) {
      const font = loadFont(fontFile);
      const res = buildModularTextSign(font, 'AMELIE', lampParams, {
        ...DEFAULT_MODULAR_CONFIG,
        cableEntry: 'right',
      });

      const parts = res.modularParts!;
      expect(parts.length).toBe(6);
      expect(parts[2].fileSlug).toBe('03_E1');
      expect(parts[5].fileSlug).toBe('06_E2');
      expect(parts[2].isDuplicateChar).toBe(true);
      expect(parts[5].isDuplicateChar).toBe(true);
      expect(parts[5].hasCableEntry).toBe(true);

      const amMounts = res.debug.landmarks!.wallMounts!;
      expect(amMounts.length).toBe(2);
      expect(amMounts[0].y).toBeCloseTo(amMounts[1].y, 4);

      for (const part of parts) {
        const bm = checkMeshManifold(part.bodyMeshCentered);
        const cm = checkMeshManifold(part.coverMeshCentered);
        expect(bm.isClosedManifold, `${fontFile} body ${part.fileSlug}`).toBe(true);
        expect(cm.isClosedManifold, `${fontFile} cover ${part.fileSlug}`).toBe(true);
      }
    }
  });
});
