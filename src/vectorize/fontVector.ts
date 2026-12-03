import opentype, { type Font } from 'opentype.js';
import type { Point2D, TextConfig } from '../types';
import { flattenCubic, flattenQuadratic } from './bezierFlatten';

export type FontCategory = 'all' | 'comic' | 'round' | 'block' | 'script' | 'gaming';

export interface BuiltinFontInfo {
  id: string;
  name: string;
  category: Exclude<FontCategory, 'all'>;
  categoryLabel: string;
  subtitle: string;
  license: string;
  cssFamily: string;
  cssWeight: number;
  url: string;
}

import alfaSlabOneUrl from '@fontsource/alfa-slab-one/files/alfa-slab-one-latin-400-normal.woff?url';
import antonUrl from '@fontsource/anton/files/anton-latin-400-normal.woff?url';
import archivoBlackUrl from '@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff?url';
import bangersUrl from '@fontsource/bangers/files/bangers-latin-400-normal.woff?url';
import blackOpsOneUrl from '@fontsource/black-ops-one/files/black-ops-one-latin-400-normal.woff?url';
import boogalooUrl from '@fontsource/boogaloo/files/boogaloo-latin-400-normal.woff?url';
import bubblegumSansUrl from '@fontsource/bubblegum-sans/files/bubblegum-sans-latin-400-normal.woff?url';
import bungeeUrl from '@fontsource/bungee/files/bungee-latin-400-normal.woff?url';
import carterOneUrl from '@fontsource/carter-one/files/carter-one-latin-400-normal.woff?url';
import chewyUrl from '@fontsource/chewy/files/chewy-latin-400-normal.woff?url';
import fredokaBoldUrl from '@fontsource/fredoka/files/fredoka-latin-700-normal.woff?url';
import lilitaOneUrl from '@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff?url';
import lobsterUrl from '@fontsource/lobster/files/lobster-latin-400-normal.woff?url';
import luckiestGuyUrl from '@fontsource/luckiest-guy/files/luckiest-guy-latin-400-normal.woff?url';
import oleoScriptBoldUrl from '@fontsource/oleo-script/files/oleo-script-latin-700-normal.woff?url';
import pacificoUrl from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff?url';
import permanentMarkerUrl from '@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff?url';
import righteousUrl from '@fontsource/righteous/files/righteous-latin-400-normal.woff?url';
import russoOneUrl from '@fontsource/russo-one/files/russo-one-latin-400-normal.woff?url';
import titanOneUrl from '@fontsource/titan-one/files/titan-one-latin-400-normal.woff?url';

export const FONT_CATEGORIES: { id: FontCategory; label: string; labelEn: string }[] = [
  { id: 'all', label: 'Alle', labelEn: 'All' },
  { id: 'round', label: 'Rund', labelEn: 'Rounded' },
  { id: 'block', label: 'Markant', labelEn: 'Bold' },
  { id: 'script', label: 'Handschrift', labelEn: 'Script' },
  { id: 'comic', label: 'Verspielt', labelEn: 'Playful' },
  { id: 'gaming', label: 'Technisch', labelEn: 'Sci-Fi' },
];

