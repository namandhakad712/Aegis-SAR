import type { Metadata } from 'next';
import WorkstationClient from '@/components/workstation/WorkstationClient';

export const metadata: Metadata = {
  title: 'AEGIS-SAR // FOPEN Tip-and-Cue Workstation',
  description:
    'Dual-band (L+S) foliage-penetration SAR tip-and-cue detection workstation — NISAR L2-GCOV/GUNW + ISRO S-band m-χ physics, 5-gate confounder control, ranked cue queue, and AI Agent Handoff Pack exports.',
};

export default function WorkstationPage() {
  return <WorkstationClient />;
}
