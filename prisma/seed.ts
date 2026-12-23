/**
 * Database seed: syncs the scenario registry from the physics kernel
 * into the database. Idempotent (upsert by slug).
 *
 * Run: npm run db:seed
 */

import { PrismaClient } from '@prisma/client';
import { SCENARIOS } from '../src/lib/physics/scenarios';

const prisma = new PrismaClient();

async function main() {
  for (const s of SCENARIOS) {
    await prisma.scenario.upsert({
      where: { slug: s.slug },
      update: {
        name: s.name,
        description: s.description,
        aoiName: s.aoiName,
        track: s.track,
        frame: s.frame,
        originLat: s.originLat,
        originLon: s.originLon,
      },
      create: {
        slug: s.slug,
        name: s.name,
        description: s.description,
        aoiName: s.aoiName,
        track: s.track,
        frame: s.frame,
        originLat: s.originLat,
        originLon: s.originLon,
      },
    });
    console.log(`seeded scenario: ${s.slug}`);
  }
  console.log('seed complete');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