export const BUILTIN_FONTS: BuiltinFontInfo[] = [
  {
    id: 'titan-one',
    name: 'Titan One',
    category: 'round',
    categoryLabel: 'Rund & Kids',
    subtitle: 'Extra dick & rundlich — Standard für LED-Namenslampen',
    license: 'OFL • Frei',
    cssFamily: 'Titan One',
    cssWeight: 400,
    url: titanOneUrl,
  },
  {
    id: 'fredoka-bold',
    name: 'Fredoka Bold',
    category: 'round',
    categoryLabel: 'Rund & Kids',
    subtitle: 'Weich abgerundet — ideal für Namenslampen',
    license: 'OFL • Frei',
    cssFamily: 'Fredoka',
    cssWeight: 700,
    url: fredokaBoldUrl,
  },
  {
    id: 'bubblegum-sans',
    name: 'Bubblegum Sans',
    category: 'round',
    categoryLabel: 'Rund & Kids',
    subtitle: 'Fröhliche Bubble-Schrift fürs Kinderzimmer',
    license: 'OFL • Frei',
    cssFamily: 'Bubblegum Sans',
    cssWeight: 400,
    url: bubblegumSansUrl,
  },
  {
    id: 'chewy',
    name: 'Chewy',
    category: 'round',
    categoryLabel: 'Rund & Kids',
    subtitle: 'Weiche, schwungvolle Kinderzimmer- & Deko-Schrift',
    license: 'Apache 2.0 • Frei',
    cssFamily: 'Chewy',
    cssWeight: 400,
    url: chewyUrl,
  },
  {
    id: 'lilita-one',
    name: 'Lilita One',
    category: 'comic',
    categoryLabel: 'Comic & Fun',
    subtitle: 'Kräftiger Cartoon-Look mit breiten LED-Kammern',
    license: 'OFL • Frei',
    cssFamily: 'Lilita One',
    cssWeight: 400,
    url: lilitaOneUrl,
  },
  {
    id: 'bangers',
    name: 'Bangers',
    category: 'comic',
    categoryLabel: 'Comic & Fun',
    subtitle: 'Klassische Superhelden-Comic-Schrift',
    license: 'OFL • Frei',
    cssFamily: 'Bangers',
    cssWeight: 400,
    url: bangersUrl,
  },
  {
    id: 'luckiest-guy',
    name: 'Luckiest Guy',
    category: 'comic',
    categoryLabel: 'Comic & Fun',
    subtitle: 'Verspielte Retro-Cartoon-Blockschrift',
    license: 'Apache 2.0 • Frei',
    cssFamily: 'Luckiest Guy',
    cssWeight: 400,
    url: luckiestGuyUrl,
  },
  {
    id: 'boogaloo',
    name: 'Boogaloo',
    category: 'comic',
    categoryLabel: 'Comic & Fun',
    subtitle: 'Lockerer, lebendiger Comic-Groove',
    license: 'OFL • Frei',
    cssFamily: 'Boogaloo',
    cssWeight: 400,
    url: boogalooUrl,
  },
  {
    id: 'permanent-marker',
    name: 'Permanent Marker',
    category: 'comic',
    categoryLabel: 'Comic & Fun',
    subtitle: 'Cooler handgezeichneter Edding-/Marker-Stil',
    license: 'Apache 2.0 • Frei',
    cssFamily: 'Permanent Marker',
    cssWeight: 400,
    url: permanentMarkerUrl,
  },
  {
    id: 'archivo-black',
    name: 'Archivo Black',
    category: 'block',
    categoryLabel: 'Block & Stark',
    subtitle: 'Massive Poster-Blockschrift für klare Kanten',
    license: 'OFL • Frei',
    cssFamily: 'Archivo Black',
    cssWeight: 400,
    url: archivoBlackUrl,
  },
  {
    id: 'anton',
    name: 'Anton',
    category: 'block',
    categoryLabel: 'Block & Stark',
    subtitle: 'Hohe, kraftvolle Plakat-Blockschrift',
    license: 'OFL • Frei',
    cssFamily: 'Anton',
    cssWeight: 400,
    url: antonUrl,
  },
  {
    id: 'alfa-slab-one',
    name: 'Alfa Slab One',
    category: 'block',
    categoryLabel: 'Block & Stark',
    subtitle: 'Ausdrucksstarke Slab-Serif mit breiten Serifen',
    license: 'OFL • Frei',
    cssFamily: 'Alfa Slab One',
    cssWeight: 400,
    url: alfaSlabOneUrl,
  },
  {
    id: 'carter-one',
    name: 'Carter One',
    category: 'block',
    categoryLabel: 'Block & Stark',
    subtitle: 'Dynamische Display-Schrift mit kräftigem Stand',
    license: 'OFL • Frei',
    cssFamily: 'Carter One',
    cssWeight: 400,
    url: carterOneUrl,
  },
  {
    id: 'pacifico',
    name: 'Pacifico',
    category: 'script',
    categoryLabel: 'Schreibschrift',
    subtitle: 'Verbundene Neon-Schreibschrift',
    license: 'OFL • Frei',
    cssFamily: 'Pacifico',
    cssWeight: 400,
    url: pacificoUrl,
  },
  {
    id: 'lobster',
    name: 'Lobster',
    category: 'script',
    categoryLabel: 'Schreibschrift',
    subtitle: 'Kräftige Retro-Schreibschrift für zusammenhängende Namen',
    license: 'OFL • Frei',
    cssFamily: 'Lobster',
    cssWeight: 400,
    url: lobsterUrl,
  },
  {
    id: 'oleo-script',
    name: 'Oleo Script Bold',
    category: 'script',
    categoryLabel: 'Schreibschrift',
    subtitle: 'Fließende, kräftige Pinselschrift mit klaren Bögen',
    license: 'OFL • Frei',
    cssFamily: 'Oleo Script',
    cssWeight: 700,
    url: oleoScriptBoldUrl,
  },
  {
    id: 'russo-one',
    name: 'Russo One',
    category: 'gaming',
    categoryLabel: 'Gaming & Sci-Fi',
    subtitle: 'Markante Esport- & Technik-Schrift',
    license: 'OFL • Frei',
    cssFamily: 'Russo One',
    cssWeight: 400,
    url: russoOneUrl,
  },
  {
    id: 'righteous',
    name: 'Righteous',
    category: 'gaming',
    categoryLabel: 'Gaming & Sci-Fi',
    subtitle: 'Futuristischer Sci-Fi- & Arcade-Stil',
    license: 'OFL • Frei',
    cssFamily: 'Righteous',
    cssWeight: 400,
    url: righteousUrl,
  },
  {
    id: 'black-ops-one',
    name: 'Black Ops One',
    category: 'gaming',
    categoryLabel: 'Gaming & Sci-Fi',
    subtitle: 'Action-Stencil-Look mit eingebauten Stegen',
    license: 'OFL • Frei',
    cssFamily: 'Black Ops One',
    cssWeight: 400,
    url: blackOpsOneUrl,
  },
  {
    id: 'bungee',
    name: 'Bungee',
    category: 'gaming',
    categoryLabel: 'Gaming & Sci-Fi',
    subtitle: 'Speziell für Leuchtreklamen entworfene Display-Schrift',
    license: 'OFL • Frei',
    cssFamily: 'Bungee',
    cssWeight: 400,
    url: bungeeUrl,
  },
];

