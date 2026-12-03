import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Lang } from '../i18n';

interface ColorWheelPickerProps {
  value: string;
  onChange: (hex: string) => void;
  label?: string;
  lang?: Lang;
  /** True if none of the preset swatches match `value`, highlighting the custom wheel button */
  isCustomActive?: boolean;
  variant?: 'swatch' | 'pill';
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = v - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function hsvToHex(h: number, s: number, v: number): string {
  const [r, g, b] = hsvToRgb(h, s, v);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHsv(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [215, 0.75, 0.85];

  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return [h, s, v];
}

const WHEEL_SIZE_CSS = 184;

export const ColorWheelPicker: React.FC<ColorWheelPickerProps> = ({
  value,
  onChange,
  label = 'Farbrad',
  lang = 'de',
  isCustomActive = false,
  variant = 'swatch',
}) => {
  const isDE = lang === 'de';
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState<[number, number, number]>(() => hexToHsv(value));
  const [hexDraft, setHexDraft] = useState(value.toUpperCase());
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const wheelCanvasRef = useRef<HTMLCanvasElement>(null);
  const baseWheelCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync external color changes without clobbering hue while dragging achromatic grays
  useEffect(() => {
    const currentHex = hsvToHex(hsv[0], hsv[1], hsv[2]);
    if (currentHex.toLowerCase() !== value.toLowerCase()) {
      setHsv(hexToHsv(value));
    }
    setHexDraft(value.toUpperCase());
  }, [value]);

  const updatePopoverPosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popW = 244;
    const popH = 304;
    const margin = 12;

    let left = rect.left + rect.width * 0.5 - popW * 0.5;
    left = clamp(left, margin, window.innerWidth - popW - margin);

    let top = rect.top - popH - 10;
    if (top < margin) {
      top = Math.min(window.innerHeight - popH - margin, rect.bottom + 10);
    }
    setPopoverPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();

    const onPointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    window.addEventListener('pointerdown', onPointerDownOutside);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);

    return () => {
      window.removeEventListener('pointerdown', onPointerDownOutside);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [open, updatePopoverPosition]);

  // Pre-render crisp 2x DPR HSV wheel bitmap once when opened
  useEffect(() => {
    if (!open) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.round(WHEEL_SIZE_CSS * dpr);
    const radius = pxSize * 0.5;

    if (!baseWheelCanvasRef.current || baseWheelCanvasRef.current.width !== pxSize) {
      const off = document.createElement('canvas');
      off.width = pxSize;
      off.height = pxSize;
      const octx = off.getContext('2d')!;
      const img = octx.createImageData(pxSize, pxSize);
      const data = img.data;

      for (let y = 0; y < pxSize; y++) {
        for (let x = 0; x < pxSize; x++) {
          const dx = x + 0.5 - radius;
          const dy = y + 0.5 - radius;
          const dist = Math.hypot(dx, dy);
          if (dist > radius + 0.8) continue;

          const sat = clamp(dist / (radius - 1), 0, 1);
          const angleDeg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
          const [r, g, b] = hsvToRgb(angleDeg, sat, 1);
          const alpha = clamp(radius + 0.5 - dist, 0, 1);

          const idx = (y * pxSize + x) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = Math.round(alpha * 255);
        }
      }
      octx.putImageData(img, 0, 0);
      baseWheelCanvasRef.current = off;
    }

    const canvas = wheelCanvasRef.current;
    if (!canvas || !baseWheelCanvasRef.current) return;
    canvas.width = pxSize;
    canvas.height = pxSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, pxSize, pxSize);
    ctx.drawImage(baseWheelCanvasRef.current, 0, 0);

    // Shade wheel softly by current brightness (value) so preview matches actual shade
    const shadeAlpha = (1 - hsv[2]) * 0.85;
    if (shadeAlpha > 0.005) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(0, 0, 0, ${shadeAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, pxSize, pxSize);
      ctx.globalCompositeOperation = 'source-over';
    }
  }, [open, hsv[2]]);

