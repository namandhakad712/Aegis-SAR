import statsData from "../../data/realSeg009Stats.json";

/**
 * Real-pair validation card — the platform's structural-change physics
 * executed on two REAL NISAR L2 GCOV granules (frame 141 A, segment 009,
 * Indo-Myanmar border highlands; 24-day revisit, CRID P05036). Every number
 * below is derived from real HDF5 pixels by scripts/real_physics_demo.py;
 * nothing on this card is synthetic. Rendered as a static snapshot because
 * the source granules are ~1 GB each — regeneration is a batch job, not a
 * request-time operation.
 */

interface RealCluster {
  id: number;
  area_m2: number;
  pixels_100m: number;
  lat: number;
  lon: number;
  mean_dHH_dB: number;
  mean_dCPR_dB: number;
  mean_Zstruct_std: number;
}

interface RealStats {
  t0: { granuleId: string; utc: string };
  t1: { granuleId: string; utc: string };
  crid: string;
  revisitDays: number;
  jointObservation: boolean;
  grid: { rows: number; cols: number; pixelM: number; epsg: number };
  validPixels: number;
  meanNumberOfLooks: number;
  physics: { diffFieldMadZ: number; zFlag: number; annulus_m: number[] };
  flaggedClusters: RealCluster[];
  flaggedCount: number;
  regimeSeparation: {
    median_dCPR_dB: number;
    median_dHH_dB: number;
    broadPatchCount: number;
    lowSnrFlagCount: number;
    snrFloorDb: number;
    discreteMax_m2: number;
  };
}

const stats = statsData as unknown as RealStats;

function fmtSigned(n: number, digits = 2): string {
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)}`;
}

function fmtM2(area: number): string {
  if (area >= 1_000_000) return `${(area / 1_000_000).toFixed(2)} km²`;
  if (area >= 10_000) return `${(area / 10_000).toFixed(1)} ha`;
  return `${area.toLocaleString()} m²`;
}

function fmtUtcStamp(iso: string): string {
  return iso.replace("T", " ").slice(0, 16);
}

function kpi(value: string, label: string): React.ReactNode {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2">
      <div className="data-num text-sm font-bold text-cyan-300">{value}</div>
      <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500 mt-0.5">{label}</div>
    </div>
  );
}

export default function RealPairValidation() {
  const top = stats.flaggedClusters.slice(0, 5);
  return (
    <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
      <div className="flex items-center justify-between mb-2.5 flex-wrap gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          L-Band Real-Pair Validation · Frame {stats.t0.granuleId.split("_")[5]} · Seg {stats.t0.granuleId.split("_")[7]} · Indo-Myanmar Border
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-lg">
            REAL · {stats.crid}
          </span>
          <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded-lg">
            {stats.revisitDays} D REVISIT
          </span>
          {stats.jointObservation && (
            <span className="text-[10px] font-mono text-violet-300 bg-violet-500/10 border border-violet-500/25 px-2 py-0.5 rounded-lg">
              JOINT OBS TRUE
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
        {kpi(`${stats.validPixels.toLocaleString()}`, "valid px analysed")}
        {kpi(stats.meanNumberOfLooks.toFixed(2), "mean looks")}
        {kpi(`${stats.grid.pixelM.toFixed(0)} m`, "posting (EPSG " + stats.grid.epsg + ")")}
        {kpi(`${stats.flaggedCount.toLocaleString()}`, "discrete candidates")}
        {kpi(`${stats.regimeSeparation.broadPatchCount}`, "regime patches")}
      </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden bg-slate-950/60">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/real/real_seg009_maps.png"
          alt="Real NISAR L-band GCOV pair: T0 and T1 gammaHH and the structural-change field with flagged clusters"
          className="w-full h-auto block"
          loading="lazy"
        />
        <div className="px-3 py-2 text-[10px] font-mono text-slate-400 border-t border-slate-800">
          T0 {fmtUtcStamp(stats.t0.utc)} UTC · T1 {fmtUtcStamp(stats.t1.utc)} UTC ·
          annulus {stats.physics.annulus_m[0] / 1000}–{stats.physics.annulus_m[1] / 1000} km ·
          flag Z&gt;{stats.physics.zFlag} (diff-field MAD {stats.physics.diffFieldMadZ.toFixed(3)})
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 overflow-x-auto">
        <table className="w-full min-w-[560px] text-[11px] font-mono">
          <thead>
            <tr className="border-b border-slate-800 text-left text-[9px] uppercase tracking-wider text-slate-500">
              <th scope="col" className="px-3 py-1.5 font-medium">Cand</th>
              <th scope="col" className="px-3 py-1.5 font-medium">Area</th>
              <th scope="col" className="px-3 py-1.5 font-medium">Lat / Lon</th>
              <th scope="col" className="px-3 py-1.5 font-medium text-right">ΔHH dB</th>
              <th scope="col" className="px-3 py-1.5 font-medium text-right">ΔCPR dB</th>
              <th scope="col" className="px-3 py-1.5 font-medium text-right">Z</th>
            </tr>
          </thead>
          <tbody>
            {top.map((c) => (
              <tr key={c.id} className="border-b border-slate-800/60 text-slate-300">
                <td className="px-3 py-1.5 text-cyan-300">#{c.id}</td>
                <td className="px-3 py-1.5">{fmtM2(c.area_m2)}</td>
                <td className="px-3 py-1.5 text-slate-400">{c.lat.toFixed(4)}, {c.lon.toFixed(4)}</td>
                <td className="px-3 py-1.5 text-right data-num">{fmtSigned(c.mean_dHH_dB)}</td>
                <td className="px-3 py-1.5 text-right data-num text-emerald-300">{fmtSigned(c.mean_dCPR_dB)}</td>
                <td className="px-3 py-1.5 text-right data-num text-rose-300">{c.mean_Zstruct_std.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-2.5 text-[10px] font-mono text-slate-400 leading-relaxed">
        STRIP REGIME — median ΔCPR {fmtSigned(stats.regimeSeparation.median_dCPR_dB, 3)} dB /
        ΔHH {fmtSigned(stats.regimeSeparation.median_dHH_dB, 3)} dB; {stats.regimeSeparation.broadPatchCount} broad
        (&gt;{fmtM2(stats.regimeSeparation.discreteMax_m2)}) landscape patches and {stats.regimeSeparation.lowSnrFlagCount} low-SNR
        flags (γHH &lt; {stats.regimeSeparation.snrFloorDb} dB) separated from the discrete set. Single 24-day
        difference — candidates are pending persistence re-lock (3rd epoch) and cross-orbit confirmation
        before cueing. Source: NASA-ISRO NISAR L2 GCOV via ASF CMR, processed by scripts/real_physics_demo.py.
      </p>
    </section>
  );
}