const fontCache = new Map<string, Font>();

export async function loadBuiltinFont(url: string): Promise<Font> {
  const cached = fontCache.get(url);
  if (cached) return cached;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Schriftart konnte nicht geladen werden (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const font = opentype.parse(buffer);
  fontCache.set(url, font);
  return font;
}

export function parseFontBuffer(buffer: ArrayBuffer): Font {
  return opentype.parse(buffer);
}

/**
 * Converts a string rendered with an OpenType Font into closed 2D contours in Y-up coordinates.
 */
export function textToContours(font: Font, config: TextConfig): Point2D[][] {
  const rawText = config.text.trim();
  if (!rawText) return [];

  const fontSize = 150; // Reference unit before exact targetHeightMm scaling
  const lines = rawText.split(/\r?\n/);
  const lineStep = fontSize * (config.lineHeightMultiplier || 1.15);
  const trackingEm = config.letterSpacingMm / fontSize;

  const contours: Point2D[][] = [];
  const curveTol = 0.2;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line) continue;

    const yBase = lineIdx * lineStep;
    // Center each line horizontally around X=0 using its width
    const fullPath = font.getPath(line, 0, yBase, fontSize, {
      kerning: true,
      letterSpacing: trackingEm,
    });

    const bb = fullPath.getBoundingBox();
    const xOffset = -((bb.x1 + bb.x2) * 0.5);

    let currentLoop: Point2D[] = [];
    let cursor: Point2D = { x: 0, y: 0 };

    const pushLoop = () => {
      if (currentLoop.length >= 3) {
        contours.push(currentLoop);
      }
      currentLoop = [];
    };

    for (const cmd of fullPath.commands) {
      if (cmd.type === 'M') {
        pushLoop();
        // Flip Y from SVG Y-down to 3D Y-up
        const pt = { x: cmd.x + xOffset, y: -cmd.y };
        currentLoop.push(pt);
        cursor = pt;
      } else if (cmd.type === 'L') {
        const pt = { x: cmd.x + xOffset, y: -cmd.y };
        currentLoop.push(pt);
        cursor = pt;
      } else if (cmd.type === 'Q') {
        const p1 = { x: cmd.x1 + xOffset, y: -cmd.y1 };
        const p2 = { x: cmd.x + xOffset, y: -cmd.y };
        flattenQuadratic(cursor, p1, p2, curveTol, 0, currentLoop);
        cursor = p2;
      } else if (cmd.type === 'C') {
        const p1 = { x: cmd.x1 + xOffset, y: -cmd.y1 };
        const p2 = { x: cmd.x2 + xOffset, y: -cmd.y2 };
        const p3 = { x: cmd.x + xOffset, y: -cmd.y };
        flattenCubic(cursor, p1, p2, p3, curveTol, 0, currentLoop);
        cursor = p3;
      } else if (cmd.type === 'Z') {
        pushLoop();
      }
    }
    pushLoop();
  }

  return contours;
}

