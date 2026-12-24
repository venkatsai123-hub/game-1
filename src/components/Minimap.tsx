import { useMemo } from 'react';
import type { CompiledRoad } from '../sim/types';

interface MinimapProps {
  road: CompiledRoad;
  playerX: number;
  playerZ: number;
  playerYaw: number;
}

export function Minimap({ road, playerX, playerZ, playerYaw }: MinimapProps) {
  const layout = useMemo(() => {
    const pad = 12;
    const size = 112;
    const { minX, maxX, minZ, maxZ } = road.bounds;
    const spanX = Math.max(40, maxX - minX);
    const spanZ = Math.max(40, maxZ - minZ);
    const maxSpan = Math.max(spanX, spanZ);
    const scale = (size - pad * 2) / maxSpan;
    const offX = (size - spanX * scale) * 0.5;
    const offZ = (size - spanZ * scale) * 0.5;

    // Map world (+X left on screen when heading north -> flip X so East is right!)
    const project = (wx: number, wz: number) => ({
      x: size - (offX + (wx - minX) * scale),
      y: size - (offZ + (wz - minZ) * scale),
    });

    // Subsample spline for light SVG path
    const step = Math.max(1, Math.floor(road.samples.length / 80));
    const pts: string[] = [];
    for (let i = 0; i < road.samples.length; i += step) {
      const p = project(road.samples[i].x, road.samples[i].z);
      pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    const last = road.samples[road.samples.length - 1];
    const lastP = project(last.x, last.z);
    pts.push(`${lastP.x.toFixed(1)},${lastP.y.toFixed(1)}`);

    const finishSample = road.samples[Math.max(0, road.samples.length - 8)];
    const finishP = project(finishSample.x, finishSample.z);

    return { size, polyline: pts.join(' '), project, finishP };
  }, [road]);

  const playerP = layout.project(playerX, playerZ);
  // Convert world yaw (0 = +Z North) to SVG screen degrees (0 = up)
  const headingDeg = (-playerYaw * 180) / Math.PI;

  return (
    <div
      className="w-[112px] h-[112px] rounded-lg border border-white/15 bg-[#0e141a]/88 overflow-hidden shadow-lg"
      aria-label="Route minimap"
    >
      <svg width={layout.size} height={layout.size} viewBox={`0 0 ${layout.size} ${layout.size}`}>
        <polyline
          points={layout.polyline}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points={layout.polyline}
          fill="none"
          stroke="#e4e0d5"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {!road.route.closedLoop && (
          <circle
            cx={layout.finishP.x}
            cy={layout.finishP.y}
            r="4.2"
            fill="#e5a928"
            stroke="#10161c"
            strokeWidth="1.5"
          />
        )}
        <g transform={`translate(${playerP.x}, ${playerP.y}) rotate(${headingDeg})`}>
          <polygon
            points="0,-6 4.5,5 0,2.5 -4.5,5"
            fill="#f26b29"
            stroke="#ffffff"
            strokeWidth="1.2"
          />
        </g>
      </svg>
    </div>
  );
}
