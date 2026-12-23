import { PrismaClient } from '@prisma/client';

async function main() {
  const p = new PrismaClient();
  const scenarios = await p.scenario.count();
  const runs = await p.detectionRun.count();
  const presets = await p.gatePreset.count();
  const slugs = await p.scenario.findMany({ select: { slug: true } });
  console.log(JSON.stringify({ scenarios, runs, presets, slugs }));
  await p.$disconnect();
}

main().catch((e) => {
  console.error('DB ERROR:', e.message);
  process.exit(1);
});