export interface RawGlyphContours {
  char: string;
  contours: Point2D[][];
  advanceWidth: number;
  wordBreakAfter: boolean;
}

/**
 * Extracts per-character contours so modular multi-letter lamps can process
 * each letter as an independent interlocking 3D housing + cover module.
 */
export function extractPerCharContours(font: Font, rawInput: string): RawGlyphContours[] {
  const cleaned = rawInput.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const fontSize = 150;
  const scaleUnits = fontSize / (font.unitsPerEm || 1000);
  const curveTol = 0.2;
  const out: RawGlyphContours[] = [];

  const chars = Array.from(cleaned);
  for (let idx = 0; idx < chars.length; idx++) {
    const ch = chars[idx];
    if (ch === ' ') {
      if (out.length > 0) {
        out[out.length - 1].wordBreakAfter = true;
      }
      continue;
    }

    const glyph = font.charToGlyph(ch);
    const glyphPath = glyph.getPath(0, 0, fontSize);
    const contours: Point2D[][] = [];
    let currentLoop: Point2D[] = [];
    let cursor: Point2D = { x: 0, y: 0 };

    const pushLoop = () => {
      if (currentLoop.length >= 3) {
        contours.push(currentLoop);
      }
      currentLoop = [];
    };

    for (const cmd of glyphPath.commands) {
      if (cmd.type === 'M') {
        pushLoop();
        const pt = { x: cmd.x, y: -cmd.y };
        currentLoop.push(pt);
        cursor = pt;
      } else if (cmd.type === 'L') {
        const pt = { x: cmd.x, y: -cmd.y };
        currentLoop.push(pt);
        cursor = pt;
      } else if (cmd.type === 'Q') {
        const p1 = { x: cmd.x1, y: -cmd.y1 };
        const p2 = { x: cmd.x, y: -cmd.y };
        flattenQuadratic(cursor, p1, p2, curveTol, 0, currentLoop);
        cursor = p2;
      } else if (cmd.type === 'C') {
        const p1 = { x: cmd.x1, y: -cmd.y1 };
        const p2 = { x: cmd.x2, y: -cmd.y2 };
        const p3 = { x: cmd.x, y: -cmd.y };
        flattenCubic(cursor, p1, p2, p3, curveTol, 0, currentLoop);
        cursor = p3;
      } else if (cmd.type === 'Z') {
        pushLoop();
      }
    }
    pushLoop();

    if (contours.length > 0) {
      out.push({
        char: ch,
        contours,
        advanceWidth: (glyph.advanceWidth || font.unitsPerEm * 0.6) * scaleUnits,
        wordBreakAfter: false,
      });
    }
  }

  return out;
}
