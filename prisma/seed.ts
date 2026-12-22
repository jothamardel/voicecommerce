import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { resetDatabase, seedDemoData } from '../src/prisma/seed-data';

const prisma = new PrismaClient();

async function main() {
  await resetDatabase(prisma);
  await seedDemoData(prisma, process.env.DEMO_TARGET_PHONE || '+15550100001');
  const [routes, drivers, listings, orders] = await Promise.all([
    prisma.deliveryRoute.count(),
    prisma.driver.count(),
    prisma.listing.count(),
    prisma.order.count(),
  ]);
  console.log(`🌽 Seeded VoiceCommerce: ${routes} routes, ${drivers} drivers, ${listings} listings, ${orders} orders`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

