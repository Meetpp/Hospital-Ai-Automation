import { PrismaClient } from '@prisma/client';

// Sample payers from the spec. Safe to run many times.
export const SAMPLE_PAYERS = [
  { name: 'Sample TPA', type: 'TPA', sendBy: 'EMAIL', address: 'preauth@sampletpa.example' },
  { name: 'Sample Health A', type: 'INSURER', sendBy: 'WEBSITE', address: 'https://claims.samplehealtha.example' },
] as const;

export async function seed(prisma: PrismaClient) {
  for (const p of SAMPLE_PAYERS) {
    await prisma.payer.upsert({ where: { name: p.name }, update: p, create: p });
  }
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/seed.ts');
if (isMain) {
  const prisma = new PrismaClient();
  seed(prisma)
    .then(() => console.log(`Seeded ${SAMPLE_PAYERS.length} payers`))
    .finally(() => prisma.$disconnect());
}
