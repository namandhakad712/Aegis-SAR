import type { Metadata } from 'next';
import RunsClient from '@/components/runs/RunsClient';

export const metadata: Metadata = {
  title: 'AEGIS-SAR // Run History',
  description: 'Persisted detection runs with deterministic replay and handoff exports.',
};

export default function RunsPage() {
  return <RunsClient />;
}