  const pickWheelAtClient = (clientX: number, clientY: number) => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const r = rect.width * 0.5;
    const dx = clientX - (rect.left + r);
    const dy = clientY - (rect.top + r);
    const dist = Math.hypot(dx, dy);
    const sat = clamp(dist / (r - 2), 0, 1);
    const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const nextVal = hsv[2] < 0.08 ? 0.9 : hsv[2];
    const next: [number, number, number] = [hue, sat, nextVal];
    setHsv(next);
    onChange(hsvToHex(next[0], next[1], next[2]));
  };

  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pickWheelAtClient(e.clientX, e.clientY);
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    pickWheelAtClient(e.clientX, e.clientY);
  };

  const handleValueChange = (nextVal: number) => {
    const next: [number, number, number] = [hsv[0], hsv[1], clamp(nextVal, 0.04, 1)];
    setHsv(next);
    onChange(hsvToHex(next[0], next[1], next[2]));
  };

  const handleHexInput = (raw: string) => {
    const formatted = raw.startsWith('#') ? raw.toUpperCase() : `#${raw.toUpperCase()}`;
    setHexDraft(formatted.slice(0, 7));
    if (/^#[0-9A-F]{6}$/.test(formatted)) {
      const parsed = hexToHsv(formatted);
      setHsv(parsed);
      onChange(formatted.toLowerCase());
    }
  };

  const rad = (hsv[0] * Math.PI) / 180;
  const thumbRadiusPx = hsv[1] * (WHEEL_SIZE_CSS * 0.5 - 3);
  const thumbX = WHEEL_SIZE_CSS * 0.5 + Math.cos(rad) * thumbRadiusPx;
  const thumbY = WHEEL_SIZE_CSS * 0.5 + Math.sin(rad) * thumbRadiusPx;
  const pureHueHex = hsvToHex(hsv[0], hsv[1], 1);

  return (
    <>
      {variant === 'swatch' ? (
        <button
          ref={triggerRef}
          type="button"
          className={`color-wheel-swatch-btn ${isCustomActive || open ? 'active' : ''}`}
          onClick={() => setOpen((v) => !v)}
          title={label}
          aria-label={label}
          aria-expanded={open}
        >
          <span
            className="wheel-swatch-inner"
            style={{ backgroundColor: isCustomActive ? value : undefined }}
          />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className="color-wheel-pill-btn"
          onClick={() => setOpen((v) => !v)}
          aria-label={label}
          aria-expanded={open}
        >
          <span className="pill-color-dot" style={{ backgroundColor: value }} />
          <span>{value.toUpperCase()}</span>
        </button>
      )}

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="color-wheel-popover"
            style={{ top: popoverPos.top, left: popoverPos.left }}
            role="dialog"
            aria-label={label}
          >
            <div
              className="wheel-stage"
              style={{ width: WHEEL_SIZE_CSS, height: WHEEL_SIZE_CSS }}
              onPointerDown={handleWheelPointerDown}
              onPointerMove={handleWheelPointerMove}
            >
              <canvas
                ref={wheelCanvasRef}
                className="wheel-canvas"
                style={{ width: WHEEL_SIZE_CSS, height: WHEEL_SIZE_CSS }}
              />
              <span
                className="wheel-thumb"
                style={{
                  left: `${thumbX}px`,
                  top: `${thumbY}px`,
                  backgroundColor: value,
                }}
              />
            </div>

            <div className="wheel-brightness-wrap">
              <div className="wheel-slider-label">
                <span>{isDE ? 'Helligkeit' : 'Brightness'}</span>
                <span>{Math.round(hsv[2] * 100)}%</span>
              </div>
              <input
                type="range"
                className="wheel-value-slider"
                min={0.05}
                max={1}
                step={0.01}
                value={hsv[2]}
                style={{
                  background: `linear-gradient(to right, #090d16 0%, ${pureHueHex} 100%)`,
                }}
                onChange={(e) => handleValueChange(Number(e.target.value))}
              />
            </div>

            <div className="wheel-hex-row">
              <span className="wheel-live-chip" style={{ backgroundColor: value }} />
              <input
                type="text"
                className="wheel-hex-input"
                value={hexDraft}
                onChange={(e) => handleHexInput(e.target.value)}
                spellCheck={false}
                aria-label="HEX-Farbcode"
              />
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
