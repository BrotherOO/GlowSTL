import React, { useMemo } from 'react';
import type { Lang } from '../i18n';
import type { PolygonRegion, SignGeometryDebug } from '../types';
import { getRegionsBounds } from '../geometry/clipperOps';

interface Preview2DProps {
  debug: SignGeometryDebug | null;
  isDark: boolean;
  lang?: Lang;
}

function regionsToSvgPath(regions: PolygonRegion[]): string {
  const parts: string[] = [];
  for (const r of regions) {
    if (r.outer.length >= 3) {
      parts.push(
        `M ${r.outer[0].x.toFixed(2)} ${(-r.outer[0].y).toFixed(2)} ` +
        r.outer
          .slice(1)
          .map((p) => `L ${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`)
          .join(' ') +
        ' Z'
      );
    }
    for (const h of r.holes) {
      if (h.length >= 3) {
        parts.push(
          `M ${h[0].x.toFixed(2)} ${(-h[0].y).toFixed(2)} ` +
          h
            .slice(1)
            .map((p) => `L ${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`)
            .join(' ') +
          ' Z'
        );
      }
    }
  }
  return parts.join(' ');
}

export const Preview2D: React.FC<Preview2DProps> = ({ debug, isDark, lang = 'de' }) => {
  const isDE = lang === 'de';
  const paths = useMemo(() => {
    if (!debug || debug.inputRegions.length === 0) return null;
    const all = debug.bodyOuterRegions.length > 0 ? debug.bodyOuterRegions : debug.inputRegions;
    const b = getRegionsBounds(all);
    const pad = 16;
    const minX = b.minX - pad;
    const minY = -b.maxY - pad;
    const w = Math.max(20, b.maxX - b.minX + pad * 2);
    const h = Math.max(20, b.maxY - b.minY + pad * 2);

    return {
      viewBox: `${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`,
      bodyOuter: regionsToSvgPath(debug.bodyOuterRegions),
      bodyWall: regionsToSvgPath(debug.bodyWallRegions),
      bodyShelf: regionsToSvgPath(debug.bodyShelfRegions),
      coverPlate: regionsToSvgPath(debug.coverPlateRegions),
      channels: regionsToSvgPath(debug.channelRegions ?? []),
      mounts: regionsToSvgPath(debug.wallMountRegions ?? []),
    };
  }, [debug]);

  if (!paths) {
    return (
      <div className="preview-empty">
        <span>
          {isDE
            ? 'Gib rechts einen Text ein, um den 2D-Schnitt zu sehen.'
            : 'Enter text on the right to view the 2D cross-section.'}
        </span>
      </div>
    );
  }

  return (
    <div className="preview-2d-wrap">
      <svg className="preview-2d-svg" viewBox={paths.viewBox} preserveAspectRatio="xMidYMid meet">
        <path
          d={paths.bodyOuter}
          fill={isDark ? '#1e293b' : '#e2e8f0'}
          fillRule="evenodd"
          stroke={isDark ? '#475569' : '#94a3b8'}
          strokeWidth="0.45"
        />
        <path
          d={paths.bodyWall}
          fill={isDark ? '#0284c7' : '#3b82f6'}
          fillOpacity={isDark ? '0.35' : '0.22'}
          fillRule="evenodd"
          stroke={isDark ? '#38bdf8' : '#2563eb'}
          strokeWidth="0.5"
        />
        <path
          d={paths.bodyShelf}
          fill="#f59e0b"
          fillOpacity={isDark ? '0.5' : '0.38'}
          fillRule="evenodd"
          stroke="#d97706"
          strokeWidth="0.4"
        />
        {paths.channels && (
          <path
            d={paths.channels}
            fill="#10b981"
            fillOpacity={isDark ? '0.45' : '0.35'}
            fillRule="evenodd"
            stroke="#059669"
            strokeWidth="0.45"
          />
        )}
        {paths.mounts && (
          <path
            d={paths.mounts}
            fill="#8b5cf6"
            fillOpacity={isDark ? '0.55' : '0.4'}
            fillRule="evenodd"
            stroke="#7c3aed"
            strokeWidth="0.45"
          />
        )}
        <path
          d={paths.coverPlate}
          fill="#ffffff"
          fillOpacity={isDark ? '0.12' : '0.55'}
          fillRule="evenodd"
          stroke={isDark ? '#f8fafc' : '#0f172a'}
          strokeWidth="0.38"
          strokeDasharray="1.8 1.2"
        />
      </svg>
      <div className="preview-2d-legend">
        <span>
          <i style={{ background: '#3b82f6' }} /> {isDE ? 'Gehäusewand' : 'Housing Wall'}
        </span>
        <span>
          <i style={{ background: '#f59e0b' }} /> {isDE ? 'Auflagestufe' : 'Diffuser Ledge'}
        </span>
        {paths.channels && (
          <span>
            <i style={{ background: '#10b981' }} />{' '}
            {isDE ? 'LED-Kanal & Eingang' : 'LED Channel & Entry'}
          </span>
        )}
        {paths.mounts && (
          <span>
            <i style={{ background: '#8b5cf6' }} /> {isDE ? 'Wandaufhängung' : 'Wall Mount'}
          </span>
        )}
      </div>
    </div>
  );
};
