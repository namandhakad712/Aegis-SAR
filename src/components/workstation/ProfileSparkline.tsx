'use client';

/**
 * 4-cycle temporal physics sparkline — inline SVG port of the prototype's
 * renderSparklineSVG (L-HH rose / S-Vol violet / coherence emerald, with
 * active-cycle marker and T0..T3 dots).
 */

import type { AlertProfilePoint } from '@/lib/physics/types';

export default function ProfileSparkline({
  profile,
  activeCycle,
}: {
  profile: AlertProfilePoint[];
  activeCycle: number;
}) {
  if (profile.length === 0) return null;

  const W = 260, H = 92, padL = 24, padR = 10, padT = 12, padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xFor = (idx: number) => padL + (idx / (profile.length - 1)) * plotW;
  const yDb = (db: number) => padT + (1 - Math.min(1, Math.max(0, (db + 18) / 16))) * plotH;
  const yCoh = (c: number) => padT + (1 - Math.min(1, Math.max(0, c))) * plotH;

  const pathLhh = profile.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yDb(p.lhh).toFixed(1)}`).join(' ');
  const pathSvol = profile.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yDb(p.svol).toFixed(1)}`).join(' ');
  const pathCoh = profile.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yCoh(p.coh).toFixed(1)}`).join(' ');
  const activeX = xFor(activeCycle);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-24 bg-slate-950 rounded-xl border border-slate-800"
      role="img"
      aria-label="4-cycle temporal physics profile"
    >
      <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke="#1e293b" strokeWidth="1" />
      <line x1={padL} y1={padT + plotH / 2} x2={W - padR} y2={padT + plotH / 2} stroke="#1e293b" strokeDasharray="3 3" strokeWidth="1" />
      <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="#334155" strokeWidth="1" />
      <line x1={activeX} y1={padT} x2={activeX} y2={H - padB} stroke="#38bdf8" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="2 2" />
      <path d={pathSvol} fill="none" stroke="#a78bfa" strokeWidth="2" />
      <path d={pathCoh} fill="none" stroke="#34d399" strokeWidth="2" strokeDasharray="4 2" />
      <path d={pathLhh} fill="none" stroke="#fb7185" strokeWidth="2.4" />
      {profile.map((p, i) => (
        <g key={i}>
          <circle cx={xFor(i)} cy={yDb(p.lhh)} r="2.6" fill="#fb7185" />
          <circle cx={xFor(i)} cy={yCoh(p.coh)} r="2.3" fill="#34d399" />
          <text
            x={xFor(i)}
            y={H - 4}
            textAnchor="middle"
            fill={i === activeCycle ? '#38bdf8' : '#64748b'}
            fontSize="8.5"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            T{i}
          </text>
        </g>
      ))}
    </svg>
  );
}
