import { describe, expect, it } from 'vitest';
import { normalizeInputContours, unionRegions } from '../../geometry/clipperOps';
import type { Point2D, PolygonRegion } from '../../types';
import { SVG_PRESETS } from '../../vectorize/presets';
import { svgToContours } from '../../vectorize/svgVector';
import {
  checkRegionsSafety,
  checkTextSafety,
  validateSvgSecurity,
} from '../contentGuard';

function rectRegion(minX: number, minY: number, maxX: number, maxY: number): PolygonRegion {
  return {
    outer: [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ],
    holes: [],
  };
}

function rotateRegions(regions: PolygonRegion[], deg: number): PolygonRegion[] {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const rotPt = (p: Point2D): Point2D => ({
    x: p.x * c - p.y * s,
    y: p.x * s + p.y * c,
  });
  return regions.map((r) => ({
    outer: r.outer.map(rotPt),
    holes: r.holes.map((h) => h.map(rotPt)),
  }));
}

describe('Content Moderation & Upload Security Guard', () => {
  it('allows normal names and everyday words without false positives', () => {
    const safeInputs = [
      'David',
      'Amelie',
      'Sascha',
      'Hassan',
      'Kassandra',
      'Charlotte',
      'Lukas 18',
      'Born 1988',
      'Gaming Zone',
      'Isis',
      'Happy Birthday!',
    ];
    for (const text of safeInputs) {
      expect(checkTextSafety(text), `Expected "${text}" to be allowed`).toEqual({ allowed: true });
    }
  });

  it('blocks extremist slogans, § 86a StGB terms, leetspeak bypasses, and forbidden Unicode symbols', () => {
    const blockedInputs = [
      'Heil Hitler',
      'H.1.T.L.3.R',
      'S!eg He!l',
      'Hakenkreuz',
      'Swastika',
      'Waffen-SS',
      'NSDAP',
      '1488',
      '14 / 88',
      'White Power',
      '卐',
      '卍',
      'ᛋᛋ',
    ];
    for (const bad of blockedInputs) {
      expect(checkTextSafety(bad).allowed, `Expected "${bad}" to be blocked`).toBe(false);
    }
  });

  it('blocks malicious SVG scripts, event handlers, foreignObject, and external references', () => {
    expect(validateSvgSecurity('<svg><script>alert(1)</script></svg>', 'icon.svg').allowed).toBe(
      false
    );
    expect(validateSvgSecurity('<svg onload="alert(1)"><rect width="10" height="10"/></svg>').allowed).toBe(
      false
    );
    expect(
      validateSvgSecurity('<svg><use xlink:href="https://evil.example/payload.svg#x"/></svg>').allowed
    ).toBe(false);
    expect(
      validateSvgSecurity('<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>', 'circle.svg')
        .allowed
    ).toBe(true);
  });

  it('detects and blocks hooked-cross silhouettes (both 0° upright and 45° tilted) while allowing + / X / all 20 presets', () => {
    // Construct a 4-arm hooked cross from 6 rectangles
    const t = 10; // half-thickness of bar
    const L = 50; // arm reach
    const pieces: PolygonRegion[] = [
      rectRegion(-t, -L, t, L), // vertical bar
      rectRegion(-L, -t, L, t), // horizontal bar
      rectRegion(0, L - 2 * t, L, L), // top arm hook right
      rectRegion(L - 2 * t, -L, L, 0), // right arm hook down
      rectRegion(-L, -L, 0, -L + 2 * t), // bottom arm hook left
      rectRegion(-L, 0, -L + 2 * t, L), // left arm hook up
    ];
    const hookedCross0 = unionRegions(pieces);
    const hookedCross45 = rotateRegions(hookedCross0, 45);

    expect(checkRegionsSafety(hookedCross0).allowed).toBe(false);
    expect(checkRegionsSafety(hookedCross45).allowed).toBe(false);

    // Harmless + cross and X cross must pass
    const plusCross = unionRegions([rectRegion(-t, -L, t, L), rectRegion(-L, -t, L, t)]);
    const xCross = rotateRegions(plusCross, 45);
    expect(checkRegionsSafety(plusCross).allowed).toBe(true);
    expect(checkRegionsSafety(xCross).allowed).toBe(true);

    // Minimal DOMParser shim to verify all 20 built-in SVG presets pass checkRegionsSafety
    interface MiniEl {
      tagName: string;
      attrs: Record<string, string>;
      children: MiniEl[];
      getAttribute(name: string): string | null;
    }
    function parseMiniSvg(xml: string): MiniEl {
      const tagRegex = /<\/?([a-zA-Z0-9:-]+)([^>]*?)(\/?)>/g;
      const stack: MiniEl[] = [];
      let root: MiniEl | null = null;
      let m: RegExpExecArray | null;
      while ((m = tagRegex.exec(xml)) !== null) {
        if (m[0].startsWith('</')) {
          stack.pop();
          continue;
        }
        const attrs: Record<string, string> = {};
        const ar = /([a-zA-Z0-9:-]+)\s*=\s*"([^"]*)"/g;
        let am: RegExpExecArray | null;
        while ((am = ar.exec(m[2])) !== null) attrs[am[1]] = am[2];
        const el: MiniEl = {
          tagName: m[1],
          attrs,
          children: [],
          getAttribute: (n) => (n in attrs ? attrs[n] : null),
        };
        if (stack.length > 0) stack[stack.length - 1].children.push(el);
        else root = el;
        if (m[3] !== '/') stack.push(el);
      }
      return root!;
    }
    const prev = globalThis.DOMParser;
    (globalThis as unknown as { DOMParser: unknown }).DOMParser = class {
      parseFromString(str: string) {
        return { querySelector: () => null, documentElement: parseMiniSvg(str) };
      }
    };
    try {
      for (const preset of SVG_PRESETS) {
        const contours = svgToContours(preset.svg, 24);
        const regions = normalizeInputContours(contours, 120, 'evenodd');
        expect(checkRegionsSafety(regions), `Preset ${preset.id} should be allowed`).toEqual({
          allowed: true,
        });
      }
    } finally {
      (globalThis as unknown as { DOMParser: unknown }).DOMParser = prev;
    }
  });
});
